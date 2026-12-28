# MOBIRO CHECK 2단계(검수와 리포트) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 확정된 예약에서 전문가가 통신 없이도 검수하고 서명한 리포트를 발행하며, 고객이 리포트·문제 제기·후기를 쓴다.

**Architecture:** 서버는 `server/check/inspection.ts`(검수·발행)와 `server/check/after.ts`(분쟁·후기), `server/check/checklist.ts`(버전)를 더한다. 규칙은 `shared/inspection.ts` 한 곳에 두고 서버가 판정한다. 화면은 상태를 IndexedDB에 두고 `rev`가 큰 것만 보내는 상태 동기화 방식이다.

**Tech Stack:** 기존과 같음. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-12-28-mobiro-check-stage2-design.md`, 상위 `2026-12-28-mobiro-check-design.md`

## Global Constraints
- 등급: 이상 1/3/10, 주의는 그 40%. A≥90 B≥75 C≥55. 상한은 설계 6장. 미확인이 해당 항목의 20%를 **넘으면** 보류.
- 사진 항목당 6장, 검수당 100장. 필수 사진 9장. 문제 제기 사진 8장.
- 기한: 시작은 예약 1시간 전부터, 리포트 48시간, 문제 제기 7일, 상담 3일(뒤의 셋은 관리자 설정, 시점에 고정).
- 발행한 판은 DB에서 수정·삭제 불가. 예외는 탈퇴 시 `private` 비우기뿐.
- 검수 불가 신고, AI, PDF, 공유 링크, 지급은 만들지 않는다. "무사고"라고 단정하지 않는다.
- ko/vi 키 일치. 테스트를 건너뛰지 않는다. 커밋에 모델 식별자를 쓰지 않는다.

## Review Focus
- 오프라인에서 시작·답변·촬영 후 새로고침하고 연결: 모두 한 번씩만 서버에 남는다.
- 두 기기: 넘겨진 뒤 이전 기기의 전송은 `other_device`로 거절되고 서버 값은 그대로다.
- 발행과 문제 제기, 발행과 관리자 취소가 동시에 올 때 상태가 하나로 정해진다.
- 발행 전 사진과 답을 고객이 볼 수 없고, 남의 리포트와 사진은 404다.
- 부분 환불로 끝난 분쟁 뒤 장부 정정을 해도 남은 환불액이 맞는다.

### Task 1: 체크리스트와 등급
**Files:** `db/migrations/004_check_inspection.sql`, `shared/inspection.ts`, `docs/CHECKLIST.md`, `test/inspection-rules.test.ts`
**Produces:** `itemsFor(content, fuel): Item[]`, `grade(answers: {weight, answer}[]): Result`, `problems(item, answer, photos): string[]`, `BASE_PHOTOS`, 표 `check_checklists, check_inspections, check_answers, check_photos, check_reports, check_disputes, check_reviews`, 예약의 `refund_agreed`
- [ ] 시험: 분야별 항목 수(일반 120, 전기차 120, 하이브리드 125), 코드 중복 없음, 등급 경계(90/89.9, 75, 55), 상한 6가지, 보류 24/25개, 기획서 예시 B, 발행된 판 수정 차단
- [ ] 실패 확인 → 구현 → 통과 → 커밋

### Task 2: 검수와 발행 API
**Files:** `server/check/inspection.ts`, `server/files.ts`, `server/check/{bookings,jobs,admin}.ts`, `shared/check.ts`, `test/inspection-flow.test.ts`
**Produces:** `/api/check/pro/bookings/:id/inspection` 아래 `GET`, `start`, `take-over`, `PUT info`, `PUT answers`, `POST|DELETE photos/:photo`, `finish`, `publish`, `revise`; `/api/check/bookings/:id/report`; `buildContent()`
- [ ] 시험: 1시간 전 시작 거절, 재전송 무해, 낮은 rev 무시, 다른 기기 거절, 사진 한도, 미완성 발행 거절, 발행 전 비공개, 새 판과 변경 항목, 7일 뒤 새 판은 요청 필요, 상담 기간 뒤 연락처 숨김, 기한 알림, 탈퇴 시 비식별
- [ ] 실패 확인 → 구현 → 통과 → 커밋

### Task 3: 분쟁, 후기, 추천, 체크리스트 관리 API
**Files:** `server/check/after.ts`, `server/check/checklist.ts`, `server/check/{admin,public}.ts`, `test/inspection-flow.test.ts`
**Produces:** `POST bookings/:id/dispute`, `POST pro/bookings/:id/dispute-reply`, `POST admin/check/bookings/:id/resolve`, `POST bookings/:id/review`, 후기 답글·신고·숨김, `admin/check/checklists`, `GET /check/example`
- [ ] 시험: 7일 경계, 한 번만, 부분·전액 환불과 정정, 후기 1건, 분쟁 중 후기 금지, 숨긴 후기 제외 평점, 초안·적용·버전 유지
- [ ] 실패 확인 → 구현 → 통과 → 커밋

### Task 4: 현장 화면과 휴대전화 저장
**Files:** `web/src/check/{store.ts,Inspect.tsx,pro.tsx}`, `web/src/lib.tsx`, `web/public/sw.js`
**Consumes:** Task 2 API. **Produces:** `prepare(id)`, `sync(id)`, `wipe()`, `pending()`
- [ ] 브라우저 시험: 준비 → 오프라인 → 새로고침 → 시작·답변·촬영 → 온라인 → 서버에 전부 반영 → 발행

### Task 5: 고객 리포트, 문제 제기, 후기, 예시
**Files:** `web/src/check/{Report.tsx,Bookings.tsx,Experts.tsx,Home.tsx,main.tsx}`
- [ ] 브라우저 시험: 리포트 확인, 문제 제기, 후기 작성, 예시 리포트

### Task 6: 관리자 화면, 데모, 문서, 전체 점검
**Files:** `web/src/admin/check.tsx`, `server/seed-demo.ts`, `docs/*`, `test/ui/inspect.ts`
- [ ] 전체 시험, 화면 캡처 확인, 백업·복구, 최종 검토
