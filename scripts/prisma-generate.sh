#!/usr/bin/env bash
# Generates every service's Prisma client into services/<name>/node_modules/@prisma/<name>.
# Runs after `npm install`, which prunes those generated folders.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
ls services | xargs -P 4 -I{} sh -c \
  'cd services/{} && out=$(npx prisma generate 2>&1) || { echo "prisma generate failed: {}"; echo "$out"; exit 1; }'
echo "Prisma clients generated."
