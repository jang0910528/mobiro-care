# DB 구조

원본은 `db/migrations/001_init.sql`(구조)과 `002_base_data.sql`(기초 데이터), `003_check.sql`·`004_check_inspection.sql`·`005_check_payouts.sql`·`006_check_more.sql`(MOBIRO CHECK)입니다. 금액은 정수, 시각은 UTC로 저장합니다.

| 묶음 | 테이블 | 핵심 |
|---|---|---|
| 기준 정보 | `countries`, `regions`, `categories`, `settings`, `translations` | 국가별 통화·전화번호 형식·시간대. 한국은 비활성 상태로 준비 |
| 회원 | `users`, `consents`, `otp_codes`, `login_attempts`, `sessions`, `zalo_links`, `zalo_handoffs`, `email_codes`, `admin_invites` | 세션·인증번호는 해시만 저장. 동의는 약관 버전과 함께 이력으로 보관 |
| 업체 | `shops`, `shop_members`, `products`, `files` | 한 사용자는 한 업체에만 소속 |
| 차량 | `vehicles`, `maintenance_records` | 거래 완료 시 정비 기록 자동 생성(예약당 1건) |
| 견적 | `quote_requests`, `bids`, `bid_revisions` | 업체당 입찰 1건, 수정 전 내용은 모두 보관 |
| 거래 | `bookings`, `booking_events`, `extra_quotes` | 모든 상태 변경이 `booking_events`에 남음 |
| 수수료 | `commission_policies`, `commissions` | 정책은 수정하지 않고 종료 후 새로 추가. 예약당 수수료 1건 |
| 운영 | `reviews`, `banners`, `notices`, `inquiries`, `notifications`, `events`, `audit_logs` | 관리자 작업과 개인정보 열람을 `audit_logs`에 기록 |
| CHECK 기준 | `check_classes`, `check_models` | 차급별 검수비와 차종. 하노이 지역은 `regions.services`로 CHECK에만 표시 |
| CHECK 전문가 | `check_experts`, `check_expert_regions` | 회원 한 명당 전문가 정보 하나, 지역별 출장비 |
| CHECK 예약 | `check_bookings`, `check_booking_events` | 신청 당시 금액과 모비로 이용료율을 고정 |
| CHECK 검수 | `check_checklists`, `check_inspections`, `check_answers`, `check_photos` | 체크리스트는 판 단위로 보관. 답은 기기가 매긴 순번이 더 큰 것만 받아 재전송해도 결과가 같음 |
| CHECK 리포트 | `check_reports`, `check_disputes`, `check_reviews` | 발행한 판은 수정·삭제 불가. 회원이 탈퇴하면 번호판과 차대번호(`private`)만 비움. 관리자가 올린 후기는 예약과 회원 없이 `check_reviews.manual`에 이름, 차, 받은 곳이 있음 |
| CHECK 장부 | `check_ledger`, `check_bank_refs` | 입금·환불·지급 기록은 추가만 가능. 정정은 반대 금액으로 |
| CHECK 정산 | `check_payouts`, `check_payout_items`, `check_debits` | 전문가별로 묶은 송금과 예약별 금액, 다음 지급에서 뺄 금액. 되돌리는 표시만 한 번 가능. 지급 대기 금액은 저장하지 않고 장부에서 계산 |
| CHECK 3D 쇼룸 | `check_3d_models`, `check_showrooms` | 모델은 `family`와 `version`으로 묶고, 켠 적이 있는 버전은 파일과 맞춤 값을 바꾸지 않음. 쇼룸은 발행할 때 고른 모델을 지킴(행이 없으면 기본 세단). 이용 기록은 `events`의 `sr_…`, 예시 쇼룸은 `settings`의 `check_example` |
| CHECK 공유 | `check_shares` | 링크 주소는 `APP_SECRET`으로 서명한 값이라 DB에 저장하지 않음. 고객이 고른 사진 목록과 만료 시각. 새 판의 사진은 고른 목록에 없으므로 공개되지 않음 |
| CHECK 약관 | `check_terms` | 약관·개인정보·소식 동의 문구를 고칠 때마다 한 줄. `pro_`로 시작하면 전문가용(`pro_pledge`는 활동 서약서), `booking`은 예약할 때의 동의(`consents.booking_id`로 어느 예약인지 찾음). 버전이 `consents.version`에 남음 |
| CHECK 푸시 알림 | `push_subs` | 알림을 켠 기기의 주소와 열쇠. 켠 로그인이 끊기면 보내지 않음. 보낸 알림은 `notifications.pushed_at` |
| CHECK 접속 | `check_access` | 회원이 앱을 열 때마다 한 줄: 어느 앱, 언제, 기기. 30분 안에 다시 열면 같은 줄. 접속 주소와 지역은 남기지 않고 `check_visits`와 잇지 않음. 탈퇴하면 바로, 아니면 400일 뒤 지움 |
| CHECK 테스트 회원 | `check_member_tests` | 회원 수에서 빼기로 한 회원. `users.is_test`는 데모 정리 때 지우는 기준이라 실제 가입자에게 쓰지 않음 |
| CHECK 방문 | `check_visits`, `check_visit_tests` | 방문 한 번에 한 줄: 나라·도시, 인입경로, 본 화면과 시간, 기기. 회원과 접속 주소는 남기지 않음. 400일 뒤 지움. `check_visit_tests`에 적힌 기기는 통계에서 뺌. `bot`은 자동 접속으로 의심하는 까닭이며 `no`는 관리자가 실제 손님으로 되돌린 것 |
| CHECK 상담 | `check_consults`, `check_partners` | 동의 문구의 판, 제휴사별 동의, 전달과 취소 시각. 끝나고 90일 뒤 적은 내용을 지움 |
| CHECK AI | `check_ai_uses`, `check_translations`, `check_analyses`, `check_ai_chats` | 사용량, 판과 언어별 번역과 쇼룸 분석, 고객의 상담 대화(개인정보를 가린 글, 탈퇴하면 지움). 리포트 원문은 바뀌지 않음 |

## DB가 직접 막는 것

- CHECK 지급 기록의 수정과 삭제, 한 예약을 두 지급에 넣기, 지급 거래번호의 중복, 지급액보다 큰 공제
- CHECK 장부의 수정과 삭제, 같은 은행 거래번호의 중복 등록, 같은 기록의 두 번 정정
- 최종 결제금액이 고객 승인금액을 넘는 저장
- 같은 요청 키로 만든 중복 예약·견적 요청
- 한 거래에 수수료·후기·정비 기록이 두 번 생기는 것
- 승인 대기 중인 추가 견적이 한 예약에 둘 이상 생기는 것
- 같은 대상·구간에 유효한 수수료 정책이 둘 이상 생기는 것

## 예약 상태

```
requested → confirmed → checked_in → inspecting → in_repair → completed → paid → closed
                                        ↘ awaiting_approval ↗
```

그 밖에 `cancelled`(취소), `no_show`(미방문), `disputed`(분쟁)가 있습니다. 누가 어떤 변경을 할 수 있는지는 `shared/status.ts`에 있습니다. 수수료는 `closed`가 될 때만 생깁니다.

CHECK 예약은 별도 상태를 씁니다.

```
requested(전문가 응답 대기) → accepted(입금 대기) → confirmed(확정) → inspecting(현장 검수) → reporting(리포트 작성) → completed(완료)
                                                                                                      ↕ disputed(문제 제기)
```

리포트를 고쳐 새 판을 낼 때는 상태가 바뀌지 않고 `check_inspections.revising_at`에 표시합니다. 문제 제기에서 전액 환불로 결정하면 `cancelled`, 그 밖에는 `completed`가 됩니다. 전문가가 답한 뒤 고객이 해결됐다고 확인해도 `completed`가 됩니다(`outcome='solved'`). 해결되지 않았다고 하면 `unsolved_at`을 적고 관리자가 정합니다.

취소는 `cancelled`, 전문가 불참은 `no_show`입니다. 규칙은 `shared/check.ts`에 있습니다. 돌려줄 돈은 `check_bookings.refund_due`에 남고, 환불을 등록하면 줄어듭니다.

## 수수료 계산

예약 확정 시점의 정책을 예약에 복사해 두므로 이후 정책이 바뀌어도 기존 거래에는 영향이 없습니다. 우선순위는 업체+서비스 → 업체 → 서비스 → 기본이며, 각 단계에서 거래금액에 맞는 구간을 고릅니다.
