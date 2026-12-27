#!/bin/sh
# Syncs every service's schema. Stops on a change that could lose data, such as
# a new unique constraint on existing rows. Check those rows, then rerun with
# --accept-data-loss as the argument.
set -eu
: "${DATABASE_BASE_URL:?e.g. postgresql://user:pass@postgres:5432/ecommerce}"
for pair in auth=auth gateway=gateway user=user_service product=product_service \
  cart=cart_service order=order_schema payment=payment_service \
  notification=notification_service search=search_service admin=admin_service; do
  name="${pair%%=*}"
  echo "=== $name ==="
  DATABASE_URL="${DATABASE_BASE_URL}?schema=${pair#*=}" \
    npx prisma db push --skip-generate --schema "schemas/$name/prisma/schema.prisma" "$@"
done
