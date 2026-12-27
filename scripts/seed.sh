#!/usr/bin/env bash
# Creates the admin account and promotes it. Safe to run repeatedly.
#   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='...' bash scripts/seed.sh
# Needs the gateway and auth running, and DATABASE_URL (or services/auth/.env)
# pointing at the auth schema. Against the compose stack, promote with:
#   docker compose ... exec -e ADMIN_EMAIL=... auth node dist/scripts/promote-admin.js
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ADMIN_EMAIL:?set ADMIN_EMAIL}"
: "${ADMIN_PASSWORD:?set ADMIN_PASSWORD}"
BASE_URL="${BASE_URL:-http://localhost:3000}"

body=$(jq -n --arg e "$ADMIN_EMAIL" --arg p "$ADMIN_PASSWORD" --arg u "admin$(date +%s)" \
  '{email:$e, password:$p, username:$u, firstName:"Site", lastName:"Admin"}')
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/v1/auth/register" \
  -H 'Content-Type: application/json' -d "$body")
case "$code" in
  # Registered here with our own password, so it is safe to promote unverified.
  201) echo "registered $ADMIN_EMAIL"; export ALLOW_UNVERIFIED=true ;;
  409)
    # Someone else may have claimed the address: prove the password is ours.
    login=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE_URL/api/v1/auth/login" \
      -H 'Content-Type: application/json' \
      -d "$(jq -n --arg e "$ADMIN_EMAIL" --arg p "$ADMIN_PASSWORD" '{email:$e, password:$p}')")
    [ "$login" = 200 ] || { echo "$ADMIN_EMAIL exists but could not sign in with ADMIN_PASSWORD (HTTP $login); not promoting it" >&2; exit 1; }
    echo "$ADMIN_EMAIL already exists" ;;
  *) echo "register failed: HTTP $code" >&2; exit 1 ;;
esac

(cd services/auth && ADMIN_EMAIL="$ADMIN_EMAIL" npx ts-node-dev --transpile-only --quiet src/scripts/promote-admin.ts)
echo "Sign in again to pick up the admin role."
