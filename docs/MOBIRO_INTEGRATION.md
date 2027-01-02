# 기존 MOBIRO 연동 안내

현재 상태: Care와 MOBIRO CHECK 고객 앱 쪽 로그인 연동 API와 화면 처리가 준비되어 있고 **비활성**입니다. 기존 MOBIRO 코드는 수정하지 않았으며, 아래 "MOBIRO에서 만들 것"이 끝나야 켤 수 있습니다.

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

### MOBIRO CHECK 고객 앱

같은 방식입니다. MOBIRO에 로그인한 회원이 CHECK을 누르면 `https://check.mobiro.co/#mobiro_code=<코드>`를 엽니다. `/bookings#mobiro_code=…`처럼 다른 화면을 바로 열어도 됩니다.

- MOBIRO에 로그인하지 않았으면 코드 없이 엽니다. CHECK은 로그인 안내를 보여 줍니다.
- MOBIRO에서 로그아웃하거나 계정을 바꾸면 MOBIRO 앱이 WebView의 CHECK 쿠키도 지워야 합니다. 그러지 않으면 앞사람의 CHECK 로그인이 남습니다.
- 코드를 넘긴 계정이 CHECK 회원이 아니면 남아 있던 로그인을 끝내고 가입 화면을 엽니다. 첫 이용 때 약관 동의만 한 번 받습니다. 이름과 번호는 모비로가 준 것을 쓰고 다시 인증하지 않습니다. 모비로가 인증하지 않은 번호는 연락처로만 둡니다. 그 뒤에는 자동으로 로그인됩니다.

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
| Care 회원이 아님 | `409 signup_required`. 약관 동의가 있는 가입 화면으로 안내. CHECK은 `POST /api/auth/mobiro/signup`으로 가입하며 모비로 계정과 이어진다 |
| 전화번호 미인증 | 번호로 연결하지 않음 |

## 켜는 방법

`MOBIRO_SSO_EXCHANGE_URL`, `MOBIRO_SSO_CLIENT_ID`, `MOBIRO_SSO_CLIENT_SECRET`, `MOBIRO_RETURN_URL`을 넣고 재시작합니다. 비우면 즉시 꺼집니다.

## 이후 단계에서 정할 것

정비 이력 공유 동의, 포인트 적립·차감의 중복 방지와 취소 규칙, WebView의 위치·사진 권한과 뒤로 가기 동작.

## 내 차고 연결 (설계만 있음, 미구현)

차량 관리 화면은 MOBIRO의 **내 차고** 하나로 둡니다. Care에는 내 차고가 없고, 예약과 견적 때 정비소에 전달할 차량 정보만 받습니다.

연결하면 다음처럼 동작하도록 만듭니다.

1. 로그인 연동이 된 회원이 차량 정보 제공에 동의합니다. 동의 전에는 가져오지 않습니다.
2. Care 서버가 MOBIRO 서버에서 그 회원의 차량 목록을 읽어 예약 화면의 차량 선택에 보여 줍니다.
3. 같은 차량이 두 번 생기지 않게 `vehicles.mobiro_vehicle_id`(중복 불가 칸, 준비됨)로 맞춥니다. 연결된 차량은 MOBIRO에서만 수정합니다.
4. 거래가 끝나면 정비 내역을 MOBIRO 내 차고로 보냅니다(별도 동의). Care의 `maintenance_records`에는 지금도 완료된 거래가 쌓이므로 연결 전 이력도 보낼 수 있습니다.

MOBIRO에서 만들 것: 회원별 차량 목록 조회 API, 정비 내역 받기 API, 차량 변경·삭제 알림. 예시 응답:

```
200 {"vehicles":[{"id":"...","plate":"51K-123.45","make":"Toyota","model":"Vios","year":2021,"fuel":"gasoline","mileage":46320}]}
```

## 모비로 앱에서 온 방문 구분

관리자의 방문 현황은 모비로에서 온 사람을 **모비로 › 모비로 앱 / 모비로 웹사이트**로 나눕니다. 안드로이드 앱은 표시가 없어도 구분되지만, 아이폰 앱(SFSafariViewController)과 웹(`noreferrer`)은 아무 흔적이 남지 않습니다. 모비로에서 CHECK을 여는 주소에 이름을 붙이면 모두 구분됩니다. 모비로의 다른 동작은 바뀌지 않습니다.

| 여는 곳 | 주소 |
|---|---|
| 앱, 위쪽 바로가기 | `https://check.mobiro.co/?utm_source=mobiro-app&utm_medium=shortcut` |
| 앱, 배너 | `https://check.mobiro.co/?utm_source=mobiro-app&utm_medium=banner` |
| 웹(mobiro.co) | `https://check.mobiro.co/?utm_source=mobiro-web` |

통합 로그인 코드를 함께 보낼 때는 `/?utm_source=mobiro-app#mobiro_code=<코드>`처럼 `#` 앞에 둡니다. `utm_medium`은 어느 버튼인지 나누어 보고 싶을 때만 씁니다.
