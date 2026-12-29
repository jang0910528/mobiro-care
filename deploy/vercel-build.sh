#!/bin/bash
# 시험용 사이트를 Vercel 안에서 만든다. ACCESS_CODE 없이는 만들지 않는다.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ACCESS_CODE:?}" "${APP_SECRET:?}" "${DEMO_PASSWORD:?}" "${DATABASE_URL:?}"
npx vite build
NODE_ENV=development UPLOAD_DIR=/tmp/seed-uploads node server/migrate.ts
NODE_ENV=development UPLOAD_DIR=/tmp/seed-uploads node server/seed-demo.ts | grep -v '비밀번호'
NODE_ENV=development UPLOAD_DIR=/tmp/seed-uploads node server/trial-accounts.ts
# Vercel은 CommonJS가 ES 모듈을 require하는 것을 지원하지 않아 그런 패키지만 미리 바꾼다
npx rolldown node_modules/content-disposition/dist/index.js --format cjs --platform node --file /tmp/content-disposition.cjs
npm prune --omit=dev --no-audit --no-fund
O=.vercel/output F=.vercel/output/functions/index.func
rm -rf "$O"; mkdir -p "$F"
cp -r server shared db dist node_modules package.json "$F"
cp /tmp/content-disposition.cjs "$F/node_modules/content-disposition/dist/index.js"
sed -i 's/"type": "module"/"type": "commonjs"/' "$F/node_modules/content-disposition/package.json"
echo "export { default } from './server/vercel.ts'" > "$F/index.mjs"
echo "{\"runtime\":\"nodejs22.x\",\"handler\":\"index.mjs\",\"launcherType\":\"Nodejs\",\"shouldAddHelpers\":false,\"maxDuration\":60,\"memory\":1024,\"regions\":[\"${TRIAL_REGION:-sin1}\"]}" > "$F/.vc-config.json"
echo '{"version":3,"routes":[{"src":"/.*","dest":"/index"}]}' > "$O/config.json"
# Vercel과 같은 조건으로 한 번 불러 본다. 실패하면 배포하지 않는다
(cd "$F" && NODE_ENV=production UPLOAD_DIR=/tmp/seed-uploads node --no-experimental-require-module --input-type=module -e "await import('./index.mjs'); process.exit(0)")
