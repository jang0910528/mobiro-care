#!/bin/bash
# 시험용 사이트를 Vercel 안에서 만든다. ACCESS_CODE 없이는 만들지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ACCESS_CODE:?}" "${APP_SECRET:?}" "${DEMO_PASSWORD:?}" "${DATABASE_URL:?}"
npx vite build
NODE_ENV=development UPLOAD_DIR=/tmp/seed-uploads node server/migrate.ts
NODE_ENV=development UPLOAD_DIR=/tmp/seed-uploads node server/seed-demo.ts | grep -v '비밀번호'
npm prune --omit=dev --no-audit --no-fund
O=.vercel/output F=.vercel/output/functions/index.func
rm -rf "$O"; mkdir -p "$F"
cp -r server shared db dist node_modules package.json "$F"
echo "export { default } from './server/vercel.ts'" > "$F/index.mjs"
echo "{\"runtime\":\"nodejs22.x\",\"handler\":\"index.mjs\",\"launcherType\":\"Nodejs\",\"shouldAddHelpers\":false,\"maxDuration\":60,\"memory\":1024,\"regions\":[\"${TRIAL_REGION:-sin1}\"]}" > "$F/.vc-config.json"
echo '{"version":3,"routes":[{"src":"/.*","dest":"/index"}]}' > "$O/config.json"
