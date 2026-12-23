#!/usr/bin/env bash
# DB + 업로드 파일 백업. 사용: DATABASE_URL=... UPLOAD_DIR=... scripts/backup.sh [저장 폴더]
# 백업에는 개인정보가 들어 있다. 저장 위치를 암호화하고 접근 권한을 제한할 것.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL 필요}" "${UPLOAD_DIR:?UPLOAD_DIR 필요}"
umask 077
out="${1:-./backups}/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$out" "$UPLOAD_DIR"
# DB를 먼저 받는다: 이후 추가된 파일은 남는 파일일 뿐, DB가 가리키는 파일이 빠지지 않는다
pg_dump --format=custom --no-owner --no-privileges --file="$out/db.dump" "$DATABASE_URL"
tar -C "$UPLOAD_DIR" -czf "$out/uploads.tar.gz" .
(cd "$out" && sha256sum db.dump uploads.tar.gz > SHA256SUMS)
echo "$out"
