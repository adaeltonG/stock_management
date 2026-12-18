#!/bin/sh
set -e
echo "Applying database migrations..."
npx prisma migrate deploy
echo "Making sure the admin account exists..."
npx prisma db seed
echo "Starting API..."
exec node dist/index.js
