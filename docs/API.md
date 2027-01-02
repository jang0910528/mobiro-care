# API

`scripts/api-doc.py`가 서버 코드에서 생성합니다. 직접 고치지 말고 경로를 바꾼 뒤 다시 실행하세요.

- 기본 주소: `https://<도메인>`. 요청·응답은 JSON, 금액은 정수(VND), 시각은 UTC ISO 8601.
- 인증: 로그인하면 HttpOnly 쿠키 `care_session`이 발급됩니다. 토큰을 URL이나 본문으로 주고받지 않습니다.
- 변경 요청(POST/PUT/PATCH/DELETE)은 `Origin`이 서비스 주소와 같아야 합니다. 다르면 `403 bad_origin`.
- 오류: `{"error":"코드","fields":[...]}`. 코드별 문구는 `shared/i18n/*.json`의 `err.*`에 있습니다.
- 비밀번호 재확인: `403 elevation_required`를 받으면 `/api/auth/elevate` 후 10분 안에 다시 요청합니다.
- 중복 방지: 예약·견적 요청은 `idempotency_key`(UUID)를 받습니다. 같은 키로 다시 보내면 처음 만든 건이 돌아옵니다.
- 가격 변동: 화면에 보인 합계(`expected_total`)가 서버 계산과 다르면 `409 price_changed`이며 예약되지 않습니다.
- 입력 칸은 서버 검증 규칙(zod) 원문입니다. 주요 오류: 401 로그인 필요, 403 권한 없음, 404 없음, 409 상태 충돌, 429 요청 과다.


## 회원·인증

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/auth/otp/request` | 공개 | 인증번호 발송(번호당 45초 간격, 시간당 5회) | `{ phone: text(20, 8), country: z.string().default('VN'), lang: z.enum(LANGS).default('vi') }` |
| `POST /api/auth/otp/verify` | 공개 | 인증번호 확인. 기존 회원이면 로그인, 새 번호면 가입용 임시 확인값 반환 | `{ phone: text(20, 8), country: z.string().default('VN'), code: z.string().regex(/^\d{6}$/) }` |
| `POST /api/auth/signup` | 공개 | 약관 동의와 함께 가입 | `{ ticket: z.string(), ...consents, email: z.email().toLowerCase().optional(), password: password.optional() }` |
| `POST /api/auth/email/signup` | 공개 | CHECK 고객의 이메일 가입. 연락처는 인증하지 않아 로그인에 쓰지 않음 | `{ ...consents, email: z.email().toLowerCase(), password, phone: text(20, 8) }` |
| `POST /api/auth/password/forgot` | 공개 | 비밀번호 찾기. 가입한 이메일이면 6자리 번호를 보냄. 답은 언제나 같음 | `{ email: z.email().toLowerCase(), lang: profile.lang.default('vi') }` |
| `POST /api/auth/password/reset` | 공개 | 번호를 확인하고 새 비밀번호로 바꾼 뒤 로그인. 다른 기기는 로그아웃 | `{ email: z.email().toLowerCase(), code: z.string().trim().regex(/^\d{6}$/), password }` |
| `GET /api/auth/admin/setup` | 공개 | 관리자 첫 가입 링크가 아직 쓸 수 있는지 |  |
| `POST /api/auth/admin/setup` | 공개 | 관리자 첫 가입. 링크의 열쇠가 맞고 실제 최고 관리자가 없을 때 한 번만 | `{ name: profile.name, lang: profile.lang.default('ko'), email: z.email().toLowerCase(), password: z.string().min(12).max(128) }` |
| `POST /api/auth/login` | 공개 | 이메일·비밀번호 로그인 | `{ email: z.email().toLowerCase(), password: z.string().max(128) }` |
| `POST /api/auth/elevate` | 로그인 | 비밀번호 재확인(10분 유효) | `{ password: z.string().max(128) }` |
| `POST /api/auth/logout` | 공개 | 현재 세션 종료 |  |
| `POST /api/auth/mobiro` | 공개 | MOBIRO 일회용 코드 로그인. 연동 설정 전에는 503 | `{ code: z.string().min(16).max(256) }` |
| `GET /api/auth/mobiro/join` | 공개 | 약관 동의를 기다리는 MOBIRO 회원의 이름(CHECK) |  |
| `POST /api/auth/mobiro/signup` | 공개 | MOBIRO가 확인한 회원의 가입(CHECK). 약관 동의만 받음 | `{ ...consents, country: z.string().optional() }` |
| `GET /api/me` | 공개 | 내 정보와 연동 상태 |  |
| `PATCH /api/me` | 로그인 | 이름·언어·이메일·비밀번호·마케팅 동의·내 사진 변경 | `{ name: profile.name.optional(), lang: profile.lang.optional(), marketing: z.boolean().optional(), contact_phone: text(20, 8).optional(), email: z.email().toLowerCase().optional(), password: password.optional(), currentPassword: z.string().optional(), photo: uuid.nullish() }` |
| `GET /api/me/export` | 로그인 | 내 데이터 내려받기(JSON) |  |
| `DELETE /api/me` | 로그인 | 탈퇴. 진행 중 거래가 있으면 거부 |  |

## 잘로 로그인(CHECK 전문가 앱)

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/auth/zalo` | 공개 | Zalo 로그인 시작(CHECK). 고객은 to에 돌아올 주소를 준다. 설정 전에는 그 화면으로 돌려보냄 |  |
| `GET /api/auth/zalo/callback` | 공개 | Zalo에서 돌아오는 주소. 연결된 계정이면 로그인, 처음이면 연결 대기 | `{ code: z.string().min(1).max(2000), state: z.string().max(200) }` |
| `POST /api/auth/zalo/app` | 공개 | 홈 화면 앱이 Safari에 보인 6자리 번호로 로그인(다섯 번까지, 10분). 처음 온 사람이면 가입을 기다리는 이름을 준다 | `{ secret: z.string().min(40).max(100), code: z.string().regex(/^\d{6}$/) }` |
| `GET /api/auth/zalo/link` | 공개 | 연결을 기다리는 Zalo 이름 |  |
| `DELETE /api/auth/zalo/link` | 공개 | Zalo 연결 취소 |  |
| `POST /api/auth/zalo/signup` | 공개 | Zalo를 확인한 고객과 신규 전문가의 가입. 연락처는 인증하지 않아 로그인에 쓰지 않음 | `{ ...consents, phone: z.string().min(8).max(20) }` |
| `POST /api/auth/zalo/link` | 로그인 | 로그인한 계정에 Zalo 연결 |  |

## 공개 조회

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/bootstrap` | 공개 | 국가·지역·카테고리·번역 수정분·지도 설정 | `{ service: z.enum(['care', 'check']).default('care') }` |
| `GET /api/home` | 공개 | 홈 배너·추천 업체·상품·공지 | `{ region: z.coerce.number().int().default(1) }` |
| `GET /api/shops` | 공개 | 업체 검색(지역 또는 위치, 카테고리, 가격, 예약 가능일, 정렬) | `{ region: z.coerce.number().int().optional(), lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), category: z.coerce.number().int().optional(), kind: z.enum(['official', 'independent']).optional(), brand: z.string().max(40).optional(), ev: z.string().optional(), verified: z.string().optional(), q: z.string().max(60).optional(), max: z.coerce.number().optional(), date: z.iso.date().optional(), sort: z.enum(['distance', 'price', 'rating', 'recommended']).default('distance'), }` |
| `GET /api/shops/:id` | 공개 | 업체 상세, 상품, 후기 |  |
| `GET /api/shops/:id/slots` | 공개 | 날짜별 예약 가능 시간 | `{ date: z.iso.date(), product: uuid.optional() }` |

## 고객

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/vehicles` | 로그인 | 내 차량과 다음 정비 시기 |  |
| `POST /api/vehicles` | 로그인 | 차량 등록 |  |
| `PUT /api/vehicles/:id` | 로그인 | 차량 수정 |  |
| `POST /api/vehicles/:id/primary` | 로그인 | 대표 차량 지정 |  |
| `DELETE /api/vehicles/:id` | 로그인 | 차량 삭제(거래 기록은 유지) |  |
| `GET /api/vehicles/:id/records` | 로그인 | 정비 기록과 누적 비용 |  |
| `POST /api/vehicles/:id/records` | 로그인 | 직접 정비 기록 추가 | `{ category_id: z.number().int(), date: day, mileage: z.number().int().min(0).max(3_000_000), cost: z.number().int().min(0).default(0), shop_name: text(80).default(''), note: text(300).default('') }` |
| `POST /api/bookings` | 로그인 | 즉시 예약 | `{ product_id: uuid, vehicle_id: uuid, options: z.array(z.number().int().min(0)).max(20).default([]), date: day, time: z.string().regex(/^\d\d:\d\d$/), notes: text(500).default(''), expected_total: z.number().int(), key }` |
| `GET /api/bookings` | 로그인 | 내 예약 목록 |  |
| `GET /api/bookings/:id` | 로그인 | 예약 상세, 체크인 코드, 진행 기록 |  |
| `POST /api/bookings/:id/cancel` | 로그인 | 입고 전 취소 | `{ reason: text(300).default('') }` |
| `POST /api/bookings/:id/extras/:extra` | 로그인 | 추가 견적 승인 또는 거절 | `{ approve: z.boolean() }` |
| `POST /api/bookings/:id/confirm-payment` | 로그인 | 결제 확인 후 거래 완료 |  |
| `POST /api/bookings/:id/dispute` | 로그인 | 분쟁 접수 | `{ reason: text(1000, 5) }` |
| `POST /api/bookings/:id/review` | 로그인 | 후기 작성(완료 거래당 1회) | `{ price: star, quality: star, kindness: star, punctual: star, clean: star, overall: star, body: text(1000).default(''), files: fileIds }` |
| `POST /api/reviews/:id/report` | 로그인 | 후기 신고 | `{ reason: text(300, 2) }` |
| `POST /api/quote-requests` | 로그인 | 비교견적 요청 | `{ vehicle_id: uuid, region_id: z.number().int(), category_id: z.number().int(), items: text(300, 2), symptom: text(2000).default(''), since: text(100).default(''), desired_date: day.nullish(), mobile: z.boolean().default(false), notes: text(1000).default(''), files: fileIds, mileage: z.number().int().min(0).max(3_000_000).optional(), parent_id: uuid.nullish(), key }` |
| `GET /api/quote-requests` | 로그인 | 내 견적 요청 목록 |  |
| `GET /api/quote-requests/:id` | 로그인 | 받은 견적 비교 |  |
| `POST /api/quote-requests/:id/select` | 로그인 | 견적 선택 후 예약 생성 | `{ bid_id: uuid, date: day, time: z.string().regex(/^\d\d:\d\d$/), expected_total: z.number().int() }` |
| `POST /api/quote-requests/:id/cancel` | 로그인 | 견적 요청 취소 |  |
| `GET /api/inquiries` | 로그인 | 내 문의 |  |
| `POST /api/inquiries` | 로그인 | 문의 등록 | `{ ref_code: text(20).transform((s) => s.toUpperCase()).default(''), body: text(2000, 5) }` |
| `GET /api/notifications` | 로그인 | 알림 최근 60건. app(customer, expert, admin)을 주면 그 앱의 알림만 |  |
| `POST /api/notifications/read` | 로그인 | 알림 읽음. app, id(하나), link(그 화면의 알림)로 좁히고 없으면 모두 | `{ app: NOTICE_APP, id: z.coerce.number().int().positive().optional(), link: z.string().min(1).max(300).optional() }` |

## 파일

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/files` | 로그인 | 사진·영상·서류 올리기(multipart). 이미지는 다시 인코딩해 위치정보를 제거 | `{ kind: z.enum(KINDS) }` |
| `GET /api/files/:id` | 공개 파일은 누구나, 그 외 당사자 | 파일 보기. 비공개 파일은 관련 당사자만 |  |
| `DELETE /api/files/:id` | 로그인 | 아직 연결되지 않은 내 파일 삭제 |  |

## 푸시 알림(CHECK)

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/push/key` | 로그인 | 푸시 알림을 켤 때 쓰는 공개 열쇠 |  |
| `POST /api/push` | 로그인 | 이 기기의 푸시 알림 켜기 |  |
| `DELETE /api/push` | 로그인 | 이 기기의 푸시 알림 끄기 | `{ endpoint }` |
| `POST /api/push/test` | 로그인 | 이 기기로 시험 알림 보내기 | `{ endpoint }` |

## 정비소

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/partner/apply` | 로그인 | 입점 신청·보완 제출 |  |
| `GET /api/partner/shop` | 업체 구성원 | 내 업체 정보 |  |
| `PUT /api/partner/shop` | 업체 대표 | 업체 정보·영업시간·자동 확정 설정 |  |
| `POST /api/partner/staff` | 업체 대표 | 직원 추가 | `{ phone: text(20, 8) }` |
| `DELETE /api/partner/staff/:id` | 업체 대표 | 직원 제외 |  |
| `GET /api/partner/dashboard` | 업체 구성원 | 처리할 일, 매출, 오늘 예약 |  |
| `GET /api/partner/bookings` | 업체 구성원 | 예약 목록 | `{ date: day.optional(), status: z.string().optional() }` |
| `GET /api/partner/bookings/:id` | 업체 구성원 | 예약 상세 |  |
| `POST /api/partner/bookings/:id/move` | 업체 구성원 | 상태 변경(확정·점검·정비·완료·거절·미방문) | `{ to: z.enum(['confirmed', 'inspecting', 'in_repair', 'completed', 'cancelled', 'no_show']), note: text(300).default('') }` |
| `POST /api/partner/bookings/:id/checkin` | 업체 구성원 | 고객의 6자리 코드로 입고 확인 | `{ code: z.string().regex(/^\d{6}$/) }` |
| `POST /api/partner/bookings/:id/extras` | 업체 구성원 | 추가 정비 승인 요청 | `{ description: text(1000, 3), parts: money, labor: money, files: fileIds }` |
| `POST /api/partner/bookings/:id/payment` | 업체 구성원 | 현장 결제 등록(승인 금액 초과 불가) | `{ amount: money, discount: money.default(0), method: z.enum(['cash', 'transfer', 'card']), files: fileIds }` |
| `GET /api/partner/requests` | 업체 구성원 | 입찰 가능한 견적 요청 |  |
| `GET /api/partner/requests/:id` | 업체 구성원 | 견적 요청 상세(고객 연락처·번호판 비공개) |  |
| `PUT /api/partner/requests/:id/bid` | 업체 구성원 | 견적 제출·수정(수정 이력 보관) | `{ items: text(1000, 2), parts: money, labor: money, extra: money.default(0), part_type: z.enum(['oem', 'aftermarket', 'mixed', 'none']), part_maker: text(80).default(''), duration_hours: z.number().int().min(1).max(2000), available_from: day, warranty: text(300).default(''), comment: text(1000).default(''), valid_until: day, may_change: z.boolean() }` |
| `GET /api/partner/products` | 업체 구성원 | 상품 목록 |  |
| `POST /api/partner/products` | 업체 대표 | 상품 등록 |  |
| `PUT /api/partner/products/:id` | 업체 대표 | 상품 수정 |  |
| `DELETE /api/partner/products/:id` | 업체 대표 | 상품 삭제 |  |
| `GET /api/partner/settlement` | 업체 대표 | 매출·수수료 내역 |  |
| `GET /api/partner/settlement.csv` | 업체 대표 | 정산 CSV |  |
| `POST /api/partner/commissions/:id/dispute` | 업체 대표 | 수수료 이의제기 | `{ note: text(1000, 5) }` |
| `GET /api/partner/customers` | 업체 구성원 | 거래 고객 목록 |  |
| `GET /api/partner/reviews` | 업체 구성원 | 받은 후기 |  |
| `POST /api/partner/reviews/:id/reply` | 업체 구성원 | 후기 답글 | `{ reply: text(1000, 1) }` |

## 관리자

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/list/:name` | 운영 관리자 | 목록·검색·CSV(users, shops, bookings, requests, commissions, policies, reviews, inquiries, audit) |  |
| `GET /api/admin/kpi` | 운영 관리자 | 운영 지표. 비율마다 분자·분모 포함 | `{ days: z.coerce.number().int().min(1).max(730).default(30), test: z.string().optional() }` |
| `GET /api/admin/shops/:id` | 운영 관리자 | 업체 상세와 심사 서류 |  |
| `POST /api/admin/shops/:id` | 운영 관리자 | 심사 결과, 인증·추천·거래 제한 | `{ status: z.enum(['reviewing', 'needs_info', 'approved', 'rejected', 'suspended']).optional(), note: text(1000).default(''), verified: z.boolean().optional(), recommended: z.boolean().optional(), restricted: z.boolean().optional() }` |
| `POST /api/admin/users/:id` | 운영 관리자(권한 변경은 최고 관리자) + 비밀번호 재확인 | 회원 제한, 권한 변경(권한은 최고 관리자). 운영자는 여기서 지정하지 않는다 | `{ status: z.enum(['active', 'blocked']).optional(), role: z.enum(['customer', 'inspector']).optional(), reason: text(300, 2) }` |
| `GET /api/admin/bookings/:id` | 운영 관리자 | 예약 상세(열람 기록 남음) |  |
| `POST /api/admin/bookings/:id/resolve` | 운영 관리자. 돈을 바꾸면 비밀번호 재확인 | 분쟁 처리, 거래 확정 또는 취소 | `{ to: z.enum(['closed', 'cancelled']), amount: money.optional(), method: z.enum(['cash', 'transfer', 'card']).optional(), note: text(1000, 2) }` |
| `GET /api/admin/requests/:id` | 운영 관리자 | 견적 요청과 전체 입찰 |  |
| `POST /api/admin/commissions/:id` | 운영 관리자 + 비밀번호 재확인 | 납부 확인·면제·금액 조정·되돌리기 | `{ action: z.enum(['paid', 'waive', 'reopen', 'adjust']), amount: money.optional(), note: text(500).default('') }` |
| `POST /api/admin/policies` | 최고 관리자 + 비밀번호 재확인 | 수수료 정책 추가(기존 정책은 종료 처리) | `{ country: z.enum(['VN', 'KR']).default('VN'), category_id: z.number().int().nullish(), shop_id: z.uuid().nullish(), min_amount: money.default(0), rate: z.number().min(0).max(100), note: text(300).default('') }` |
| `DELETE /api/admin/policies/:id` | 최고 관리자 + 비밀번호 재확인 | 수수료 정책 종료 |  |
| `POST /api/admin/reviews/:id` | 운영 관리자 | 후기 숨김·복원 | `{ status: z.enum(['visible', 'hidden']), note: text(300).default('') }` |
| `POST /api/admin/inquiries/:id` | 운영 관리자 | 문의 답변 | `{ reply: text(3000, 1) }` |
| `GET /api/admin/content/:kind` | 운영 관리자 | 콘텐츠 조회(categories, banners, notices, regions) |  |
| `POST /api/admin/content/:kind` | 운영 관리자 | 콘텐츠 추가 |  |
| `PUT /api/admin/content/:kind/:id` | 운영 관리자 | 콘텐츠 수정 |  |
| `DELETE /api/admin/content/:kind/:id` | 운영 관리자 | 콘텐츠 삭제 |  |
| `GET /api/admin/settings` | 운영 관리자 | 운영 설정 조회 |  |
| `PUT /api/admin/settings` | 최고 관리자 + 비밀번호 재확인 | 운영 설정 변경 |  |
| `PUT /api/admin/translations` | 운영 관리자 | 화면 문구 수정 | `{ key: text(100, 1), lang: z.enum(LANGS), value: text(5000) }` |

## 운영자 지정

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/operators` | 운영 관리자 | 운영자와 최고 관리자 목록(최고 관리자) |  |
| `POST /api/admin/operators` | 최고 관리자 + 비밀번호 재확인 | 운영자 초대. 링크를 돌려주고 메일로도 보낸다 | `{ name: profile.name, email: z.email().toLowerCase(), lang: lang.default('vi') }` |
| `POST /api/admin/operators/:id` | 최고 관리자 + 비밀번호 재확인 | 초대 다시 보내기·취소, 사용 중지, 다시 사용 | `{ do: z.enum(['invite', 'cancel', 'stop', 'resume']) }` |
| `GET /api/auth/admin/invite` | 로그인 | 운영자 초대 링크가 아직 쓸 수 있는지 | `{ key: z.string().max(100) }` |
| `POST /api/auth/admin/invite` | 로그인 | 초대받은 운영자가 비밀번호를 정하고 로그인 | `{ key: z.string().max(100), password: z.string().min(12).max(128) }` |

## CHECK 공개 조회

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/check/catalog` | 공개 | 차급별 지금 가격과 정상가, 할인 여부, 차종, 부가 서비스 가격, 취소 수수료 |  |
| `GET /api/check/experts` | 공개 | 조건(차종, 지역, 날짜)에 맞는 승인된 전문가와 예상 금액 | `{ model: z.coerce.number().int().optional(), make: z.string().trim().max(40).optional(), region: z.coerce.number().int().optional(), date: day.optional(), ev: z.string().optional(), sort: z.enum(['recommended', 'career', 'new', 'rating']).default('recommended') }` |
| `GET /api/check/experts/:id` | 공개 | 전문가 소개 |  |
| `GET /api/check/reviews` | 공개 | 검수를 마친 고객이 남긴 후기와 관리자가 받아 올린 후기(by_mobiro) 최신순 60건. 사진 포함. 이름은 첫 글자만, 숨긴 후기와 시험 예약은 빠진다 | `{ stars: z.enum(['5', '4', 'low']).optional(), make: z.string().trim().max(40).default('') }` |
| `GET /api/check/experts/:id/days` | 공개 | 60일 안에서 빈 시간이 있는 날 |  |
| `GET /api/check/experts/:id/slots` | 공개 | 날짜별 예약 가능 시간 | `{ date: day }` |

## CHECK 약관·동의

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/check/terms` | 운영 관리자 | 약관과 동의 문구, 바뀐 기록, 버전마다 동의한 사람 수 |  |
| `GET /api/admin/check/pledges` | 운영 관리자 | 전문가 활동 서약 명단: 회원 ID, 서약 일시, 버전 |  |
| `GET /api/admin/check/terms/:doc/:version` | 운영 관리자 | 그 버전의 글 |  |
| `PUT /api/admin/check/terms/:doc` | 최고 관리자 + 비밀번호 재확인 | 약관과 동의 문구 고치기. 새 버전으로 남김 |  |

## CHECK 고객

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/check/bookings` | 로그인 | 검수 신청. 금액과 시간은 서버가 다시 확인. 필수 동의 네 가지를 예약마다 남김 |  |
| `GET /api/check/bookings` | 로그인 | 내 검수 예약 |  |
| `GET /api/check/bookings/:id` | 로그인 | 예약 상세, 입금 안내(QR 문자열), 받은 금액 |  |
| `POST /api/check/bookings/:id/transfer-reported` | 로그인 | 입금했다고 알림. 기한 만료 취소가 멈춤 |  |
| `GET /api/check/bookings/:id/cancel-preview` | 로그인 | 지금 취소하면 돌려받을 금액 |  |
| `POST /api/check/bookings/:id/cancel` | 로그인 | 취소. 환불액이 바뀌었으면 409 refund_changed | `{ reason: text(300).default(''), expected_refund: money, refund_account: account.optional() }` |
| `POST /api/check/bookings/:id/refund-account` | 로그인 | 환불받을 계좌 등록 | `{ refund_account: account }` |

## CHECK 전문가

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/check/pro/apply` | 로그인 | 전문가 심사 신청 |  |
| `GET /api/check/pro/agreed` | 로그인 | 전문가 신청에 더 동의해야 하는 항목 |  |
| `POST /api/check/pro/pledge` | 로그인 | 활동 중인 전문가의 활동 서약. 한 번만 남음 | `{ agree: z.literal(true) }` |
| `GET /api/check/pro/profile` | 로그인 | 내 전문가 정보 |  |
| `PUT /api/check/pro/profile` | 로그인 | 내 정보 수정. 경력·자격이 바뀌면 다시 심사 |  |
| `PUT /api/check/pro/photo` | 로그인 | 고객에게 보이는 사진만 바꿈 | `{ photo: uuid }` |
| `PUT /api/check/pro/schedule` | 로그인 | 요일별 시간, 쉬는 날, 지역별 출장비 |  |
| `GET /api/check/pro/bookings` | 로그인 | 받은 예약. 끝난 예약에는 지급 상태와 금액(pay)을 함께 준다 |  |
| `GET /api/check/pro/history` | 로그인 | 진행 이력. 달과 검색어로 찾고 예약마다 상태가 바뀐 기록을 함께 준다(최근 100건) | `{ month: z.union([z.literal(''), z.string().regex(/^20\d{2}-(0[1-9]\|1[0-2])$/)]).default(''), q: text(60).default('') }` |
| `GET /api/check/pro/bookings/:id` | 로그인 | 예약 상세. 확정 전에는 주소와 연락처가 없음 |  |
| `POST /api/check/pro/bookings/:id/accept` | 로그인 | 수락 |  |
| `POST /api/check/pro/bookings/:id/decline` | 로그인 | 거절 | `{ reason: text(300, 2) }` |
| `POST /api/check/pro/bookings/:id/cancel` | 로그인 | 수락한 예약 취소. 받은 돈은 전액 환불 대상 | `{ reason: text(300, 2) }` |

## CHECK 검수·리포트

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/check/pro/bookings/:id/inspection` | 로그인 | 현장 준비에 필요한 체크리스트와 지금까지의 기록 |  |
| `POST /api/check/pro/bookings/:id/inspection/start` | 로그인 | 검수 시작 | `{ device, version: z.number().int(), at: z.iso.datetime(), lang, guide: z.union([z.literal(1), z.literal(GUIDE)]).default(1) }` |
| `POST /api/check/pro/bookings/:id/inspection/take-over` | 로그인 | 이 기기에서 이어서 하기 | `{ device }` |
| `PUT /api/check/pro/bookings/:id/inspection` | 로그인 | 차량 정보와 종합 의견 저장 | `{ device, rev, model_id: z.number().int().nullish(), year: z.number().int().min(1980).max(2100).nullable(), fuel: z.enum(['gasoline', 'diesel', 'hybrid', 'ev', 'lpg']).nullable(), color: z.enum(COLORS).nullish(), gear: z.enum(GEARS).nullish(), odometer: z.number().int().min(0).max(3_000_000).nullable(), plate: text(20), vin: text(30), summary: text(4000), lang, skips: z.partialRecord(z.enum(BASE_PHOTOS), z.enum(SKIPS)).nullish() }` |
| `PUT /api/check/pro/bookings/:id/inspection/answers` | 로그인 | 항목별 답 저장. 순번이 더 큰 것만 반영 | `{ device, answers: z.array(entry).min(1).max(30) }` |
| `POST /api/check/pro/bookings/:id/inspection/photos/:photo` | 로그인 | 사진 전송 | `{ device, item: z.string().max(40) }` |
| `DELETE /api/check/pro/bookings/:id/inspection/photos/:photo` | 로그인 | 사진 지우기 | `{ device }` |
| `POST /api/check/pro/bookings/:id/inspection/draft` | 로그인 | 종합 의견 AI 초안 | `{ device }` |
| `POST /api/check/pro/bookings/:id/inspection/finish` | 로그인 | 현장 검수 끝내기 | `{ device }` |
| `POST /api/check/pro/bookings/:id/inspection/publish` | 로그인 | 서명하고 리포트 발행 |  |
| `GET /api/check/pro/bookings/:id/inspection/preview` | 로그인 | 발행하기 전에 고객이 볼 쇼룸과 리포트 미리보기. 다 채운 뒤에만 열린다 |  |
| `POST /api/check/pro/bookings/:id/inspection/revise` | 로그인 | 발행한 리포트 고치기 시작 | `{ device }` |
| `GET /api/check/pro/bookings/:id/report` | 로그인 | 담당 전문가가 보는 리포트 |  |
| `GET /api/check/bookings/:id/report` | 로그인 | 고객이 보는 리포트와 지난 판 |  |
| `GET /api/check/bookings/:id/showroom` | 로그인 | 발행한 리포트로 여는 고객의 AI 3D 쇼룸. 번호판과 서명은 뺀다 | `{ lang: lang.default('vi') }` |
| `GET /api/admin/check/bookings/:id/report` | 운영 관리자 | 관리자가 보는 리포트 |  |
| `GET /api/admin/check/ai` | 운영 관리자 | AI 사용 가능 여부, 이번 달 종류별 사용량과 예상 비용, 만들지 못한 번역과 분석 |  |
| `POST /api/admin/check/bookings/:id/translation` | 운영 관리자 | 번역 만들기, 숨기기, 다시 보이기 | `{ edition: z.number().int().min(1), action: z.enum(['retry', 'hide', 'show']) }` |
| `POST /api/admin/check/bookings/:id/request-revision` | 운영 관리자 | 전문가에게 리포트 보완 요청 | `{ note: text(500, 2) }` |

## CHECK AI 분석·상담

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/check/bookings/:id/analysis` | 로그인 | 쇼룸의 AI 분석. 없으면 그 언어로 만들고 상태와 내용을 준다. 예약한 고객만 | `{ lang }` |
| `POST /api/check/bookings/:id/chat` | 로그인 | AI 차량 상담. 그 차의 검수 기록으로만 답하고 남은 횟수를 준다. 예약한 고객만 | `{ q: text(300, 2), lang }` |
| `POST /api/admin/check/bookings/:id/analysis` | 운영 관리자 | AI 분석 다시 만들기, 숨기기, 보이기 | `{ edition: z.number().int().min(1), lang, action: z.enum(['retry', 'hide', 'show']) }` |

## CHECK PDF·공유

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/check/bookings/:id/report.pdf` | 로그인 | 리포트 PDF. 판과 언어 선택 | `{ lang: z.enum(LANGS).optional() }` |
| `GET /api/check/bookings/:id/share-preview` | 로그인 | 공유했을 때 보이는 글과 고를 수 있는 사진 |  |
| `GET /api/check/bookings/:id/shares` | 로그인 | 열려 있는 공유 링크 |  |
| `POST /api/check/bookings/:id/shares` | 로그인 | 공유 링크 만들기. 고른 사진만 공개 | `{ days: z.literal(SHARE_DAYS), photos: z.array(uuid).max(200) }` |
| `DELETE /api/check/bookings/:id/shares/:share` | 로그인 | 공유 링크 취소 |  |
| `POST /api/check/bookings/:id/shares/:share/renew` | 로그인 | 공유 링크 다시 발급. 앞의 주소는 바로 닫힌다 |  |
| `DELETE /api/admin/check/bookings/:id/shares/:share` | 운영 관리자 | 관리자가 공유 링크를 닫는다. 고객에게 알린다 | `{ reason: z.string().trim().min(2).max(300) }` |
| `GET /api/check/shared/:token` | 링크를 가진 누구나 | 공유받은 3D 쇼룸과 리포트. 로그인 필요 없음 |  |
| `GET /api/check/shared/:token/photos/:file` | 링크를 가진 누구나 | 공유받은 리포트의 사진. 고른 사진만 |  |

## CHECK 쇼룸 관리·통계

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/check/showroom-events` | 공개 | 쇼룸 이용 기록. 계정은 남기지 않고, 내 예약의 쇼룸만 예약 번호와 함께 남긴다 | `{ visit: uuid, place: z.enum(['home', 'example', 'own', 'shared']), name: z.enum(NAMES), booking: uuid.nullish(), part: z.enum(PARTS).nullish(), ms: z.number().int().min(0).max(36e5).nullish(), model: uuid.nullish() }` |
| `GET /api/admin/check/showrooms` | 운영 관리자 | 쇼룸 목록과 상태 | `{ q: z.string().max(80).default(''), state: z.enum(['', 'wait', 'ready', 'failed']).default('') }` |
| `GET /api/admin/check/showrooms/:id` | 운영 관리자 | 쇼룸 미리보기, 부위 연결, 열린 기록, 공유 | `{ lang: z.enum(LANGS).default('ko') }` |
| `PUT /api/admin/check/showrooms/:id/model` | 운영 관리자 | 쇼룸의 3D 모델 바꾸기 | `{ model_id: uuid.nullable(), reason: text(200) }` |
| `GET /api/admin/check/showroom-stats` | 운영 관리자 | 쇼룸 이용 통계 | `{ from: z.iso.date(), to: z.iso.date(), test: z.enum(['0', '1']).default('0') }` |

## CHECK 3D 차량 모델

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/check/3d/:name` | 공개 | 쇼룸의 3D 차량 파일. 켜지 않은 모델은 관리자만 |  |
| `GET /api/admin/check/3d` | 운영 관리자 | 3D 차량 모델 목록 |  |
| `POST /api/admin/check/3d` | 운영 관리자 | GLB 파일을 올려 초안을 만든다. 4.4MB까지 |  |
| `PUT /api/admin/check/3d/:id` | 운영 관리자 | 차종, 맞춤 값, 이용 허락. 켠 적이 있으면 이용 허락만 |  |
| `POST /api/admin/check/3d/:id/:act` | 운영 관리자 | 켜기(on), 끄기(off), 새 버전(copy) |  |
| `POST /api/admin/check/3d/:id/file` | 운영 관리자 | 초안의 파일 바꾸기 |  |
| `DELETE /api/admin/check/3d/:id` | 운영 관리자 | 켠 적 없는 초안 지우기 |  |

## CHECK 상담

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/check/bookings/:id/consult` | 로그인 | 대출·보험 상담 신청 | `{ kind: z.enum(CONSULT_KINDS), call_time: text(100), note: text(1000), agree: z.literal(true), version: z.string().max(40) }` |
| `POST /api/check/consults/:id/cancel` | 로그인 | 상담 취소와 동의 철회 |  |
| `POST /api/check/consults/:id/partner` | 로그인 | 제휴사에 전달하는 것에 동의하거나 거절 | `{ answer: z.enum(['yes', 'no']), partner_id: uuid, share_report: z.boolean(), version: z.string().max(40) }` |
| `GET /api/admin/check/consults` | 운영 관리자 | 상담 신청 목록 | `{ status: z.string().max(100).default('') }` |
| `GET /api/admin/check/consults/:id` | 운영 관리자 | 상담 상세. 열람 기록을 남김 |  |
| `POST /api/admin/check/consults/:id` | 운영 관리자 | 상담 상태, 제휴사 동의 요청, 메모 | `{ action: z.enum(['note', 'contacted', 'ask_partner', 'forwarded', 'closed', 'told']), partner_id: uuid.nullish(), admin_note: text(1000).optional() }` |
| `GET /api/admin/check/partners` | 운영 관리자 | 제휴사 목록 |  |
| `POST /api/admin/check/partners` | 운영 관리자 | 제휴사 추가 |  |
| `PUT /api/admin/check/partners/:id` | 운영 관리자 | 제휴사 수정과 중지 |  |

## CHECK AI

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|

## CHECK 현황

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/check/summary` | 운영 관리자 | 기간의 예약, 수납, 환불·취소, 매출 현황 |  |
| `GET /api/admin/check/summary/entries` | 운영 관리자 | 기간의 입금·환불 내역 |  |
| `GET /api/admin/check/summary/entries.csv` | 운영 관리자 | 입금·환불 내역 CSV |  |
| `GET /api/admin/check/summary/experts` | 운영 관리자 | 전문가 실적: 기간의 건수, 매출, 지급, 평점 |  |
| `GET /api/admin/check/summary/experts.csv` | 운영 관리자 | 전문가 실적 CSV |  |
| `GET /api/admin/check/summary/jobs` | 운영 관리자 | 전문가 지급의 근거가 되는 끝난 예약과 고객 |  |
| `GET /api/admin/check/summary/jobs.csv` | 운영 관리자 | 전문가 지급 근거 CSV |  |
| `GET /api/admin/check/summary.csv` | 운영 관리자 | 현황 CSV |  |

## CHECK 방문 현황

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/check/visit` | 공개 | 방문 한 번의 본 화면과 시간을 더한다. 누구인지와 접속 주소는 남기지 않고, 관리자와 로봇은 세지 않음 |  |
| `GET /api/admin/check/visits` | 운영 관리자 | 기간의 방문 수, 인입경로, 나라·도시, 본 화면, 시간대, 기기 |  |
| `GET /api/admin/check/visits/list` | 운영 관리자 | 방문 한 건씩(최신 300건) | `{ show: z.enum(['real', 'tests', 'bots']).default('real') }` |
| `POST /api/admin/check/visits/mine` | 운영 관리자 | 관리자 화면을 연 기기를 시험으로 적어 통계에서 뺀다 | `{ visitor: uuid }` |
| `PUT /api/admin/check/visits/:id/test` | 운영 관리자 | 그 방문을 한 기기를 통계에서 빼거나 다시 넣기 | `{ test: z.boolean() }` |
| `PUT /api/admin/check/visits/:id/real` | 운영 관리자 | 자동 접속으로 잘못 본 손님을 되돌려 센다 |  |
| `GET /api/admin/check/visits.csv` | 운영 관리자 | 방문 기록 파일 |  |

## CHECK 회원 현황

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/check/people` | 운영 관리자 | 지금 일반 회원과 활동 중인 전문가의 수, 일별(unit=day, at=YYYY-MM)·월별(month, at=YYYY)·연도별(year) 가입과 누적. 탈퇴한 사람과 테스트 회원은 뺀다 |  |

## CHECK 회원·접속

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/check/members` | 운영 관리자 | 고객 앱 회원 또는 전문가 신청서를 내지 않은 가입자(최대 300명)와 전체 수. sort는 seen(최근 접속), joined, opens, bookings. 테스트 회원은 빼고, test=1이면 그들만 |  |
| `GET /api/admin/check/members/count` | 운영 관리자 | 전문가 신청서를 내지 않은 가입자 수 |  |
| `PUT /api/admin/check/members/:id/test` | 운영 관리자 | 회원이나 전문가를 테스트 회원으로 정해 회원 수에서 빼거나 되돌린다 | `{ test: z.boolean() }` |
| `GET /api/admin/check/members/:id` | 운영 관리자 | 회원 한 사람과 최근 접속 이력 100건 |  |

## CHECK 통계

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/check/stats` | 운영 관리자 | 지역·차종·전문가별 통계 |  |
| `GET /api/admin/check/stats.csv` | 운영 관리자 | 통계 CSV |  |

## CHECK 문제 제기·후기

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `POST /api/check/bookings/:id/dispute` | 로그인 | 문제 제기. 리포트 발행 뒤 정해진 기간 안에 한 번 | `{ reason: text(2000, 5), photos: fileIds }` |
| `POST /api/check/pro/bookings/:id/dispute-reply` | 로그인 | 문제 제기에 답변 | `{ reply: text(2000, 2) }` |
| `POST /api/check/bookings/:id/dispute-result` | 로그인 | 문제 제기에 대한 고객의 확인. 해결됐으면 완료되고, 아니면 관리자의 할 일에 올라간다 | `{ solved: z.boolean(), note: text(1000).default('') }` |
| `POST /api/admin/check/bookings/:id/resolve` | 운영 관리자. 돈을 바꾸면 비밀번호 재확인 | 문제 제기 결정. 환불하거나 pay로 전문가 지급액을 정하면 비밀번호 재확인 | `{ outcome: z.enum(['keep', 'revise', 'refund']), refund: money, pay: money.nullish(), note: text(1000, 2) }` |
| `POST /api/check/bookings/:id/review` | 로그인 | 후기 쓰기 |  |
| `PUT /api/check/bookings/:id/review` | 로그인 | 쓴 고객이 후기를 고침(별점, 글, 사진 5장까지). 숨긴 후기는 고칠 수 없음 |  |
| `POST /api/check/pro/reviews/:id/reply` | 로그인 | 후기에 답글(한 번) | `{ reply: text(1000, 2) }` |
| `POST /api/check/pro/reviews/:id/report` | 로그인 | 부적절한 후기 신고 | `{ reason: text(500, 2) }` |
| `GET /api/admin/check/reviews` | 운영 관리자 | 후기 목록 | `{ status: z.enum(['', 'visible', 'reported', 'hidden']).default(''), rating: z.coerce.number().int().min(1).max(5).optional(), expert: z.uuid().optional() }` |
| `POST /api/admin/check/reviews` | 운영 관리자 | 앱 밖에서 받은 후기 등록. 실제 고객의 후기이고 공개에 동의했다는 확인 필요. 전문가 평균 별점에는 넣지 않음 |  |
| `PUT /api/admin/check/reviews/:id` | 운영 관리자 | 관리자가 등록한 후기 고치기 |  |
| `POST /api/admin/check/reviews/:id` | 운영 관리자 | 후기 숨기기·다시 보이기 | `{ hidden: z.boolean(), reason: text(500) }` |

## CHECK 체크리스트

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/check/example` | 공개 | 예시 리포트와 AI 3D 쇼룸이 함께 쓰는 가상의 차량 |  |
| `GET /api/admin/check/example` | 운영 관리자 | 예시 쇼룸의 지금 내용과 고를 수 있는 항목 |  |
| `PUT /api/admin/check/example` | 운영 관리자 | 예시 쇼룸의 차, 결과, 사진, 배너 바꾸기 |  |
| `DELETE /api/admin/check/example` | 운영 관리자 | 예시 쇼룸을 기본으로 되돌리기 |  |
| `GET /api/admin/check/checklists` | 운영 관리자 | 체크리스트 판 목록 |  |
| `GET /api/admin/check/checklists/:version` | 운영 관리자 | 체크리스트 한 판 |  |
| `POST /api/admin/check/checklists` | 운영 관리자 | 지금 판을 복사해 초안 만들기 |  |
| `PUT /api/admin/check/checklists/:version` | 운영 관리자 | 초안 저장 | `{ content: z.unknown(), reviewed_by: text(80), reviewed_on: day.nullable() }` |
| `POST /api/admin/check/checklists/:version/apply` | 운영 관리자 | 초안 적용 |  |
| `GET /api/admin/check/storage` | 운영 관리자 | 사진 용량 |  |

## CHECK 정산

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/check/pro/payouts` | 로그인 | 다음 정산일과 예정 금액, 기다리는 예약, 받은 내역, 내 계좌 |  |
| `GET /api/check/pro/payouts.csv` | 로그인 | 월별 정산 CSV |  |
| `PUT /api/check/pro/bank` | 로그인 | 정산 계좌 등록. 바꾸면 관리자가 다시 확인 |  |
| `GET /api/admin/check/payouts` | 운영 관리자 | 지급하거나 계좌를 확인할 전문가 |  |
| `GET /api/admin/check/payouts/history` | 운영 관리자 | 지급 기록 검색 | `{ q: text(80).default(''), ...span }` |
| `GET /api/admin/check/payouts/:id` | 운영 관리자 | 전문가 한 명의 계좌, 예약별 금액, 차감, 지급 기록 |  |
| `POST /api/admin/check/payouts/:id` | 운영 관리자 + 비밀번호 재확인 | 지급 등록(:id는 전문가). 관리자가 본 금액·차감·계좌와 다르면 409 | `{ id: uuid, amount: money }` |
| `POST /api/admin/check/payouts/:id/reverse` | 운영 관리자 + 비밀번호 재확인 | 지급 묶음 되돌리기(:id는 지급) | `{ reason, returned: z.boolean() }` |
| `POST /api/admin/check/experts/:id/bank-check` | 운영 관리자 + 비밀번호 재확인 | 계좌 확인 또는 다시 입력 요청 |  |
| `POST /api/admin/check/experts/:id/debit` | 운영 관리자 + 비밀번호 재확인 | 다음 지급에서 뺄 금액. 음수는 줄이기 | `{ amount: z.number().int().min(-100_000_000_000).max(100_000_000_000).refine((v) => v !== 0), reason, sent: z.boolean() }` |
| `POST /api/admin/check/bookings/:id/pay` | 운영 관리자 + 비밀번호 재확인 | 전문가 지급액 정하기. null이면 규칙대로 | `{ amount: money.nullable(), reason }` |
| `POST /api/admin/check/bookings/:id/travel-pay` | 운영 관리자 + 비밀번호 재확인 | 취소되었거나 검수하지 못한 예약의 출장비를 직접 정하기 | `{ amount: money, reason }` |
| `GET /api/admin/check/money` | 운영 관리자 | 월별 돈 맞추기 |  |
| `GET /api/admin/check/money.csv` | 운영 관리자 | 월별 입출금 CSV |  |

## CHECK 관리자

| 메서드·경로 | 권한 | 설명 | 입력 |
|---|---|---|---|
| `GET /api/admin/check/todo` | 운영 관리자 | 처리할 일 건수 |  |
| `GET /api/admin/check/experts` | 운영 관리자 | 전문가 목록. 연락처는 가운데를 가림. all=1이면 신청서를 내지 않은 가입자도 함께 |  |
| `GET /api/admin/check/experts/counts` | 운영 관리자 | 전문가 관리의 상태별 인원 |  |
| `GET /api/admin/check/experts/:id` | 운영 관리자 | 전문가 상세와 서류, 완료 건수와 평점. 열람 기록이 남음 |  |
| `POST /api/admin/check/experts/:id` | 운영 관리자 | 심사 결과와 정지 | `{ status: z.enum(['reviewing', 'needs_info', 'approved', 'rejected', 'suspended']), note: text(1000).default('') }` |
| `GET /api/admin/check/prices` | 운영 관리자 | 차급별 검수비와 차종 |  |
| `PUT /api/admin/check/classes/:code` | 운영 관리자 + 비밀번호 재확인 | 할인가(price)와 정상가(regular_price) 변경. price가 null이면 신청받지 않음 | `{ price: money.min(1).nullable(), regular_price: money.min(1).nullable().optional() }` |
| `PUT /api/admin/check/promo` | 운영 관리자 + 비밀번호 재확인 | 할인 켜기·끄기와 마지막 날(until, null이면 끌 때까지) | `{ on: z.boolean(), until: day.nullable() }` |
| `POST /api/admin/check/models` | 운영 관리자 | 차종 추가 |  |
| `PUT /api/admin/check/models/:id` | 운영 관리자 | 차종 수정 |  |
| `GET /api/admin/check/bookings` | 운영 관리자 | 예약 목록. todo로 처리할 일만 조회 |  |
| `GET /api/admin/check/bookings/counts` | 운영 관리자 | 예약 화면의 상태별 건수 |  |
| `GET /api/admin/check/bookings/:id` | 운영 관리자 | 예약 상세와 장부. 열람 기록이 남음 | `{ amount: money.min(1), bank_ref: text(80, 3), note: text(300).default('') }` |
| `POST /api/admin/check/bookings/:id/payment` | 운영 관리자 | 확인한 입금 등록. 전액이면 확정 |  |
| `POST /api/admin/check/bookings/:id/refund` | 운영 관리자 + 비밀번호 재확인 | 송금한 환불 등록 |  |
| `POST /api/admin/check/bookings/:id/reverse` | 운영 관리자 + 비밀번호 재확인 | 잘못 등록한 기록을 반대 금액으로 정정. amount를 주면 올바른 금액으로 다시 등록 | `{ ledger_id: z.number().int(), note: text(300, 2), amount: money.min(1).nullish(), bank_ref: text(80, 3).nullish(), account: text(200).nullish() }` |
| `POST /api/admin/check/bookings/:id/not-arrived` | 운영 관리자 | 입금 신고가 은행 내역에 없을 때 신고를 정리 |  |
| `POST /api/admin/check/bookings/:id/cancel` | 운영 관리자 + 비밀번호 재확인 | 취소 또는 환불 대상 금액 수정 | `{ reason: text(300, 2), refund: money }` |
| `POST /api/admin/check/bookings/:id/no-show` | 운영 관리자 | 전문가 불참 처리 | `{ note: text(300, 1) }` |
