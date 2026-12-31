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
| `CHECK_ORIGIN` | CHECK 운영에 필요 | CHECK이 열리는 주소(예: `https://check.mobiro.co`). Care 주소와 달라야 한다. 비우면 CHECK가 꺼짐. Docker 구성에서는 `CHECK_DOMAIN`으로 자동 설정 |
| `DATABASE_URL` | 예 | PostgreSQL 접속 주소 |
| `APP_SECRET` | 예 | 32자 이상. 짧으면 운영 모드에서 시작하지 않음 |
| `UPLOAD_DIR` | 예 | 업로드 폴더. 반드시 영구 디스크 |
| `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN` | 고객 가입에 필요 | 아래 참고 |
| `ZALO_APP_ID`, `ZALO_APP_SECRET` | 고객과 전문가의 잘로 로그인에 필요 | developers.zalo.me에서 앱을 만들고 Callback URL에 `<CHECK_ORIGIN>/api/auth/zalo/callback`을 등록. 비우면 단추를 눌렀을 때 준비 중으로 안내. 실제 Zalo 서버와는 아직 시험하지 않았으므로 켠 뒤 로그인과 연결을 한 번씩 확인 |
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


## 주소

| 주소 | 화면 |
|---|---|
| `check.mobiro.co` | CHECK 고객. 전문가는 `/expert`, 관리자는 `/admin` |
| `care.mobiro.co` | 정비예약(Care) 고객. 정비업체는 `/partner`, 관리자는 `/admin` |

- 두 주소는 같은 서버로 들어오고, 서버는 주소를 보고 CHECK과 Care를 가릅니다(`isCheck`).
- DNS는 Cloudflare의 `mobiro.co`에 CNAME `check`, `care`를 Vercel로 향하게 두고 프록시를 끕니다(DNS only). 모비로 앱이 쓰는 기록과 `mobiro.co` 자체는 건드리지 않습니다.
- `mobiro.co/…` 뒤에 붙이지 않는 이유: 모비로 앱이 `mobiro.co`의 모든 링크를 자기 것으로 등록해 두어, 메신저에서 누르면 모비로 앱이 열립니다.
- 로그인은 주소마다 따로입니다. 회원 계정은 함께 씁니다.
- `/check/…`, `/pro/…` 아래에 있던 옛 화면 주소는 CHECK 주소에서 지금 주소로 넘깁니다.
- Zalo 앱의 Callback URL은 `https://check.mobiro.co/api/auth/zalo/callback`입니다.
- `web/public/zalo_verifier….html`은 Zalo가 `check.mobiro.co`의 주인인지 확인하는 파일입니다. 지우면 인증이 풀릴 수 있으니 그대로 둡니다. 입장 암호가 켜져 있어도 열립니다.

### 잘로 중계 서버

잘로는 베트남 밖의 서버가 회원 정보를 물으면 거절합니다(`-501`, 2026-12-30 실제 로그인에서 확인). Vercel에는 베트남 지역이 없으므로 회원 정보를 묻는 요청 하나만 베트남의 작은 서버를 거칩니다. 모비로의 서버는 쓰지 않습니다.

1. Ubuntu 24.04 서버를 준비하고, 중계용 주소(예: `zalo.mobiro.co`)를 그 서버의 IP로 향하게 합니다(A 기록, DNS only).
2. 서버에서 root로 `deploy/zalo-relay.sh <중계 주소> <열쇠>`를 실행합니다. 열쇠는 영문과 숫자 32자 이상의 임의 값입니다. 보안 인증서는 저절로 받고 갱신합니다.
3. 앱에 `ZALO_GRAPH_URL=https://<중계 주소>/<열쇠>`를 넣고 다시 배포합니다.

이 서버에는 잘로 비밀키와 고객 자료를 두지 않습니다. 멈추면 잘로 로그인만 안 되고 이메일 로그인은 됩니다. 되돌리려면 `ZALO_GRAPH_URL`을 지웁니다.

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

1. **설정**: 입금받을 계좌(은행 BIN, 계좌번호, 예금주), 모비로 이용료율(기본 40%), 취소 수수료, 출장비 한도(기본 200,000₫). 저장 후 고객 화면의 QR을 은행 앱으로 찍어 계좌와 금액을 확인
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
- 서버는 1분마다 자동 거래 완료, 견적 마감, 방문·정비 알림과 CHECK의 응답·입금 기한, 검수 시작·리포트 기한 알림, 완료 하루 뒤의 후기 부탁(예약마다 한 번)을 처리합니다. 로그의 `job failed`, `check job failed`를 감시하세요.
- `APP_SECRET`을 바꾸면 발송 중인 인증번호와 이미 만든 리포트 공유 링크가 무효가 됩니다.

## Vercel에 올린 사이트

`check.mobiro.co`와 `care.mobiro.co`가 여기서 열립니다. 실제 고객이 가입하므로 데모 자료를 넣지 않습니다.

- `ACCESS_CODE`를 넣으면 MOBIRO Care 주소에서만 접속 암호를 물어봅니다. MOBIRO CHECK은 바로 열립니다. 비우면 두 주소 모두 바로 열립니다.
- `NOINDEX=true`면 검색에 나오지 않습니다. 정식으로 열 때 지웁니다.
- 인증번호를 화면에 보이는 `OTP_DEV_ECHO`는 실제 사이트에서 켜지지 않습니다.
- 데모 계정은 배포할 때 `1@mobiro.care`(고객), `2@`(전문가), `3@`(관리자), `4@`(정비업체) 순서로 바뀌고, 비밀번호는 `DEMO_PASSWORD`에 맞춰집니다.
- `FILE_STORE=db`면 올린 파일을 DB에 보관합니다. 디스크가 남지 않는 서버에서만 씁니다.
- 빌드 명령은 `bash deploy/vercel-build.sh`입니다. DB를 준비하고 데모 데이터를 한 번만 넣습니다. 다시 배포해도 시험하며 넣은 데이터는 남습니다.
- 정기 작업(기한이 지난 예약 처리 등)은 누군가 사이트를 쓸 때 1분에 한 번까지 돕니다.
- 한 번에 올릴 수 있는 파일은 4.5MB까지입니다. 사진은 보내기 전에 자동으로 줄입니다.

## 비밀번호 찾기 메일

Resend로 보냅니다. `RESEND_API_KEY`와 `MAIL_FROM`(Resend에서 확인한 도메인의 주소)이 모두 있어야 켜지고, 없으면 버튼이 나오지 않습니다. 기존 모비로와 섞이지 않도록 `mail.mobiro.co`를 따로 씁니다. 보내지 못하면 서버 기록에 `reset mail failed`가 남습니다. 배포할 때마다 Resend 시험 주소로 한 통 보내고, 배포 기록에 `메일 확인됨`이나 `메일 실패`를 남깁니다.

## 데모 자료

`DEMO_PASSWORD`가 있으면 배포할 때 데모를 넣습니다. 실제 자료가 있는 곳에서는 이 변수를 넣지 않습니다. 지울 때는 `node server/purge-demo.ts`로 먼저 세고, `--yes`를 붙여 지웁니다.

## 링크를 공유할 때 보이는 그림

그림은 `web/public/og-check.jpg`(1200×630), 제목과 설명은 `web/check.html`(고객)과 `web/check-pro.html`(전문가)에 있습니다. 카카오톡, 잘로, 페이스북은 그림을 오래 기억하므로 바꿀 때는 파일 이름도 바꿉니다.
