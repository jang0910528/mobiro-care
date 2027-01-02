#!/bin/bash
# 베트남 서버에 까는 잘로 중계. 잘로는 베트남 밖의 서버에 회원 정보를 주지 않으므로(-501) 회원 정보를 묻는 요청 하나만 대신 보낸다.
# Ubuntu 24.04에서 root로: bash zalo-relay.sh <중계 주소> <열쇠>
# 앱에는 ZALO_GRAPH_URL=https://<중계 주소>/<열쇠> 를 넣는다. 비밀키(ZALO_APP_SECRET)는 이 서버에 두지 않는다.
set -euo pipefail
HOST=${1:?중계 주소를 넣어 주세요} KEY=${2:?열쇠를 넣어 주세요} OUT=${3:-/etc/caddy/Caddyfile} ZALO=${ZALO:-https://graph.zalo.me}
[[ $KEY =~ ^[A-Za-z0-9]{32,}$ ]] || { echo '열쇠는 영문과 숫자 32자 이상이어야 합니다'; exit 1; }
if [ "$OUT" = /etc/caddy/Caddyfile ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get install -y -qq caddy
  [ ! -f "$OUT" ] || [ -f "$OUT.before-zalo" ] || cp "$OUT" "$OUT.before-zalo"
fi
cat > "$OUT" <<CONF
$HOST {
	@me {
		method GET
		path /$KEY/v2.0/me
	}
	handle @me {
		uri strip_prefix /$KEY
		reverse_proxy $ZALO {
			header_up Host {upstream_hostport}
			# 처음 부른 서버(베트남 밖)의 주소를 잘로에 알리지 않는다
			header_up -X-Forwarded-For
			header_up -X-Forwarded-Host
			header_up -X-Forwarded-Proto
		}
	}
	respond 404
}
CONF
[ "$OUT" != /etc/caddy/Caddyfile ] && exit 0
if command -v ufw >/dev/null && ufw status | grep -q 'Status: active'; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi
systemctl enable caddy >/dev/null 2>&1; systemctl restart caddy; sleep 3
systemctl is-active --quiet caddy && echo '설치 완료' || { echo '설치 실패'; journalctl -u caddy -n 20 --no-pager; exit 1; }
