# DB 구조

원본은 `db/migrations/001_init.sql`(구조)과 `002_base_data.sql`(기초 데이터)입니다. 금액은 정수, 시각은 UTC로 저장합니다.

| 묶음 | 테이블 | 핵심 |
|---|---|---|
| 기준 정보 | `countries`, `regions`, `categories`, `settings`, `translations` | 국가별 통화·전화번호 형식·시간대. 한국은 비활성 상태로 준비 |
| 회원 | `users`, `consents`, `otp_codes`, `login_attempts`, `sessions` | 세션·인증번호는 해시만 저장. 동의는 약관 버전과 함께 이력으로 보관 |
| 업체 | `shops`, `shop_members`, `products`, `files` | 한 사용자는 한 업체에만 소속 |
| 차량 | `vehicles`, `maintenance_records` | 거래 완료 시 정비 기록 자동 생성(예약당 1건) |
| 견적 | `quote_requests`, `bids`, `bid_revisions` | 업체당 입찰 1건, 수정 전 내용은 모두 보관 |
| 거래 | `bookings`, `booking_events`, `extra_quotes` | 모든 상태 변경이 `booking_events`에 남음 |
| 수수료 | `commission_policies`, `commissions` | 정책은 수정하지 않고 종료 후 새로 추가. 예약당 수수료 1건 |
| 운영 | `reviews`, `banners`, `notices`, `inquiries`, `notifications`, `events`, `audit_logs` | 관리자 작업과 개인정보 열람을 `audit_logs`에 기록 |

## DB가 직접 막는 것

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

## 수수료 계산

예약 확정 시점의 정책을 예약에 복사해 두므로 이후 정책이 바뀌어도 기존 거래에는 영향이 없습니다. 우선순위는 업체+서비스 → 업체 → 서비스 → 기본이며, 각 단계에서 거래금액에 맞는 구간을 고릅니다.
