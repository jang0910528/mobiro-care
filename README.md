# MOBIRO Care

자동차 정비 예약·비교견적 플랫폼. 고객 앱(`/`), 정비소 앱(`/partner`), 관리자(`/admin`)가 하나의 서버에서 제공됩니다. 중고차 구매 동행·검수 서비스 **MOBIRO CHECK**도 같은 서버가 별도 주소로 제공합니다. 기존 MOBIRO와 소스·DB·배포가 분리되어 있고, 연동은 API로만 합니다.

## 바로 실행

Node 22.18 이상, PostgreSQL 16이 필요합니다.

```bash
npm ci
createdb mobiro_care                 # 접속 정보는 .env의 DATABASE_URL
cp .env.example .env
npm run build
DEMO_PASSWORD=원하는비밀번호 npm run db:seed-demo
npm start                            # http://localhost:4000
                                     # CHECK: http://check.localhost:4000/check (전문가는 /check/expert)
```

데모 계정: `khach@demo.care`(고객), `gara1@demo.care`(정비소), `chuyengia1@demo.care`(CHECK 전문가), `admin@demo.care`(관리자). 데모 데이터는 통계에서 제외되고, 운영 모드에서는 넣을 수 없습니다.

## 폴더

| 경로 | 내용 |
|---|---|
| `server/` | API 서버. 예약·금액·권한 판정은 모두 여기서 합니다 |
| `web/` | 고객·정비소·관리자 화면 |
| `server/check/`, `web/src/check/`, `shared/check.ts`, `shared/inspection.ts` | MOBIRO CHECK의 서버, 화면, 금액·상태 규칙, 검수 항목과 등급 규칙 |
| `shared/` | 예약 상태 규칙, 한국어·베트남어 문구 |
| `db/migrations/` | DB 구조. 서버 시작 시 새 파일만 순서대로 적용 |
| `scripts/`, `deploy/` | 백업·복구, 배포 설정 |
| `test/` | API·번역·브라우저 시험 |

## 문서

- [제안서: 범위, 기술, 외부 비용, 유지보수](docs/PROPOSAL.md)
- [환경 구성·배포·롤백·백업](docs/OPERATIONS.md)
- [API](docs/API.md) / [DB 구조](docs/DATABASE.md)
- [시험 항목과 결과](docs/TESTS.md)
- [관리자 매뉴얼](docs/MANUAL_ADMIN.md) / [정비소 매뉴얼 한국어](docs/MANUAL_PARTNER.ko.md) / [Tiếng Việt](docs/MANUAL_PARTNER.vi.md)
- [CHECK 전문가 매뉴얼 한국어](docs/MANUAL_EXPERT.ko.md) / [Tiếng Việt](docs/MANUAL_EXPERT.vi.md)
- [CHECK 체크리스트 초안(정비사 검토용)](docs/CHECKLIST.md)
- CHECK 설계: [1단계 예약·선입금](docs/superpowers/specs/2026-12-28-mobiro-check-design.md), [2단계 검수·리포트](docs/superpowers/specs/2026-12-28-mobiro-check-stage2-design.md), [3단계 전문가 정산](docs/superpowers/specs/2026-12-28-mobiro-check-stage3-design.md), [4단계 PDF·공유·통계·상담·AI](docs/superpowers/specs/2026-12-28-mobiro-check-stage4-design.md)
- [기존 MOBIRO 연동 안내](docs/MOBIRO_INTEGRATION.md)

## 서버 없이 보는 미리보기

`preview/`는 녹화한 서버 응답으로 고객, 정비소, 관리자 화면을 보여 주는 정적 페이지입니다. 앱 소스는 그대로 쓰고, 예시 거래 한 건만 진행됩니다. 저장, 가입, 지도 배경은 되지 않습니다.

- 빌드: `npm run build:preview` (결과는 `dist-preview/`)
- 화면이나 API가 바뀌면 데모 데이터를 넣은 `care_preview` DB에서 `node preview/record.ts`로 다시 녹화
- 점검: `dist-preview`를 정적 서버로 띄우고 `BASE_URL=주소 node preview/walk.ts`
