# MOBIRO CHECK 4단계(PDF, 공유, 통계, 상담, AI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 리포트를 파일과 링크로 전하고, 운영 통계와 상담 신청을 만들고, 전문가의 의견 초안과 번역을 AI로 돕는다.

**Architecture:** 서명된 `check_reports`는 바꾸지 않는다. 번역, 공유, 상담, AI 사용 기록은 각자 테이블에 둔다. AI 호출은 `server/check/ai.ts` 한 곳이고, 보내기 전 가리기와 숫자 비교는 `shared/guard.ts`의 순수 함수다. 화면과 PDF는 같은 `digest()`로 항목을 나눈다.

**Tech Stack:** 새 의존성은 `pdfkit`(MIT) 하나. 글꼴 Pretendard Regular·Bold(OFL)는 `server/fonts/`에 둔다.

**Spec:** `docs/superpowers/specs/2026-12-28-mobiro-check-stage4-design.md` (3장은 A안)

## Global Constraints
- AI로 보내지 않는 것: 고객·판매자·전문가 이름과 연락처, 주소, 매물 주소, 번호판, 차대번호, 사진. `store: false`.
- 초안의 숫자는 모두 원래 기록에 있어야 하고, 번역의 숫자는 원문과 같아야 한다. 아니면 쓰지 않는다.
- AI가 실패하거나 꺼져 있어도 발행과 고객 알림은 그대로 된다. 초안은 한 판에 5번, 월 한도 처음 500회.
- 공유 기간 1·7·30일(기본 7), 리포트마다 동시에 5개. 링크 응답에 번호판, 차대번호, 고객·판매자 정보, 주소, 예약번호, 서명, 앞·뒤·차대번호 사진이 없다.
- 통계는 시험용을 빼고, 10건 미만이면 비율을 내지 않는다.
- 상담과 AI는 꺼진 상태로 배포한다. 동의는 미리 체크하지 않는다. 끝난 뒤 90일에 메모를 지운다.
- ko/vi 키 일치. 커밋에 모델 식별자를 쓰지 않는다.

## Review Focus
- 링크를 만든 뒤 새 판이 나오면 고객이 보지 않은 새 사진이 공개되지 않아야 한다.
- 메모 속 전화번호·번호판이 AI, 공유 화면으로 나가지 않아야 한다. 금액은 가려지면 안 된다.
- AI 응답을 기다리는 동안 예약을 잠그지 않고, 그사이 새 판이 나오거나 탈퇴해도 안전해야 한다.
- 메모에 AI를 향한 지시가 있어도 등급과 금액이 바뀌지 않아야 한다.
- 전달한 뒤 상담을 취소하면 관리자가 제휴사에 알리도록 할 일에 남아야 한다.

### Task 1: PDF
**Files:** `shared/inspection.ts`(digest), `server/check/pdf.ts`, `server/fonts/*`, `web/src/check/Report.tsx`, `test/share-flow.test.ts`
**Produces:** `digest(content)`, `reportPdf(d, lang, words): Promise<Buffer>`, `GET /api/check/bookings/:id/report.pdf?edition&lang`
- [ ] 시험: 두 언어의 글자, 없는 판, 다른 고객 404, 탈퇴로 지워진 사진, 사진 100장 10MB 이하 → 실패 → 구현 → 통과

### Task 2: 공유 링크
**Files:** `db/migrations/006_check_more.sql`, `shared/guard.ts`(scrub), `server/check/share.ts`, `server/app.ts`, `web/src/check/{Share.tsx,Report.tsx,main.tsx}`
**Produces:** `scrub(text, known?)`, `GET .../share-preview`, `GET/POST .../shares`, `DELETE .../shares/:share`, `GET /api/check/shared/:token`, `GET /api/check/shared/:token/photos/:file`, 화면 `/s/:token`
- [ ] 시험: 숨길 값이 응답 글자에 없음, 만료, 취소, 5개 제한, 다른 리포트의 사진, 고르지 않은 사진, 새 판의 새 사진, 탈퇴, noindex → 실패 → 구현 → 통과

### Task 3: 통계
**Files:** `server/check/stats.ts`, `web/src/admin/stats.tsx`, `test/stats-flow.test.ts`
**Produces:** `GET /api/admin/check/stats?from&to&by=region|model|expert`, `.csv`
- [ ] 시험: 장부 합계 일치, 시험용 제외, 베트남 날짜 경계, 9건과 10건, 권한 → 실패 → 구현 → 통과

### Task 4: 상담 신청
**Files:** `server/check/consult.ts`, `web/src/check/Consult.tsx`, `web/src/admin/consult.tsx`, `test/consult-flow.test.ts`
**Produces:** `POST /api/check/bookings/:id/consult`, `POST /api/check/consults/:id/{cancel,partner}`, `GET/POST /api/admin/check/consults[/:id]`, `GET/POST/PUT /api/admin/check/partners`, `purgeConsults()`
- [ ] 시험: 꺼짐, 동의 없음, 중복, 회사 동의 전 전달 차단, 취소와 알림, 90일 삭제, 탈퇴, 권한과 열람 기록 → 실패 → 구현 → 통과

### Task 5: AI 초안과 번역
**Files:** `shared/guard.ts`(numbers), `server/check/ai.ts`, `server/check/inspection.ts`, `web/src/check/{Inspect,Report}.tsx`, `web/src/admin/quality.tsx`, `test/{guard.test,ai-flow.test}.ts`, `test/fake-ai.ts`
**Produces:** `numbers(text): Set<string>`, `POST .../inspection/draft`, `runTranslations()`, `POST /api/admin/check/bookings/:id/translation`, `GET /api/admin/check/ai`
- [ ] 시험: 보낸 내용에 개인정보 없음, `store:false`, 실패·느림·한도·5번, 없는 숫자, 다른 등급, 확인 없이 발행 차단, 번역 저장·실패·재시도·숨김, 발행은 언제나 됨 → 실패 → 구현 → 통과

### Task 6: 데모, 브라우저 시험, 문서, 최종 검토
- [ ] `test/ui/more.ts`, 두 언어와 320~1280px, 설명서·API·운영 문서, 전체 시험, 최종 검토 한 번
