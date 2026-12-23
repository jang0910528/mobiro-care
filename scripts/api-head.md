# API

`scripts/api-doc.py`가 서버 코드에서 생성합니다. 직접 고치지 말고 경로를 바꾼 뒤 다시 실행하세요.

- 기본 주소: `https://<도메인>`. 요청·응답은 JSON, 금액은 정수(VND), 시각은 UTC ISO 8601.
- 인증: 로그인하면 HttpOnly 쿠키 `care_session`이 발급됩니다. 토큰을 URL이나 본문으로 주고받지 않습니다.
- 변경 요청(POST/PUT/PATCH/DELETE)은 `Origin`이 서비스 주소와 같아야 합니다. 다르면 `403 bad_origin`.
- 오류: `{"error":"코드","fields":[...]}`. 코드별 문구는 `shared/i18n/*.json`의 `err.*`에 있습니다.
- 비밀번호 재확인: `403 elevation_required`를 받으면 `/api/auth/elevate` 후 10분 안에 다시 요청합니다.
- 중복 방지: 예약·견적 요청은 `idempotency_key`(UUID)를 받습니다. 같은 키로 다시 보내면 처음 만든 건이 돌아옵니다.
- 가격 변동: 화면에 보인 합계(`expected_total`)가 서버 계산과 다르면 `409 price_changed`이며 예약되지 않습니다.
- 입력 칸은 서버 검증 규칙(zod) 원문입니다. 주요 오류: 401 로그인 필요, 403 권한 없음, 404 없음, 409 상태 충돌, 429 요청 과다.
