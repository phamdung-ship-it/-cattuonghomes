#!/usr/bin/env bash
# Development copy on 3050/3051 against erp_for_home_dev, beside the test copy (scripts/local-test.sh).
# Create the database once with:
#   docker exec erp-for-home-db-1 sh -c 'createdb -U "$POSTGRES_USER" erp_for_home_dev && pg_dump -U "$POSTGRES_USER" erp_for_home | psql -q -U "$POSTGRES_USER" erp_for_home_dev'
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
db=$(grep '^DATABASE_URL=' apps/api/.env | cut -d= -f2- | sed -E 's#/erp_for_home($|[?])#/erp_for_home_dev\1#')
trap 'kill 0' EXIT
(cd apps/api && DATABASE_URL="$db" npx prisma migrate deploy >/dev/null && DATABASE_URL="$db" PORT=3050 npx tsx watch --env-file-if-exists=.env src/main.ts) &
(cd apps/web && NEXT_PUBLIC_TEST_SWITCH=1 API_URL=http://localhost:3050 JWKS_URL=http://localhost:3050/.well-known/jwks.json npx next dev -p 3051) &
wait
