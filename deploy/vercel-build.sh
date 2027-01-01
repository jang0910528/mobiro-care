#!/bin/bash
# 사이트를 Vercel 안에서 만든다. 데모 비밀번호는 접속 암호(ACCESS_CODE)가 있는 시험용 사이트에서만 쓴다.
# DEMO_PASSWORD가 있으면 데모 자료를 넣는다. 데모를 지운 뒤에는 이 변수를 없애야 다시 들어가지 않는다.
# DEMO_PURGE=check는 지울 건수만 세고, DEMO_PURGE=yes는 정말 지운다(되돌릴 수 없다).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${DEMO_PASSWORD:-}" ]; then : "${ACCESS_CODE:?데모는 접속 암호가 있을 때만 넣는다}"; fi
: "${APP_SECRET:?}" "${DATABASE_URL:?}"
npx vite build
db() { NODE_ENV=development UPLOAD_DIR=/tmp/seed-uploads node "$@"; }
db server/migrate.ts
if [ -n "${ADMIN_EMAIL:-}" ] && [ -n "${ADMIN_PASSWORD:-}" ]; then db server/create-admin.ts; fi
if [ "${DEMO_PURGE:-}" = yes ]; then db server/purge-demo.ts --yes
elif [ -n "${DEMO_PASSWORD:-}" ]; then
  db server/seed-demo.ts | grep -v '비밀번호'
  db server/trial-accounts.ts
  if [ "${DEMO_PURGE:-}" = check ]; then db server/purge-demo.ts; fi
fi
if [ -n "${CHECK_BANK:-}${CHECK_OPEN:-}" ]; then db server/set-bank.ts; fi
if [ -n "${EXPERT_PHOTO:-}" ]; then FILE_STORE=db db server/set-photo.ts; fi
if [ "${COUNTS:-}" = yes ]; then db server/counts.ts || true; fi
db server/check-mail.ts || true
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
