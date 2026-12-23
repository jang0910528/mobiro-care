#!/usr/bin/env bash
# 복구. 비어 있는 DB와 비어 있는 업로드 폴더에만 실행된다(기존 데이터를 덮어쓰지 않음).
# 사용: DATABASE_URL=새_DB UPLOAD_DIR=새_폴더 scripts/restore.sh backups/20260101T000000Z
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL 필요}" "${UPLOAD_DIR:?UPLOAD_DIR 필요}"
src="${1:?백업 폴더 경로 필요}"
(cd "$src" && sha256sum --check --quiet SHA256SUMS)
n=$(psql "$DATABASE_URL" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
[ "$n" = 0 ] || { echo "중단: 대상 DB에 테이블 ${n}개가 있습니다. 새 DB를 지정하세요." >&2; exit 1; }
mkdir -p "$UPLOAD_DIR"
[ -z "$(ls -A "$UPLOAD_DIR")" ] || { echo "중단: $UPLOAD_DIR 가 비어 있지 않습니다." >&2; exit 1; }
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$DATABASE_URL" "$src/db.dump"
tar -C "$UPLOAD_DIR" -xzf "$src/uploads.tar.gz"
echo "복구 완료"
