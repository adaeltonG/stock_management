#!/bin/bash
# Copy the encrypted Stock Manager backups (backups/offsite/*.gpg) from the server to this machine.
# Only encrypted files are copied; this machine never needs the passphrase.
# Safe to run as often as you like: it only downloads files it doesn't have yet,
# so a run after a few days off catches up on everything missed.
#
# Settings (environment variables, all optional):
#   STOCK_SERVER   ssh host to copy from                 (default: linux, from ~/.ssh/config)
#   REMOTE_DIR     folder on the server                  (default: /opt/stock_management/backups/offsite)
#   DEST           folder on this machine                (default: ~/Documents/stock-backups)
#   KEEP_DAYS      delete local copies older than this   (default: 90)
set -euo pipefail

STOCK_SERVER=${STOCK_SERVER:-linux}
REMOTE_DIR=${REMOTE_DIR:-/opt/stock_management/backups/offsite}
DEST=${DEST:-$HOME/Documents/stock-backups}
KEEP_DAYS=${KEEP_DAYS:-90}
NAME_RE='^(db-[0-9]{8}-[0-9]{6}\.dump|uploads-[0-9]{8}-[0-9]{6}\.tar\.gz)\.gpg$'

mkdir -p "$DEST"
exec >> "$DEST/pull.log" 2>&1
echo "== $(date '+%d/%m/%Y %H:%M') copying from $STOCK_SERVER"

# name<TAB>size of every encrypted backup on the server
listing=$(ssh -n -o BatchMode=yes -o ConnectTimeout=20 "$STOCK_SERVER" \
  "sudo -n find '$REMOTE_DIR' -maxdepth 1 -type f -name '*.gpg' -printf '%f\t%s\n'")

copied=0
while IFS=$'\t' read -r name size; do
  [ -n "$name" ] || continue
  [[ $name =~ $NAME_RE ]] || { echo "Skipped unexpected file name: $name"; continue; }
  [ -f "$DEST/$name" ] && continue
  # -n: don't let ssh swallow the rest of the file list on stdin
  ssh -n -o BatchMode=yes "$STOCK_SERVER" "sudo -n cat '$REMOTE_DIR/$name'" > "$DEST/$name.part"
  got=$(stat -c %s "$DEST/$name.part")
  if [ "$got" != "$size" ]; then
    echo "ERROR: $name arrived incomplete ($got of $size bytes); will retry next run"
    rm -f "$DEST/$name.part"
    continue
  fi
  mv "$DEST/$name.part" "$DEST/$name"
  echo "Copied $name ($size bytes)"
  copied=$((copied + 1))
done <<< "$listing"
echo "Copied $copied new file(s)"

# Remove local copies older than KEEP_DAYS, judged by the date in the file name.
cutoff=$(date -d "-$KEEP_DAYS days" +%Y%m%d)
for f in "$DEST"/*.gpg; do
  [ -e "$f" ] || continue
  day=$(basename "$f" | sed -E 's/^[a-z]+-([0-9]{8})-.*/\1/')
  if [[ $day =~ ^[0-9]{8}$ ]] && [ "$day" -lt "$cutoff" ]; then
    rm -f "$f" && echo "Deleted old copy: $(basename "$f")"
  fi
done

# Warn when the newest database backup here is more than 3 days old.
newest=$(ls "$DEST" | grep -E '^db-[0-9]{8}-' | sort | tail -1 || true)
if [ -z "$newest" ]; then
  echo "WARNING: no database backups in $DEST"
elif [ "${newest:3:8}" -lt "$(date -d '-3 days' +%Y%m%d)" ]; then
  echo "WARNING: newest database backup is $newest, more than 3 days old"
fi
