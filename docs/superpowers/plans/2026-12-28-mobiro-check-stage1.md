# MOBIRO CHECK 1단계(예약과 전문가) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 고객이 심사를 통과한 전문가를 골라 예약하고, 모비로에 선입금하고, 취소·환불까지 처리되는 CHECK 서비스를 만든다.

**Architecture:** Care의 Fastify 서버·PostgreSQL·회원을 함께 쓴다. CHECK는 `check_` 테이블, `shared/check.ts`의 규칙, `server/check/`의 API를 따로 가진다. 주소(host)에 따라 CHECK 고객 화면과 `/pro`를 제공하고, 관리자는 기존 `/admin`에 메뉴를 더한다.

**Tech Stack:** Node ≥22.18(TypeScript 직접 실행), Fastify 5, PostgreSQL 16, zod 4, React 19, react-router 8, Vite 8, node:test, Playwright(설치됨). 새 의존성 없음(`qrcode`는 이미 있음).

**Spec:** `docs/superpowers/specs/2026-12-28-mobiro-check-design.md`

**범위 밖:** 체크리스트·현장 검수·등급·리포트·후기(2단계), AI·PDF·공유·전문가 지급·통계·상담 신청(3단계). 2단계 전까지 `check_open`은 운영에서 켜지 않는다.

## Global Constraints

- 수락 기한: 신청 후 2시간. 입금 기한: 수락 후 2시간과 검수 1시간 전 중 빠른 쪽.
- 당일 예약 접수는 현지 시각 08:00 이상 17:00 미만. 시간대는 `Asia/Ho_Chi_Minh`.
- 전액 환불: 전날 18:00 전 또는 입금 확인 후 1시간 안(검수 시작 전). 그 뒤 예약 시각 전: 총액 − 취소 수수료. 예약 시각 이후: 0. 전문가 취소·노쇼: 전액.
- 총액 = 차급 검수비 + 부가 서비스 + 출장비. 수수료율 초기값 25%, 출장비 제외. 금액과 수수료율은 신청 때 예약에 고정.
- 차급 코드: `small`, `mid`, `large`, `premium`, `sport`. 가격이 없는 차급은 예약 불가.
- 장부는 추가만 가능. 정정은 반대 기록. 환불은 `needElevated`.
- 연락처와 정확한 주소는 확정 뒤에만 상대에게 공개.
- 금액은 VND 정수. 모든 화면 문구는 `ko.json`·`vi.json`에 함께 추가. 오류는 `fail(status, code)`와 `err.<code>`, 알림은 `nt.<type>`.
- 카바조의 문구·이미지·정비사 정보 사용 금지. 가짜 실적·후기 표시 금지.
- 기존 Care 시험이 계속 통과해야 한다. 설계자가 정한 값: 검수 1건 120분, 예약 사이 이동 여유 60분, 시작은 매시 정각, 최소 3시간 뒤부터 예약.

## Review Focus

1. 고객이 "입금했어요"를 누른 순간 시간 초과 작업이 도는 경우: 예약이 취소되지 않아야 한다. (Task 6)
2. 취소된 예약에 뒤늦게 돈이 들어온 경우: 입금을 기록하고 전액을 환불 대상으로 올리며 예약은 되살리지 않는다. (Task 6)
3. 금액을 적게 또는 많이 보낸 경우: 부족하면 확정하지 않고, 넘치면 확정하고 초과분만 환불 대상으로 올린다. (Task 6)
4. 승인된 전문가가 예약을 받은 뒤 정지된 경우: 새 예약과 검색에서는 빠지고, 진행 중 예약은 계속 열린다. (Task 5)
5. 진행 중 예약이 있는 회원이 탈퇴하는 경우: 거부하고 이유를 보여 준다. (Task 5)

## File Structure

| 파일 | 책임 |
|---|---|
| `db/migrations/003_check.sql` | CHECK 테이블, 지역 서비스 구분, 하노이, 차급·모델, 설정 |
| `shared/check.ts` | 상태 규칙, 금액, 환불, 기한, VietQR 문자열(순수 함수) |
| `server/check/bookings.ts` | 잠금, 상태 이동, 시간 계산, 장부 |
| `server/check/public.ts` | 가격, 전문가 검색·소개·시간 |
| `server/check/customer.ts` | 예약 신청·조회·입금 신고·취소 |
| `server/check/expert.ts` | 가입, 프로필, 예약함 |
| `server/check/admin.ts` | 심사, 입금, 환불, 가격, 목록 |
| `server/check/jobs.ts` | 기한 만료와 알림 |
| `web/check.html`, `web/src/check/{main,Home,Experts,Book,Bookings}.tsx` | 고객 화면 |
| `web/check-pro.html`, `web/src/check/pro.tsx` | 전문가 화면 |
| `web/src/admin/check.tsx` | 관리자 CHECK 메뉴 |
| `web/src/check/check.css` | CHECK 색과 화면 |
| `test/check-rules.test.ts`, `test/check-flow.test.ts`, `test/ui/check.ts` | 규칙, API, 브라우저 시험 |

시험 준비: `npm ci`, PostgreSQL 실행, `mobiro_care_test` DB. API 시험 파일마다 스키마를 새로 만들므로 `--test-concurrency=1`을 유지한다.

---

### Task 1: 데이터 구조와 순수 규칙

**Files:** Create `db/migrations/003_check.sql`, `shared/check.ts`, `test/check-rules.test.ts`

**Interfaces — Produces:**
```ts
export type CheckStatus = 'requested'|'accepted'|'confirmed'|'inspecting'|'reporting'|'completed'|'cancelled'|'no_show'|'disputed'
export type CheckActor = 'customer'|'expert'|'admin'|'system'
export const canMoveCheck: (from: CheckStatus, to: CheckStatus, actor: CheckActor) => boolean
export const CHECK_ACTIVE: CheckStatus[]     // completed, cancelled, no_show 제외
export const CHECK_OCCUPYING: CheckStatus[]  // requested, accepted, confirmed, inspecting
export function total(p: { inspection: number; contract: number; travel: number }): number
export function expertShare(p: { inspection: number; contract: number; travel: number; rate: number }): number
export function acceptBy(created: Date): Date
export function payBy(accepted: Date, slotStart: Date): Date
export function refundAmount(p: { paid: number; paidAt: Date; slotStart: Date; dayBefore18: Date; now: Date; by: CheckActor; fee: number }): number
export function vietQr(p: { bin: string; account: string; amount: number; memo: string }): string
```

상태 이동(1단계에서 쓰는 것과 이후 단계의 자리):

| from | to: actor |
|---|---|
| requested | accepted: expert / cancelled: customer, expert, admin, system |
| accepted | confirmed: admin / cancelled: customer, expert, admin, system |
| confirmed | inspecting: expert / cancelled: customer, expert, admin / no_show: admin |
| inspecting | reporting: expert / disputed: customer / cancelled: admin |
| reporting | completed: expert / disputed: customer |
| completed | disputed: customer |
| disputed | completed, cancelled: admin |

테이블(모두 `created_at timestamptz DEFAULT now()`):

- `regions`에 `services text[] NOT NULL DEFAULT '{care,check}'`. 하노이 12개 군(호안끼엠, 바딘, 동다, 하이바쯩, 꺼우저이, 타인쑤언, 호앙마이, 롱비엔, 떠이호, 남뜨리엠, 박뜨리엠, 하동)은 `city='HN'`, `services='{check}'`, `sort` 101부터.
- `check_classes(code PK, name_ko, name_vi, price bigint NULL, sort)`: 다섯 차급, 가격은 NULL.
- `check_models(id serial, make, model, class FK, ev bool, active, UNIQUE(make,model))`: 베트남에서 흔한 모델 40개 이상. 초안이며 관리자가 고친다.
- `check_experts(id uuid, user_id UNIQUE FK, status, review_note, intro, notice, career_years int, career, certificates, brands text[], equipment text[], excluded_classes text[], ev bool, not_dealer bool, hours jsonb, closed_dates date[], bank_info, is_test, approved_at)`. `status`는 shops와 같은 6개 값. `CHECK (career_years >= 5 AND not_dealer)`.
- `check_expert_regions(expert_id, region_id, travel_fee bigint >= 0, PK 둘)`.
- `check_bookings(id, code UNIQUE, user_id, expert_id, vehicle jsonb, listing_url, region_id, address, lat, lng, seller_name, seller_phone, mode IN ('accompany','proxy'), contract bool, notes, slot_start, slot_end, status, price_inspection, price_contract, travel_fee, total, commission_rate, accept_by, pay_by, transfer_reported_at, accepted_at, confirmed_at, cancelled_by, cancel_reason, refund_due bigint DEFAULT 0 CHECK >= 0, refund_account, idempotency_key, is_test, UNIQUE(user_id,idempotency_key))`.
- `check_booking_events`: `booking_events`와 같은 구조.
- `check_ledger(id bigserial, booking_id, kind IN ('payment','refund','payout'), amount bigint <> 0, bank_ref, reverses_id UNIQUE FK self, note, created_by, at)`. UPDATE·DELETE를 막는 트리거. `kind='payment' AND reverses_id IS NULL`에서 `bank_ref` 고유.
- `files.kind` 제약에 `expert_doc`, `expert_photo` 추가.
- 설정: `check_open=false`, `check_commission_rate=25`, `check_cancel_fee=0`, `check_contract_price=null`, `check_bank=null`(`{bin,bank,account,name}`).

- [ ] **Step 1: 실패하는 시험 작성** (`test/check-rules.test.ts`)

```ts
const slot = new Date('2027-01-10T03:00:00Z')        // 현지 10:00
const dayBefore18 = new Date('2027-01-09T11:00:00Z') // 현지 전날 18:00
const base = { paid: 1_000_000, paidAt: new Date('2027-01-08T00:00:00Z'), slotStart: slot, dayBefore18, by: 'customer' as const, fee: 200_000 }
const at = (s: string, over = {}) => refundAmount({ ...base, now: new Date(s), ...over })
it('환불 경계', () => {
  assert.equal(at('2027-01-09T10:59:59Z'), 1_000_000)
  assert.equal(at('2027-01-09T11:00:00Z'), 800_000)
  assert.equal(at('2027-01-10T02:59:59Z'), 800_000)
  assert.equal(at('2027-01-10T03:00:00Z'), 0)
  assert.equal(at('2027-01-10T02:00:00Z', { paidAt: new Date('2027-01-10T01:00:00Z') }), 1_000_000)
  assert.equal(at('2027-01-10T04:00:00Z', { by: 'expert' }), 1_000_000)
  assert.equal(at('2027-01-10T01:00:00Z', { fee: 2_000_000 }), 0)
})
it('기한과 금액', () => {
  assert.equal(payBy(new Date('2027-01-10T00:30:00Z'), slot).toISOString(), '2027-01-10T02:00:00.000Z')
  assert.equal(payBy(new Date('2027-01-09T00:00:00Z'), slot).toISOString(), '2027-01-09T02:00:00.000Z')
  assert.equal(total({ inspection: 900_000, contract: 200_000, travel: 100_000 }), 1_200_000)
  assert.equal(expertShare({ inspection: 900_000, contract: 200_000, travel: 100_000, rate: 25 }), 925_000)
})
it('상태 이동', () => {
  assert.ok(canMoveCheck('accepted', 'confirmed', 'admin'))
  assert.ok(!canMoveCheck('accepted', 'confirmed', 'expert'))
  assert.ok(!canMoveCheck('cancelled', 'confirmed', 'admin'))
})
it('VietQR', () => {
  const s = vietQr({ bin: '970436', account: '0123456789', amount: 1_200_000, memo: 'K-ABCD2345' })
  assert.ok(s.startsWith('00020101021238'))
  assert.ok(s.includes('0010A000000727') && s.includes('0006970436') && s.includes('01100123456789') && s.includes('0208QRIBFTTA'))
  assert.ok(s.includes('5303704') && s.includes('54071200000') && s.includes('5802VN') && s.includes('0810K-ABCD2345'))
  assert.equal(s.slice(-4), crc16(s.slice(0, -4)))
  assert.equal(crc16('123456789'), '29B1') // CRC-16/CCITT-FALSE 표준 확인값
})
```
- [ ] **Step 2:** `node --test test/check-rules.test.ts` → `shared/check.ts` 없음으로 FAIL
- [ ] **Step 3:** `shared/check.ts` 구현(`crc16(s: string): string`도 내보냄). `refundAmount` 판정 순서: 전문가·관리자·시스템 취소 → 입금 후 1시간 이내 → 전날 18시 전 → 예약 시각 이후 → 수수료 차감.
- [ ] **Step 4:** 같은 명령 → 4개 PASS
- [ ] **Step 5:** 마이그레이션 작성 후 `test/check-flow.test.ts`에 첫 시험: 장부 `UPDATE`와 `DELETE`가 거부되고, 하노이 12개 지역이 있고, 차급 가격이 모두 NULL. `node --test test/check-flow.test.ts` → PASS
- [ ] **Step 6:** `npm test`, `npm run typecheck` 통과 후 커밋 `CHECK 데이터 구조와 예약·환불 규칙`

---

### Task 2: 두 주소와 서비스별 기본 정보

**Files:** Modify `server/core.ts`, `server/app.ts`, `server/public.ts`, `server/partner.ts`, `server/customer.ts`, `server/admin.ts`(regions·settings 스키마), `vite.config.ts`, `web/src/lib.tsx`, `.env.example`, `deploy/{Caddyfile,compose.yml,.env.example}`; Create `web/check.html`, `web/check-pro.html`, `web/src/check/main.tsx`, `web/src/check/pro.tsx`(제목만 있는 화면)

**Interfaces — Produces:** `cfg.checkOrigin: string`(환경변수 `CHECK_ORIGIN`, 개발 기본값 `http://check.localhost:4000`, 운영 기본값 빈 값=CHECK 꺼짐), `GET /api/bootstrap?service=care|check`(기본 care)이 해당 서비스의 `regions`와 `check: { url, open }`을 반환, `<AppProvider service="check">`.

- [ ] **Step 1: 실패하는 시험**
  - `GET /bootstrap`에는 `city='HN'` 지역이 없고 `?service=check`에는 12개가 있다.
  - `origin: cfg.checkOrigin`인 POST는 통과하고 `https://evil.example`은 403 `bad_origin`.
  - 하노이 지역으로 Care 입점·견적을 신청하면 400 `invalid_input`.
  - `dist`가 있을 때 `host: check.localhost:4000`의 `/`는 `check.html`, `/pro/x`는 `check-pro.html`, `/admin`은 404. Care 주소의 `/`는 `index.html`.
- [ ] **Step 2:** 시험 실행 → FAIL
- [ ] **Step 3:** 구현. host 판정은 `req.host`를 `new URL(cfg.checkOrigin).host`와 비교한다. 쿠키는 domain을 지정하지 않아 주소마다 따로 둔다. Caddy는 `{$DOMAIN}, {$CHECK_DOMAIN}`을 같은 앱으로 보낸다. 관리자 지역 편집에 `services`를 추가한다.
- [ ] **Step 4:** `npm run build && npm test && npm run typecheck` → PASS
- [ ] **Step 5:** 커밋 `CHECK 주소와 하노이 지역 분리`

---

### Task 3: 전문가 가입과 심사

**Files:** Create `server/check/expert.ts`, `server/check/admin.ts`; Modify `server/app.ts`, `server/files.ts`, `server/auth.ts`(`/me`에 `expert: {id,status}|null`), `test/helpers.ts`

**Interfaces — Produces:**
- `expertOf(req): Promise<{ u: User; expert: Row }>`: 없으면 404 `no_expert`
- `POST /api/check/pro/apply`(프로필 + `docs: uuid[]` 1개 이상 + `photo?: uuid`), `GET|PUT /api/check/pro/profile`
- `PUT /api/check/pro/schedule` `{ hours, closed_dates, regions: [{region_id, travel_fee}] }`
- `GET /api/admin/check/experts?q&status`, `GET|POST /api/admin/check/experts/:id` `{ status, note }`
- 시험 도구 `expert(adm: Client, over?: any): Promise<Client & { id: string; expertId: string }>`: 승인, 매일 08~18시, 지역 5 출장비 100,000

- [ ] **Step 1: 실패하는 시험**
  - 경력 4년 또는 `not_dealer: false` → 400 `invalid_input`; 증빙 0개 → 400 `docs_required`.
  - 신청 직후 `applied`. 보완 요청·거절·정지는 사유가 없으면 400 `reason_required`. 보완 요청 뒤 다시 신청하면 `applied`.
  - 다른 고객이 `expert_doc`을 요청하면 404. 관리자가 열람하면 `audit_logs`에 `pii.read_document` 1건.
  - 승인된 전문가가 경력·자격 내용을 바꾸면 `reviewing`이 되고, 소개·안내·장비·일정 변경은 승인을 유지한다.
  - CHECK 지역이 아닌 지역은 400. 고객이 `/api/admin/check/experts`를 부르면 403.
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현. 파일 제한과 `attach`는 기존 것을 쓴다. 심사 결과는 `notify(db, userId, 'check_expert_<status>', { note }, '/pro')`로 알린다. 권한은 `users.role`이 아니라 승인된 프로필로 판단한다.
- [ ] **Step 4:** 실행 → PASS
- [ ] **Step 5:** 커밋 `CHECK 전문가 가입과 심사`

---

### Task 4: 가격, 전문가 찾기, 가능한 시간

**Files:** Create `server/check/public.ts`, `server/check/bookings.ts`; Modify `server/check/admin.ts`

**Interfaces — Produces:**
- `quote(db, p: { modelId: number; regionId: number; expertId: string; contract: boolean }): Promise<{ class: string; inspection: number; contract: number; travel: number; total: number }>`
- `checkSlots(db, expert: Row, date: string, exclude?: string): Promise<{ time: string; start: Date; end: Date; free: boolean }[]>`
- `GET /api/check/catalog`: 차급(가격 포함), 모델, `contractPrice`, `open`
- `GET /api/check/experts?model&region&date&ev&sort=recommended|career|new`, `GET /api/check/experts/:id`, `GET /api/check/experts/:id/slots?date`
- `PUT /api/admin/check/classes/:code` `{ price }`, `POST|PUT /api/admin/check/models[/:id]`

- [ ] **Step 1: 실패하는 시험**
  - 가격이 없는 차급의 `quote` → 409 `price_not_set`; 가격 900,000, 계약서 동행 200,000, 출장비 100,000 → 총액 1,200,000.
  - 검색에는 승인된 전문가만 나오고, 지역 밖·`excluded_classes`·전기차 불가(전기차 모델일 때)·그날 빈 시간이 없는 전문가는 빠진다.
  - 추천순: 같은 조건이면 차량 제조사가 `brands`에 있는 전문가가 먼저.
  - 응답에 `phone`, `bank_info`, `email`이 없다.
  - 근무 07~18시, 10:00~12:00 예약이 있으면 08:00~12:00 시작은 불가, 07:00과 13:00은 가능(120분 + 앞뒤 60분). 마지막 시작은 16:00.
  - 지금부터 3시간 안의 시간은 `free: false`. 61일 뒤 날짜는 빈 목록.
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현. 전기차 여부는 `check_models.ev`로 판단한다. 가격 변경은 `needElevated`와 감사 기록을 거친다.
- [ ] **Step 4:** 실행 → PASS
- [ ] **Step 5:** 커밋 `CHECK 가격과 전문가 찾기`

---

### Task 5: 예약 신청, 수락, 거절

**Files:** Create `server/check/customer.ts`; Modify `server/check/{bookings,expert,admin}.ts`, `server/auth.ts`(탈퇴·내보내기)

**Interfaces — Produces:**
- `lockCheck(db, id): Promise<Row>`, `moveCheck(db, b: Row, to: CheckStatus, actor: CheckActor, user: User | null, set?: Row, note?: string): Promise<Row>`: 상태를 바꾸는 유일한 경로. 이벤트와 알림을 남긴다.
- `viewFor(b: Row, role: 'customer'|'expert'|'admin'): Row`: 공개 범위를 정하는 유일한 함수
- `POST /api/check/bookings` `{ key, expert_id, model_id, year, fuel, mileage?, listing_url?, region_id, address, lat, lng, seller_name?, seller_phone?, seller_agreed: true, mode, contract, date, time, notes, expected_total }`
- `GET /api/check/bookings[/:id]`, `GET /api/check/pro/bookings[/:id]`
- `POST /api/check/pro/bookings/:id/accept`, `/decline` `{ reason }`
- `GET /api/admin/check/bookings?q&status`, `/:id`

- [ ] **Step 1: 실패하는 시험**
  - `check_open=false`이거나 계좌가 없으면 409 `check_not_open`.
  - 같은 시간에 고객 5명이 동시에 신청하면 정확히 1명만 성공하고 나머지는 409 `slot_unavailable`.
  - 같은 `key`로 두 번 보내면 예약 1건. 가격이 바뀌어 `expected_total`과 다르면 409 `price_changed`.
  - `seller_agreed: false`, `javascript:` URL, `contract`가 꺼져 있는데 `contract: true` → 400.
  - 당일 접수 시간: `canBookToday(now)`를 `shared/check.ts`에 두고 07:59 false, 08:00 true, 16:59 true, 17:00 false.
  - 수락 전 전문가 화면에는 지역·차량·시간·금액만 있고 `address`, `lat`, `seller_phone`, 고객 전화가 없다. 확정 뒤에는 있다. 고객도 확정 전에는 전문가 전화를 볼 수 없다.
  - 다른 전문가가 수락하면 404. 기한이 지난 뒤 수락하면 409 `invalid_transition`. 거절하면 시간이 다시 열린다.
  - 신청 뒤 차급 가격과 수수료율을 바꿔도 예약의 금액과 비율은 그대로다.
  - 전문가를 정지하면 검색과 새 예약에서 빠지지만 기존 예약은 열리고 관리자에게 표시된다. (Review Focus 4)
  - 진행 중 예약이 있는 고객 탈퇴 → 409 `active_bookings`; 전문가 탈퇴 → 409 `partner_cannot_leave`. (Review Focus 5)
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현. 신청은 `pg_advisory_xact_lock(hashtext('check:'||expert_id))` 안에서 `checkSlots`를 다시 확인한다. 거절 응답은 같은 조건의 검색으로 이어질 `retry: { model, region, date }`를 준다. 내려받는 내 정보에 CHECK 예약을 더하고, 탈퇴하면 주소·판매자 정보·메모·환불 계좌를 지운다.
- [ ] **Step 4:** 실행 → PASS
- [ ] **Step 5:** 커밋 `CHECK 예약 신청과 수락`

---

### Task 6: 선입금, 취소, 환불, 기한 작업

**Files:** Create `server/check/jobs.ts`; Modify `server/check/{bookings,customer,expert,admin}.ts`, `server/index.ts`

**Interfaces — Produces:**
- `netPaid(db, bookingId): Promise<number>`: `payment` 합 − `refund` 합(정정 포함)
- `GET /api/check/bookings/:id`에 `payment: { bank, account, name, amount, memo, qr, pay_by }`(accepted일 때만)
- `POST /api/check/bookings/:id/transfer-reported`
- `GET /api/check/bookings/:id/cancel-preview` → `{ refund, fee }`, `POST .../cancel` `{ reason, expected_refund, refund_account? }`
- `POST /api/check/pro/bookings/:id/cancel` `{ reason }`
- `POST /api/admin/check/bookings/:id/payment` `{ amount, bank_ref, note }`, `/refund` `{ amount, bank_ref, note }`, `/reverse` `{ ledger_id, note }`, `/cancel` `{ reason, refund }`, `/no-show` `{ note }`
- `runCheckJobs(): Promise<void>`

- [ ] **Step 1: 실패하는 시험**
  - 정상: 수락 → 입금 신고 → 관리자 입금 1,200,000 → `confirmed`, 장부 1건.
  - 같은 `bank_ref`를 다시 등록하면 409 `duplicate`, 장부는 1건.
  - 부족 입금 1,000,000 → `accepted` 유지; 나머지 200,000 등록 → `confirmed`. 초과 1,500,000 → `confirmed`, `refund_due=300_000`. (Review Focus 3)
  - 입금 기한이 지났을 때 신고 없음 → 작업이 취소; 신고 있음 → 유지. 신고와 작업을 `Promise.all`로 함께 실행하면, 신고가 200이면 예약은 `accepted`이고 409이면 `cancelled`다. (Review Focus 1)
  - 취소된 예약에 입금 등록 → 상태는 `cancelled`, `refund_due`는 입금액. 예약 시각이 지난 `accepted`에 등록해도 취소되고 전액이 환불 대상이 된다. (Review Focus 2)
  - 고객 취소: 전날 18시 전 전액, 이후 수수료 차감. `expected_refund`가 달라졌으면 409 `refund_changed`. 돌려줄 돈이 있는데 `refund_account`가 없으면 400 `refund_account_required`.
  - 확정 뒤 전문가 취소와 노쇼 → `refund_due`는 순입금액 전부. 노쇼는 예약 시각 전이면 409 `too_early`.
  - 환불: 재확인 없으면 403 `elevation_required`; `refund_due` 초과 → 409 `refund_exceeds`; 두 요청을 동시에 보내도 합계가 `refund_due`를 넘지 않는다.
  - 정정: 입금을 잘못 등록해 `/reverse`하면 반대 금액 1건이 추가된다. 확정된 예약이 전액 미납이 되면 409 `cancel_first`. 같은 기록을 두 번 정정하면 409 `duplicate`.
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현. 돈과 상태를 바꾸는 모든 경로는 `lockCheck`를 먼저 잡는다. 작업은 후보를 고른 뒤 행을 잠그고 기한·신고 여부를 다시 확인한다. 관리자 취소의 `refund`는 순입금액 이하이고 사유가 필수다. 작업은 수락·입금 기한 30분 전 알림, 검수 하루 전 알림을 `dedupe`로 한 번만 보낸다.
- [ ] **Step 4:** `node --test --test-concurrency=1 test/check-*.test.ts` → PASS
- [ ] **Step 5:** 커밋 `CHECK 선입금·취소·환불 장부`

---

### Task 7: 고객 화면

**Files:** Create `web/src/check/{Home,Experts,Book,Bookings}.tsx`, `web/src/check/check.css`; Modify `web/src/check/main.tsx`, `web/src/ui.tsx`(필요한 부품만), `shared/i18n/{ko,vi}.json`, `web/src/customer/main.tsx`(공통 `Page`·`Auth`·`Alerts`를 `web/src/shell.tsx`로 옮겨 함께 사용)

**Interfaces — Consumes:** Task 4~6 API. **Produces:** 경로 `/`, `/guide`, `/experts`, `/experts/:id`, `/book/:expert`, `/bookings`, `/bookings/:id`, `/me`, `/support`, `/notifications`, `/legal`.

- [ ] **Step 1:** `test/ui/check.ts` 작성: `http://check.localhost:<port>`에서 고객이 차량·지역·날짜 선택 → 전문가 선택 → 4단계 예약 → 내 예약에 "전문가 응답 대기" 표시. 320·390·768·1280px에서 가로 넘침과 번역 누락 없음.
- [ ] **Step 2:** 실행 → 화면이 없어 FAIL
- [ ] **Step 3:** `frontend-design` 스킬로 CHECK 고유의 색과 첫 화면을 정한 뒤 구현한다. 규칙:
  - 홈 첫 화면에 차량·지역·날짜와 "전문가 찾기". 이어서 이용 방법, 가격, 전문가, 자주 묻는 질문. 가격이 없는 차급은 "준비 중". 실적 숫자와 리포트 예시는 2단계 전까지 넣지 않는다.
  - 예약은 차량 → 장소·방식 → 시간 → 확인. 뒤로 가도 입력이 남고, 마지막에 금액 내역과 환불 규정을 보여 준다. 비회원은 확인 직전에 가입하고 입력을 이어 간다.
  - 입금 화면: 금액·계좌·예약번호 복사, QR, 남은 시간, "입금했어요". 누른 뒤에는 "입금 확인 중".
  - 취소는 돌려받을 금액을 먼저 보여 준다. 거절·만료된 예약에는 "다른 전문가 찾기"(같은 조건 유지).
  - `check_open=false`면 둘러보기는 되고 예약 버튼은 "곧 시작합니다".
- [ ] **Step 4:** `npm run build && node test/ui/check.ts`, `node --test test/i18n.test.ts` → PASS. 캡처를 직접 확인한다.
- [ ] **Step 5:** 커밋 `CHECK 고객 화면`

---

### Task 8: 전문가 화면

**Files:** Modify `web/src/check/pro.tsx`, `check.css`, `shared/i18n/{ko,vi}.json`, `test/ui/check.ts`

**Produces:** `/pro`(할 일), `/pro/bookings/:id`, `/pro/schedule`, `/pro/profile`.

- [ ] **Step 1:** 브라우저 시험 추가: 전문가가 가입 신청 → 심사 상태 확인; 승인된 전문가가 새 예약의 남은 시간을 보고 수락 → "입금 대기". 360px에서 넘침 없음.
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현. 할 일은 응답 대기(기한 순), 다가오는 검수, 입금 대기 순. 예상 수익은 `expertShare`. 확정 전에는 "확정되면 주소와 연락처가 보입니다"라고 안내한다. 지도 앱 열기와 전화 버튼은 확정 뒤에만 나온다.
- [ ] **Step 4:** 실행 → PASS, 캡처 확인
- [ ] **Step 5:** 커밋 `CHECK 전문가 화면`

---

### Task 9: 관리자 화면과 Care 연결

**Files:** Create `web/src/admin/check.tsx`; Modify `web/src/admin/main.tsx`(메뉴, `secure`·`H` 내보내기), `server/admin.ts`(설정 스키마), `server/customer.ts`, `web/src/customer/Home.tsx`, `shared/i18n/{ko,vi}.json`, `test/{check-flow.test,ui/check}.ts`

**Interfaces — Produces:** `GET /api/admin/check/todo` → `{ experts, payments, refunds, overdue, suspended_with_bookings }`(건수). 관리자 경로 `/admin/check`, `/admin/check/{experts,bookings,prices,settings}`.

- [ ] **Step 1: 실패하는 시험**
  - 계좌가 없거나 가격이 하나도 없는 상태에서 `check_open: true` → 409 `check_not_ready`.
  - `check_open`이 켜지면 Care의 `inspection` 분류 새 예약은 409 `moved_to_check`이고, 기존 예약은 끝까지 진행된다. 꺼져 있으면 Care는 그대로다.
  - 브라우저: 관리자가 입금 등록 → 고객 화면이 "예약 확정". 이어서 전문가 취소 → 관리자가 비밀번호 재확인 후 환불 등록 → 고객 화면에 "환불 완료".
- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3:** 구현. 할 일 화면이 첫 화면이다. 입금 등록에는 받을 금액과 이미 받은 금액을 나란히 보여 주고, 환불 등록에는 남은 환불액을 채워 둔다. 장부는 시간순으로 보이고 정정 기록은 원래 기록과 연결해 보여 준다. `check_open`이면 Care 홈의 "중고차 구매 전 점검"은 `boot.check.url`로 간다.
- [ ] **Step 4:** 실행 → PASS
- [ ] **Step 5:** 커밋 `CHECK 관리자와 Care 연결`

---

### Task 10: 데모, 문서, 전체 점검

**Files:** Modify `server/seed-demo.ts`, `README.md`, `docs/{API,DATABASE,OPERATIONS,TESTS,MANUAL_ADMIN}.md`; Create `docs/MANUAL_EXPERT.{ko,vi}.md`

- [ ] **Step 1:** 데모에 전문가 3명(호찌민 2, 하노이 1), 예시 가격, 상태별 예약 5건을 넣는다. 모두 `is_test=true`이고 이름에 "Demo"를 붙인다. 계좌는 명백한 가짜 값(`0000000000`)을 쓴다.
- [ ] **Step 2:** 문서 갱신. 운영 문서에 `CHECK_ORIGIN`·`CHECK_DOMAIN`, DNS, 출시 전 순서(계좌 → 가격 → 전문가 → `check_open`)를 적는다. `docs/API.md`는 `scripts/api-doc.py`로 만든다.
- [ ] **Step 3:** 전체 확인: `npm run typecheck`, `npm test`, `npm run build`, `npm run build:preview`, Care `npm run test:ui`, `node test/ui/check.ts`, 백업·복구 후 `check_` 테이블 건수 일치.
- [ ] **Step 4:** `docs/TESTS.md`에 실제 결과와 확인하지 못한 것(실제 은행 앱의 QR 인식, 실제 휴대전화, 베트남어 감수)을 적는다.
- [ ] **Step 5:** 커밋 `CHECK 1단계 데모와 문서`, 푸시
