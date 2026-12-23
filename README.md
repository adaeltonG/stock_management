# Stock Manager

A stock management platform: items, deliveries (manual or from invoice photos), taking stock out with
barcode scanning, iPad-friendly stock takes, users and roles, and reports on screen / PDF / CSV.

| Part | Tech |
|------|------|
| `frontend/` | Next.js 16, TypeScript, Tailwind CSS (green theme) |
| `backend/` | Express 5, TypeScript, Prisma 7, PostgreSQL |
| Invoice reading | Tesseract OCR, running locally on your server (free, no external API) |
| Hosting | Docker Compose: Postgres + API + web app + Caddy (automatic HTTPS) |

## Features

- **Two buildings (The Tower, AI Center)**: one shared item catalogue; stock, reorder levels, deliveries, stock takes, movements and reports are kept per building. Switch with the toggle at the top. A user can be tied to one building (they only see that one) or left on "All buildings". When upgrading an existing install, all existing stock and history is assigned to The Tower and AI Center starts at zero.
- **Login & users**: three roles.
  - **Admin**: everything, including managing users.
  - **Manager**: items, deliveries, stock takes, reports, settings.
  - **Staff**: take stock out, count during stock takes, view items.
- **Items**: SKU (auto-generated if blank), barcode, category, supplier, unit, cost, reorder level; full history per item; manual adjustments with a reason; archive.
- **Import items** from Excel (.xlsx), CSV or a Google Sheets link. Columns are matched automatically (you can change the mapping), rows are checked before importing, and existing items are updated by SKU / barcode / name. There's a downloadable template.
- **Stock in (deliveries)**:
  - Enter manually, or
  - **Scan an invoice photo**: OCR reads the invoice number, date, supplier and item lines, then matches lines to your items. You review everything before stock changes. Confirmed matches are remembered, so the same supplier's next invoice matches automatically.
  - Optionally updates item cost prices from the delivery.
- **Take stock out**: scan barcodes with the iPad/phone camera, a USB/Bluetooth handheld scanner, or search by name. Big +/− buttons, a reason, and a reference. Prevents taking more than is in stock.
- **Barcode labels**: print labels (EAN/UPC, or Code 128 from the SKU when an item has no barcode).
- **Stock take (iPad)**: big tiles, a number pad, a one-tap **Matches** button, scan-to-count mode, filters (to count / counted / differences), progress bar, and several people can count at once. When finished, stock is corrected and a variance report is available.
- **Reports**, viewed in the portal or downloaded as **PDF** or **CSV**:
  Stock on hand & valuation, Low stock / reorder, Stock movements, Usage by item, Deliveries received, Stock take variance.
- **Dashboard**: stock value, low/out of stock, usage chart, recent activity.

---

## Deploying on your Linux server

### 1. Install Docker

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # then log out and back in
```

### 2. Copy the project and configure it

```bash
sudo mkdir -p /opt/stock_management && sudo chown $USER /opt/stock_management
# copy this folder there (git clone, scp, rsync...), then:
cd /opt/stock_management
cp .env.example .env
nano .env
```

Fill in `.env`:

- `SITE_ADDRESS`: see **HTTPS** below.
- `POSTGRES_PASSWORD`, `JWT_SECRET`, `ADMIN_PASSWORD`: generate with `openssl rand -hex 24` (letters/numbers only).
- `ADMIN_EMAIL`: the first admin login.

### 3. Start it

```bash
docker compose up -d --build
docker compose logs -f backend    # wait for "Stock API listening"
```

Open `https://<SITE_ADDRESS>`, sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`, then **change the password** under *My account*.

### HTTPS (needed for camera barcode scanning)

Browsers only allow the camera on HTTPS. Choose one:

1. **A domain (recommended).** Point a DNS record (e.g. `stock.yourcompany.com`) at the server, open ports 80 and 443, and set
   `SITE_ADDRESS=stock.yourcompany.com`. Caddy gets a free Let's Encrypt certificate automatically.
2. **Local network only.** Set `SITE_ADDRESS=https://192.168.x.x` (the server's IP). Caddy creates its own certificate;
   each iPad/phone must trust it once. Get the root certificate with
   `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./root.crt`, AirDrop or email it to the iPad, install it, then enable it under
   *Settings → General → About → Certificate Trust Settings*.

Handheld USB/Bluetooth scanners work without HTTPS. They type the code like a keyboard.

### Under a path of an existing site (nginx)

If the server already runs nginx, skip Caddy and serve the app at e.g. `https://example.com/stock`:

1. In `.env`, also set:

   ```bash
   COMPOSE_PROJECT_NAME=stock
   COMPOSE_FILE=docker-compose.yml:docker-compose.server.yml
   BASE_PATH=/stock
   FRONTEND_PORT=3500
   BACKEND_PORT=4500
   ```

2. `docker compose up -d --build`. The app now listens on localhost only.
3. Copy `deploy/nginx-stock.conf` to `/etc/nginx/snippets/stock.conf`, add `include /etc/nginx/snippets/stock.conf;`
   inside the site's `server` block, then `nginx -t && systemctl reload nginx`.

`BASE_PATH` is built into the web app, so rebuild after changing it. The site must be on HTTPS.

### Updating

```bash
cd /opt/stock_management
# get the new code, then:
docker compose up -d --build
```

Database migrations run automatically when the backend starts.

### Backups

```bash
chmod +x scripts/backup.sh
./scripts/backup.sh          # writes backups/db-<date>.dump and backups/uploads-<date>.tar.gz
```

Schedule it daily with cron (example in the script). Backups older than 30 days are deleted after
each successful run (set `KEEP_DAYS` to change this).

#### Encrypted offsite copies

Set `BACKUP_PASSPHRASE_FILE` to a root-only file holding a long random passphrase, and each run
also writes AES-256 encrypted copies to `backups/offsite/*.gpg`. Only those files leave the server.

```bash
sudo sh -c 'umask 077; openssl rand -base64 48 > /etc/stock-backup.passphrase'
# in the cron line:  BACKUP_PASSPHRASE_FILE=/etc/stock-backup.passphrase ./scripts/backup.sh
```

**Keep a copy of the passphrase somewhere other than the server** (a password manager). Without it
the offsite copies can't be opened.

`scripts/pull-offsite-backups.sh` copies the encrypted files to another machine over SSH (only new
files, keeps 90 days, writes `pull.log` next to the backups). Run it from a scheduled task.

Restore from an encrypted copy:

```bash
gpg --decrypt db-YYYYMMDD-HHMMSS.dump.gpg > db-YYYYMMDD-HHMMSS.dump      # asks for the passphrase
gpg --decrypt uploads-YYYYMMDD-HHMMSS.tar.gz.gpg > uploads-YYYYMMDD-HHMMSS.tar.gz
```

Restore a database dump:

```bash
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < backups/db-YYYYMMDD-HHMMSS.dump
```

Restore the invoice photos:

```bash
docker compose exec -T backend sh -c 'rm -rf /data/uploads && tar -xzf - -C /data' < backups/uploads-YYYYMMDD-HHMMSS.tar.gz
```

---

## Using it on the iPad

- Open the site in Safari → Share → **Add to Home Screen** for a full-screen app icon.
- **Stock take**: tap an item to open the number pad, or tap **Matches** when the shelf count equals the system figure.
  Turn on *Each scan adds 1* to count by scanning every unit.
- A Bluetooth barcode scanner paired with the iPad works on *Take stock out*, *Stock take* and *Items*.

## Invoice scanning tips

- Lay the invoice flat, in good light, filling the frame. Printed invoices work well; handwriting doesn't.
- The first scan after a restart downloads the OCR language data (~10 MB) and takes a little longer.
- Nothing changes in stock until you press **Add to stock**, so you can always fix lines first.

---

## Local development

Requires Node.js 22+ and a Postgres database.

```bash
# Database (Docker):
docker compose -f docker-compose.dev.yml up -d

# API: http://localhost:4000
cd backend
cp .env.example .env
npm install
npx prisma migrate dev
SEED_DEMO_DATA=true npx prisma db seed   # admin@example.com / ChangeMe123! plus demo items
npm run dev

# Web app: http://localhost:3000
cd ../frontend
npm install
npm run dev
```

No Docker? `npx prisma dev` (from `backend/`) starts a local Postgres with no install; put the URL it prints
in `DATABASE_URL`.

### Project layout

```
backend/
  prisma/schema.prisma      database schema
  src/routes/               API endpoints (auth, users, items, movements, stock-entries, stock-takes, imports, reports)
  src/services/             OCR, invoice parser, spreadsheet import, reports + PDF/CSV rendering
frontend/
  src/app/(app)/            pages (dashboard, items, take, stock-in, stock-take, movements, reports, users, settings)
  src/components/           UI kit, barcode scanner, number pad, item picker...
docker-compose.yml          production stack
docker-compose.server.yml   override for running behind an existing nginx, under a path
deploy/nginx-stock.conf     nginx locations for that setup
Caddyfile                   HTTPS reverse proxy
```
