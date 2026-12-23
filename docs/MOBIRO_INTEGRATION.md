# 기존 MOBIRO 연동 안내

현재 상태: Care 쪽 로그인 연동 API와 화면 처리가 준비되어 있고 **비활성**입니다. 기존 MOBIRO 코드는 수정하지 않았으며, 아래 "MOBIRO에서 만들 것"이 끝나야 켤 수 있습니다.

## 원칙

- 서로의 DB에 직접 접속하지 않고 서버 간 API로만 통신합니다.
- 이름·전화번호·장기 토큰을 URL에 넣지 않습니다. URL의 `#` 뒤에 한 번만 쓰는 짧은 코드만 넣습니다.
- 동의 없이 Care 회원을 자동으로 만들지 않습니다.
- 포인트는 MOBIRO가 원본입니다. Care는 연동 전까지 포인트를 표시·적립·차감하지 않습니다.

## 로그인 흐름

1. MOBIRO 앱에서 Care를 누르면 MOBIRO 서버가 일회용 코드(60초 이내, 1회용)를 발급합니다.
2. WebView로 `https://<Care 도메인>/#mobiro_code=<코드>`를 엽니다. `#` 뒤의 값은 서버 로그와 리퍼러에 남지 않습니다.
3. Care 화면이 주소에서 코드를 읽어 `POST /api/auth/mobiro {"code"}`를 호출합니다(화면 처리 포함, 실제 MOBIRO 서버와는 미시험).
4. Care 서버가 MOBIRO 서버에 코드를 확인하고 Care 세션을 시작합니다.

## MOBIRO에서 만들 것

코드 확인 API 하나입니다. 5초 안에 응답해야 합니다.

```
POST <MOBIRO_SSO_EXCHANGE_URL>
{"client_id":"...","client_secret":"...","code":"16~256자"}

200 {"userId":"...","name":"...","phone":"0901234567","phoneVerified":true,"lang":"vi","country":"VN"}
```

사용했거나 만료된 코드는 4xx로 거부하고, `client_secret`은 상수 시간 비교를 권장합니다.

## 계정 연결 규칙

| 상황 | 결과 |
|---|---|
| 이미 연결된 계정 | 로그인 |
| 인증된 전화번호가 같은 Care 회원 | 연결 후 로그인 |
| Care 회원이 아님 | `409 signup_required`. 약관 동의가 있는 가입 화면으로 안내 |
| 전화번호 미인증 | 번호로 연결하지 않음 |

## 켜는 방법

`MOBIRO_SSO_EXCHANGE_URL`, `MOBIRO_SSO_CLIENT_ID`, `MOBIRO_SSO_CLIENT_SECRET`, `MOBIRO_RETURN_URL`을 넣고 재시작합니다. 비우면 즉시 꺼집니다.

## 이후 단계에서 정할 것

차량 정보 가져오기(`vehicles.mobiro_vehicle_id` 칸은 준비됨), 정비 이력 공유 동의, 포인트 적립·차감의 중복 방지와 취소 규칙, WebView의 위치·사진 권한과 뒤로 가기 동작.
