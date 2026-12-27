#!/usr/bin/env bash
# Syncs every service's Prisma schema into its own Postgres schema.
#   DATABASE_BASE_URL=postgresql://user:pass@host:port/db bash scripts/db-push.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_BASE_URL:=postgresql://postgres:postgres@localhost:5433/ecommerce}"
for pair in auth=auth gateway=gateway user=user_service product=product_service \
  cart=cart_service order=order_schema payment=payment_service \
  notification=notification_service search=search_service admin=admin_service; do
  echo "=== ${pair%%=*} ==="
  (cd "services/${pair%%=*}" &&
    DATABASE_URL="${DATABASE_BASE_URL}?schema=${pair#*=}" npx prisma db push --skip-generate "$@")
done
