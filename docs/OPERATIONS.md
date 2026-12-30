# 환경 구성·배포·롤백·백업

## 환경 분리

| | 개발 | 스테이징 | 운영 |
|---|---|---|---|
| 설정 파일 | `.env` | `deploy/.env.staging` | `deploy/.env.production` |
| DB | `mobiro_care` | 별도 서버 또는 별도 볼륨 | 별도 서버 |
| `NODE_ENV` | development | production | production |
| 데모 데이터 | 가능 | 불가 | 불가 |

자동 시험은 이름이 `_test`로 끝나는 DB만 사용하고, 실행할 때마다 그 DB를 비웁니다. 설정 파일은 커밋하지 않습니다.

## 환경변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `PUBLIC_ORIGIN` | 예 | 서비스 주소. 변경 요청의 출처 검사와 보안 쿠키에 사용 |
| `CHECK_ORIGIN` | CHECK 운영에 필요 | CHECK이 열리는 주소의 앞부분. 화면은 그 뒤의 `/check`에 있다(예: `https://mobiro.co`이면 `https://mobiro.co/check`). 비우면 CHECK가 꺼짐. Docker 구성에서는 `CHECK_DOMAIN`으로 자동 설정 |
| `DATABASE_URL` | 예 | PostgreSQL 접속 주소 |
| `APP_SECRET` | 예 | 32자 이상. 짧으면 운영 모드에서 시작하지 않음 |
| `UPLOAD_DIR` | 예 | 업로드 폴더. 반드시 영구 디스크 |
| `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | 고객 가입에 필요 | 아래 참고 |
| `ZALO_APP_ID`, `ZALO_APP_SECRET` | 고객과 전문가의 잘로 로그인에 필요 | developers.zalo.me에서 앱을 만들고 Callback URL에 `<CHECK_ORIGIN>/check/api/auth/zalo/callback`을 등록. 비우면 단추를 눌렀을 때 준비 중으로 안내. 실제 Zalo 서버와는 아직 시험하지 않았으므로 켠 뒤 로그인과 연결을 한 번씩 확인 |
| `MAP_TILE_URL`, `MAP_ATTRIBUTION` | 권장 | 상용 지도 타일 주소와 출처 표기 |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | AI를 쓸 때 | 비우면 AI 초안과 번역이 보이지 않음. 모델은 기본값이 없음 |
| `MOBIRO_*` | 아니요 | [연동 안내](MOBIRO_INTEGRATION.md) |

### 문자 발송

서버는 인증번호를 보낼 때 `SMS_WEBHOOK_URL`로 아래 요청을 보내고, 2xx 응답을 성공으로 봅니다. 계약한 문자 업체의 형식이 다르면 `server/auth.ts`의 `sendSms`만 고치면 됩니다.

```
POST <SMS_WEBHOOK_URL>
Authorization: Bearer <SMS_WEBHOOK_TOKEN>
{"to":"+84901234567","message":"[MOBIRO Care] Ma xac thuc 123456, hieu luc 5 phut."}
```

**설정하지 않으면 운영환경에서 신규 가입이 불가능합니다.** 화면에는 발송할 수 없다는 안내가 나옵니다.


## mobiro.co 뒤에 붙이기

mobiro.co는 Cloudflare Pages(`mobiro-app-live`)에서 열립니다. `/check`(고객·전문가·관리자)와 `/care`(정비예약)만 Worker `mobiro-check`(`deploy/cloudflare-worker.js`)가 받아 이 앱으로 넘깁니다. 모비로 앱과 DNS는 바꾸지 않습니다.

| 곳 | 값 |
|---|---|
| Worker 경로(Routes) | `mobiro.co/check*`, `mobiro.co/care*`. `mobiro.co/check`로 적으면 `/check?…`가 빠진다. `/checkin`처럼 이 앱 것이 아닌 주소는 Worker가 그대로 모비로로 보낸다 |
| Worker 변수 `APP` | 이 앱의 주소(`https://mobiro-check.vercel.app`) |
| Worker 비밀값 `PROXY_KEY` | 앱의 `PROXY_KEY`와 같은 긴 임의 값 |
| 앱의 `CHECK_ORIGIN` | `https://mobiro.co`. 변경 요청의 출처를 이 값으로 확인한다 |

- `PROXY_KEY`를 넣으면 앱 주소로 바로 들어온 사람은 mobiro.co의 같은 화면으로 갑니다. `PUBLIC_ORIGIN`에서는 Care와 관리자를 앞자리 없이도 엽니다(점검용).
- 접속자의 IP는 열쇠가 맞을 때만 Worker가 알려 준 값을 씁니다. 로그인 횟수 제한과 감사 기록에 쓰입니다.
- 모비로 앱의 쿠키는 이 앱으로 넘기지 않습니다. 다만 같은 주소라서 두 앱의 화면 코드는 서로의 브라우저 저장소를 읽을 수 있습니다.
- **되돌리기**: Worker 경로 두 개를 지우면 `mobiro.co/check`와 `mobiro.co/care`는 바로 예전처럼 모비로 앱이 받습니다. 이 앱은 `PROXY_KEY`를 비우고 `CHECK_ORIGIN`을 앱 주소로 되돌려 다시 배포합니다.
- Cloudflare 무료 요금제의 Worker는 하루 10만 요청까지입니다. 화면 하나를 처음 열 때 파일 여러 개를 부르므로 이용자가 늘면 유료로 바꿉니다.
- Zalo 앱의 Callback URL은 `https://mobiro.co/check/api/auth/zalo/callback`입니다.

이메일 가입은 메일 주소의 주인인지 확인하지 않고, 비밀번호를 잊었을 때 다시 정하는 기능도 아직 없습니다. 둘 다 메일 발송이 필요하므로 정식 운영 전에 붙입니다.

## 배포

Docker가 설치된 서버 한 대 기준입니다. 도메인을 서버로 연결하고 80·443 포트를 엽니다. HTTPS 인증서는 Caddy가 자동 발급합니다.

```bash
cp deploy/.env.example deploy/.env.production    # 값 채우기
C="docker compose --env-file deploy/.env.production -p care-prod -f deploy/compose.yml"
$C build && $C up -d
$C ps                                            # app이 healthy인지 확인
curl https://<도메인>/api/health                  # {"ok":true}

# 최초 1회: 최고 관리자 만들기(비밀번호 12자 이상, 셸 기록에 남지 않게 입력)
read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD
$C exec -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD app node server/create-admin.ts
```

DB 구조 변경은 서버 시작 시 자동 적용됩니다. 앱은 프록시 한 단계 뒤에 있다고 가정하므로 CDN 등을 앞에 추가하면 `server/app.ts`의 `trustProxy` 값도 맞춰야 합니다. 여러 대로 늘리려면 업로드 폴더를 공유 저장소로 옮겨야 합니다.

### MOBIRO CHECK 열기

`DOMAIN`과 `CHECK_DOMAIN` 두 주소의 DNS가 모두 같은 서버를 가리켜야 합니다. 배포해도 CHECK 예약은 꺼진 상태로 시작합니다. 관리자 **MOBIRO CHECK**에서 아래 순서로 준비하세요.

1. **설정**: 입금받을 계좌(은행 BIN, 계좌번호, 예금주), 모비로 이용료율(기본 40%), 취소 수수료. 저장 후 고객 화면의 QR을 은행 앱으로 찍어 계좌와 금액을 확인
2. **가격과 차종**: 차급별 검수비. 비어 있는 차급은 신청받지 않음
3. **전문가**: 서류를 확인하고 승인. 전문가가 지역과 시간을 등록해야 고객에게 보임
4. **체크리스트**: 처음 들어 있는 1판은 초안입니다. 현직 정비사의 검토를 받아 새 판에 반영하고 검토자 이름을 적은 뒤 적용. 이름이 없으면 리포트에 "정비사의 검토를 받기 전"이라고 표시됨
5. **설정의 CHECK 예약 받기**를 켬. 이때부터 Care의 "중고차 구매 전 점검"은 새로 받지 않고 CHECK로 연결됨. 진행 중인 Care 예약은 그대로 마침
6. **정산**: 정산일과 담당 관리자를 정하고, 첫 지급 전에 QR을 은행 앱으로 찍어 계좌와 금액을 확인. 개인 전문가에게 지급할 때의 원천징수와 증빙은 세무사에게 먼저 확인

검수 사진은 예약당 최대 100장입니다. 장당 0.2~0.4MB로 어림하면 한 건에 2~40MB입니다. **설정** 아래의 사진 용량에서 남은 공간을 확인하세요. 사진은 자동으로 지우지 않습니다.

전문가 앱의 화면은 서비스 워커(`check-sw.js`, Care는 `sw.js`)가 휴대전화에 저장해 두므로 통신 없이도 열립니다. HTTPS 주소에서만 동작합니다. CHECK에서는 **현장 준비**를 누른 전문가의 휴대전화에만 설치되고, 다른 사람의 브라우저에 남은 것은 앱이 지웁니다.

출시 전에 약관, 개인정보 처리방침, 선입금 보관 방식의 법률 검토가 필요합니다. 이미 들어온 예약이 있는 상태에서 예약 받기를 꺼도 기존 예약은 계속 진행됩니다.

### 상담 신청과 AI 켜기

둘 다 꺼진 상태로 배포됩니다. 최고 관리자가 **설정**에서 켭니다.

- **상담 신청**: 동의 문구(`shared/i18n`의 상담 동의, 판 번호는 `shared/check.ts`의 `CONSULT_TERMS`)를 법률 검토로 확정하고 제휴사와 계약한 뒤 켜세요. 문구를 바꾸면 판 번호도 바꿉니다.
- **AI**: `OPENAI_API_KEY`와 `OPENAI_MODEL`을 넣고 서버를 다시 시작한 뒤 켭니다. 켜기 전에 아래를 확인하세요.
  1. OpenAI 공식 문서에서 고른 모델이 Responses API의 구조화된 출력(JSON Schema)을 지원하는지, 가격, 데이터 보관 기간. 개발 환경에서는 공식 문서와 API에 접속할 수 없어 실제 호출을 확인하지 못했습니다
  2. 검수 메모를 해외로 보내는 것에 대한 법률 검토와 개인정보 처리방침 반영
  3. OpenAI 관리 화면의 월 지출 한도. 앱의 월 한도는 횟수만 셉니다
  4. 시험용 예약으로 초안과 번역을 한 번씩 만들어 확인
- AI로 보내는 내용은 차종, 항목별 결과, 메모입니다. 사진은 보내지 않습니다. 메모 속 전화번호, 이메일, 번호판, 차대번호와 예약에 등록된 고객·판매자·전문가의 이름과 주소는 `[***]`로 바꿉니다. 예약에 없는 사람의 이름은 가리지 못하고, 번호도 특이하게 적으면 빠질 수 있습니다. 탈퇴한 고객의 예약은 보내지 않습니다.
- AI가 멈춰도 검수와 발행은 그대로 됩니다.

### 새 버전 배포

1. 백업을 실행합니다.
2. `deploy/.env.production`의 `VERSION`을 올립니다. 이전 번호의 이미지는 지우지 않습니다.
3. `$C build && $C up -d` 후 상태를 확인합니다. 재시작하는 동안 수 초 정도 접속이 끊길 수 있습니다.

### 롤백

1. `VERSION`을 이전 번호로 되돌리고 `$C up -d --no-build app`을 실행합니다.
2. DB 구조 변경은 자동으로 되돌아가지 않습니다. 그래서 새 마이그레이션은 이전 버전도 함께 동작하도록 **추가만** 하고, 열·테이블 삭제는 다음 배포로 미룹니다.
3. 데이터가 손상된 경우에만 백업을 새 DB에 복구한 뒤 `DATABASE_URL`을 바꿉니다. 백업 이후의 거래는 사라지므로 먼저 기존 DB를 보관하세요.

## 백업과 복구

```bash
DATABASE_URL=... UPLOAD_DIR=... scripts/backup.sh /백업/폴더
DATABASE_URL=<빈 새 DB> UPLOAD_DIR=<빈 새 폴더> scripts/restore.sh /백업/폴더/<시각>
```

- PostgreSQL 16 클라이언트(`pg_dump`, `pg_restore`, `psql`)가 필요합니다. compose 구성에서는 DB 포트를 외부에 열지 않으므로, 같은 Docker 네트워크와 업로드 볼륨에 연결된 `postgres:16` 컨테이너에서 실행하세요.
- 복구는 비어 있는 대상에만 실행되며 기존 데이터를 덮어쓰지 않습니다.
- 권장: 매일 자동 실행, 다른 지역에 암호화 보관, 분기마다 복구 연습. **자동 실행과 외부 보관은 서버가 정해진 뒤 설정해야 합니다.**
- 백업에는 개인정보가 들어 있습니다. 탈퇴한 회원의 정보도 보관 기간 동안 남으므로 보관 기간을 정책으로 정하세요.

## 차급별 검수비와 차종

가격과 차종 242개는 `db/migrations/008_check_models.sql`로 들어갑니다. 그 뒤로는 관리자 화면의 가격 메뉴에서 바꿉니다. 스포츠·특수(E)는 가격을 비워 두어 예약이 막히고 문의로 안내합니다. 이미 받은 예약은 신청 때의 금액과 차급을 그대로 씁니다.

## 제조사 로고

`web/src/check/logos/`의 그림은 @cardog-icons/core 1.2.0(MIT)과 simple-icons(CC0, 벤츠·스즈키·푸조·MG)에서 만들었습니다. 그림 파일의 라이선스일 뿐 상표권은 각 제조사에 있습니다. 전문가가 주로 보는 차와 차급별 차종을 알리는 데만 쓰고, 제휴나 공식 인증으로 보이게 쓰지 마세요. 로고를 더하려면 소문자 이름(`peugeot.webp`)으로 파일을 넣으면 됩니다.

## 점검

- `/api/health`는 DB 연결까지 확인합니다. 외부 감시 서비스를 연결하세요.
- 서버는 1분마다 자동 거래 완료, 견적 마감, 방문·정비 알림과 CHECK의 응답·입금 기한, 검수 시작·리포트 기한 알림을 처리합니다. 로그의 `job failed`, `check job failed`를 감시하세요.
- `APP_SECRET`을 바꾸면 발송 중인 인증번호와 이미 만든 리포트 공유 링크가 무효가 됩니다.

## 시험용 사이트 (Vercel)

실제 운영 서버가 아니라 화면을 눌러 보며 검토하는 곳입니다. 데모 데이터만 넣고, 실제 고객 정보와 돈은 쓰지 마세요.

- `ACCESS_CODE`를 넣으면 접속 암호를 물어보고, 문자 업체 없이도 인증번호를 화면에 보여 줍니다. **실제 운영에서는 비워 두세요.**
- 데모 계정은 배포할 때 `1@mobiro.care`(고객), `2@`(전문가), `3@`(관리자), `4@`(정비업체) 순서로 바뀌고, 비밀번호는 `DEMO_PASSWORD`에 맞춰집니다.
- `FILE_STORE=db`면 올린 파일을 DB에 보관합니다. 디스크가 남지 않는 서버에서만 씁니다.
- 빌드 명령은 `bash deploy/vercel-build.sh`입니다. DB를 준비하고 데모 데이터를 한 번만 넣습니다. 다시 배포해도 시험하며 넣은 데이터는 남습니다.
- 정기 작업(기한이 지난 예약 처리 등)은 누군가 사이트를 쓸 때 1분에 한 번까지 돕니다.
- 한 번에 올릴 수 있는 파일은 4.5MB까지입니다. 사진은 보내기 전에 자동으로 줄입니다.
