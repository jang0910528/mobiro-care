# MOBIRO CHECK 3단계(전문가 지급 정산) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 관리자가 전문가별로 묶어 송금을 등록하고, 전문가가 예정·지급 내역을 보고, 장부와 은행 잔액을 맞춰 본다.

**Architecture:** 금액은 저장하지 않고 장부에서 계산한다(`payFor`, `jobsOf`). 지급을 등록하는 순간에만 `check_payouts`와 `check_payout_items`, 장부의 `payout`으로 고정한다. 차감은 추가만 하는 `check_debits`의 합에서 되돌리지 않은 지급의 `offset_amount`를 뺀 값이다.

**Spec:** `docs/superpowers/specs/2026-12-28-mobiro-check-stage3-design.md`

## Global Constraints
- 지급액 = 기본 몫 × 남은 돈 ÷ 예약 금액(반올림). 남은 돈 = 입금 − 환불 − 환불할 돈, 0~예약 금액.
- 관리자 지정 금액은 0~남은 돈. 비밀번호 재확인과 사유 필수. 전문가에게 보인다.
- 완료는 문제 제기 기간이 끝났거나 결정된 뒤, 보완 요청이 없을 때. 취소는 바로. 분쟁 중은 안 됨.
- 정산일 기본 화요일(0=일요일). 정산일 0시 전에 조건이 된 예약까지.
- 새 의존성 없음. ko/vi 키 일치. 커밋에 모델 식별자를 쓰지 않는다. 고객에게 지급 정보를 보이지 않는다.
- 시험용 예약은 시험용 전문가에게만 지급 대상이고, 돈 맞추기에서는 따로 본다.

## Review Focus
- 두 관리자가 같은 전문가를 동시에 지급하거나, 지급과 되돌리기·환불 정정이 겹쳐도 한 번만 나간다.
- 화면을 연 뒤 금액, 차감, 계좌가 바뀌면 등록하지 않고 새 값을 보여 준다.
- 지급이 끝난 예약의 돈을 바꾸는 모든 길(취소 환불 조정, 입금·환불 정정)이 막힌다.
- 차감이 지급액보다 커서 송금액이 0인 묶음과 그 되돌리기.
- 월별 처음 금액 + 움직임 = 끝 금액이고, 나눈 네 몫의 합이 잔액과 같다.

### Task 1: 규칙과 테이블
**Files:** `db/migrations/005_check_payouts.sql`, `shared/check.ts`, `shared/banks.ts`, `test/check-rules.test.ts`
**Produces:** `payFor({share,total,kept}): number`, `payday(ready: Date, weekday: number): string`, `BANKS`
- [ ] 시험: 설계의 금액 다섯 가지, 반올림, 정산일 경계(당일 0시, 1초 뒤, 요일 0과 6) → 실패 → 구현 → 통과

### Task 2: 지급 API
**Files:** `server/check/payouts.ts`, `server/check/{admin,after,bookings,expert}.ts`, `server/admin.ts`, `test/payout-flow.test.ts`
**Produces:** `GET/POST /api/admin/check/payouts`, `GET .../payouts/history`, `POST .../payouts/:id/reverse`, `POST .../experts/:id/{debit,bank-check}`, `POST .../bookings/:id/pay`, `GET .../money[.csv]`, `GET /api/check/pro/payouts[.csv]`, `PUT /api/check/pro/bank`
- [ ] 시험: 7일 경계, 분쟁·보완 요청 대기, 동시 지급, 바뀐 금액·계좌, 되돌리고 다시, 차감 초과, 공제, 확인 안 된 계좌, 남의 내역, 고객 비공개, 월별 합계 → 실패 → 구현 → 통과

### Task 3: 화면
**Files:** `web/src/admin/payouts.tsx`, `web/src/check/Payouts.tsx`, `web/src/admin/{check,quality}.tsx`, `web/src/check/pro.tsx`, `server/seed-demo.ts`, `test/ui/payout.ts`
- [ ] 브라우저 시험: 계좌 등록 → 확인 → 지급 → 전문가 내역 → 되돌리기 → 돈 맞추기, 두 언어와 320~1280px

### Task 4: 문서, 전체 시험, 최종 검토
