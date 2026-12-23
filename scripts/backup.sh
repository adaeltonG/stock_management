#!/bin/sh
# Back up the database and uploaded invoice photos into ./backups
# Run from the project folder. Example cron (daily at 2am):
#   0 2 * * * cd /opt/stock_management && ./scripts/backup.sh >> backups/backup.log 2>&1
set -e
KEEP_DAYS=${KEEP_DAYS:-30}
mkdir -p backups
STAMP=$(date +%Y%m%d-%H%M%S)
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "backups/db-$STAMP.dump"
docker compose exec -T backend tar -czf - -C /data uploads > "backups/uploads-$STAMP.tar.gz"
echo "Backup written: backups/db-$STAMP.dump and backups/uploads-$STAMP.tar.gz"

# Offsite copies: when BACKUP_PASSPHRASE_FILE is set, also write AES-256 encrypted copies into
# backups/offsite. Only these encrypted files ever leave the server. Restore needs the passphrase:
#   gpg --decrypt db-YYYYMMDD-HHMMSS.dump.gpg > db-YYYYMMDD-HHMMSS.dump
if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then
  [ -s "$BACKUP_PASSPHRASE_FILE" ] || { echo "Passphrase file $BACKUP_PASSPHRASE_FILE is missing or empty" >&2; exit 1; }
  mkdir -p backups/offsite
  for f in "db-$STAMP.dump" "uploads-$STAMP.tar.gz"; do
    gpg --batch --yes --quiet --no-symkey-cache --pinentry-mode loopback \
        --passphrase-file "$BACKUP_PASSPHRASE_FILE" --symmetric --cipher-algo AES256 \
        --output "backups/offsite/$f.gpg.part" "backups/$f"
    mv "backups/offsite/$f.gpg.part" "backups/offsite/$f.gpg"
  done
  echo "Encrypted copies written: backups/offsite/db-$STAMP.dump.gpg and backups/offsite/uploads-$STAMP.tar.gz.gpg"
fi

# Only reached when the new backup succeeded, so a failing backup never erases the old ones.
find backups -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mmin +$((KEEP_DAYS * 1440)) -print -delete | sed 's/^/Deleted old backup: /'
if [ -d backups/offsite ]; then
  find backups/offsite -maxdepth 1 -type f -name '*.gpg' -mmin +$((KEEP_DAYS * 1440)) -print -delete | sed 's/^/Deleted old backup: /'
fi
