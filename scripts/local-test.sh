#!/usr/bin/env bash
# Serves a built copy of the api and web as the stable local test copy: 3040/3041 on erp_for_home.
# Day-to-day development runs on 3050/3051 on erp_for_home_dev (scripts/local-dev.sh), so rebuilding
# or a half-finished change never breaks what is being tested. Pass --no-build to serve the last build.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
out=$root/.local-test
cd "$root"

if [ "${1:-}" != "--no-build" ]; then
  (cd apps/api && npx prisma generate >/dev/null && node ../../scripts/build-api.mjs)
  (cd apps/web && NEXT_PUBLIC_TEST_SWITCH=1 API_URL=http://localhost:3040 npx next build)
  rm -rf "$out.new" && mkdir -p "$out.new"
  cp -R apps/web/.next/standalone "$out.new/web"
  cp -R apps/web/.next/static "$out.new/web/apps/web/.next/static"
  cp -R apps/web/public "$out.new/web/apps/web/public"
  # The api bundle stays inside apps/api so its npm packages resolve exactly as in development.
  rm -rf apps/api/.test-dist && cp -R apps/api/dist apps/api/.test-dist
  rm -rf "$out" && mv "$out.new" "$out"
fi

(cd apps/api && npx prisma migrate deploy >/dev/null)
trap 'kill 0' EXIT
(cd apps/api && PORT=3040 node --env-file-if-exists=.env .test-dist/main.js) &
(cd "$out/web/apps/web" && PORT=3041 HOSTNAME=0.0.0.0 API_URL=http://localhost:3040 JWKS_URL=http://localhost:3040/.well-known/jwks.json node server.js) &
wait
