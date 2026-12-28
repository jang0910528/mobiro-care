-- MOBIRO CHECK 2단계: 검수, 리포트, 문제 제기, 후기

CREATE TABLE check_checklists (
  version serial PRIMARY KEY, status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')), content jsonb NOT NULL,
  reviewed_by text NOT NULL DEFAULT '', reviewed_on date, created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), applied_at timestamptz
);
CREATE UNIQUE INDEX ON check_checklists (status) WHERE status IN ('draft','active');

ALTER TABLE check_bookings ADD COLUMN refund_agreed bigint NOT NULL DEFAULT 0 CHECK (refund_agreed >= 0); -- 분쟁에서 돌려주기로 한 금액의 합

CREATE TABLE check_inspections (
  booking_id uuid PRIMARY KEY REFERENCES check_bookings, checklist_version int NOT NULL REFERENCES check_checklists, device text NOT NULL,
  vehicle jsonb NOT NULL, odometer int, plate text NOT NULL DEFAULT '', vin text NOT NULL DEFAULT '', summary text NOT NULL DEFAULT '', lang text NOT NULL DEFAULT 'vi' CHECK (lang IN ('ko','vi')), rev bigint NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL, finished_at timestamptz, report_due timestamptz, published_at timestamptz, dispute_until timestamptz, call_until timestamptz,
  revising_at timestamptz, revise_requested_at timestamptz, revise_note text NOT NULL DEFAULT ''
);
-- rev는 휴대전화가 매기는 순번. 더 큰 것만 받아 같은 내용을 여러 번 보내도 결과가 같다
CREATE TABLE check_answers (
  booking_id uuid NOT NULL REFERENCES check_inspections, item text NOT NULL, answer text CHECK (answer IN ('ok','caution','defect','unknown','na')),
  phrases text[] NOT NULL DEFAULT '{}', note text NOT NULL DEFAULT '', cost_min bigint CHECK (cost_min >= 0), cost_max bigint CHECK (cost_max >= 0), rev bigint NOT NULL, PRIMARY KEY (booking_id, item)
);
CREATE TABLE check_photos (
  id uuid PRIMARY KEY, booking_id uuid NOT NULL REFERENCES check_inspections, file_id uuid NOT NULL, item text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz
);
CREATE INDEX ON check_photos (booking_id);

-- 발행한 판은 고치지 않는다. 탈퇴 때 개인정보(private)를 비우는 것만 허용한다
CREATE TABLE check_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES check_bookings, edition int NOT NULL, content jsonb NOT NULL, private jsonb NOT NULL,
  reason text NOT NULL DEFAULT '', signed_name text NOT NULL, signature text NOT NULL, at timestamptz NOT NULL DEFAULT now(), UNIQUE (booking_id, edition)
);
CREATE FUNCTION check_reports_locked() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND NEW.private = '{}'::jsonb AND to_jsonb(NEW) - 'private' = to_jsonb(OLD) - 'private' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'check_reports is immutable';
END $$;
CREATE TRIGGER check_reports_locked BEFORE UPDATE OR DELETE ON check_reports FOR EACH ROW EXECUTE FUNCTION check_reports_locked();

CREATE TABLE check_disputes (
  booking_id uuid PRIMARY KEY REFERENCES check_bookings, reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), reply text NOT NULL DEFAULT '', replied_at timestamptz,
  outcome text CHECK (outcome IN ('keep','revise','refund')), refund bigint NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '', resolved_by uuid REFERENCES users, resolved_at timestamptz
);
CREATE TABLE check_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL UNIQUE REFERENCES check_bookings, expert_id uuid NOT NULL REFERENCES check_experts, user_id uuid NOT NULL REFERENCES users,
  rating int NOT NULL CHECK (rating BETWEEN 1 AND 5), keywords text[] NOT NULL DEFAULT '{}', body text NOT NULL DEFAULT '', share_result boolean NOT NULL DEFAULT false,
  reply text, replied_at timestamptz, status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','reported','hidden')), report_reason text, hide_reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON check_reviews (expert_id, status);

ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('vehicle','quote','shop_photo','shop_doc','product','extra','receipt','review','banner','expert_doc','expert_photo','check_photo','check_dispute'));
INSERT INTO settings VALUES ('check_report_hours','48'),('check_dispute_days','7'),('check_call_days','3');

-- 체크리스트 1판 초안. 이후에는 관리자 화면에서 새 판으로 고친다
INSERT INTO check_checklists (status,applied_at,content) VALUES ('active',now(),$json${"sections":[
{"code":"doc","power":"all","name_ko":"기본정보·서류","name_vi":"Thông tin và giấy tờ","phrases":[{"code":"p1","ko":"서류 없음","vi":"Không có giấy tờ"},{"code":"p2","ko":"정보 불일치","vi":"Thông tin không khớp"},{"code":"p3","ko":"기한 만료","vi":"Hết hạn"},{"code":"p4","ko":"훼손되어 읽기 어려움","vi":"Bị mờ, khó đọc"}],"items":[
 {"code":"doc1","weight":"major","na":false,"name_ko":"차대번호 일치","name_vi":"Số khung khớp","how_ko":"차체에 새겨진 번호와 등록증을 비교한다","how_vi":"So số đóng trên khung xe với giấy đăng ký"},
 {"code":"doc2","weight":"major","na":false,"name_ko":"엔진(모터)번호 일치","name_vi":"Số máy khớp","how_ko":"엔진 또는 모터 번호와 등록증을 비교한다","how_vi":"So số máy hoặc số động cơ điện với giấy đăng ký"},
 {"code":"doc3","weight":"major","na":false,"name_ko":"차대번호 부위 위조 흔적","name_vi":"Dấu hiệu sửa số khung","how_ko":"각인 주변의 용접, 갈아 낸 자국, 덧칠을 본다","how_vi":"Xem vết hàn, mài, sơn đè quanh số khung"},
 {"code":"doc4","weight":"major","na":false,"name_ko":"등록증과 소유자 정보","name_vi":"Đăng ký xe và chủ xe","how_ko":"소유자 이름과 판매자의 관계를 확인한다","how_vi":"Kiểm tra tên chủ xe và quan hệ với người bán"},
 {"code":"doc5","weight":"normal","na":false,"name_ko":"정기검사 유효기간","name_vi":"Hạn đăng kiểm","how_ko":"검사증과 스티커의 날짜를 본다","how_vi":"Xem ngày trên giấy và tem đăng kiểm"},
 {"code":"doc6","weight":"normal","na":false,"name_ko":"의무보험 유효기간","name_vi":"Hạn bảo hiểm bắt buộc","how_ko":"보험증서의 날짜를 본다","how_vi":"Xem ngày trên giấy bảo hiểm"},
 {"code":"doc7","weight":"major","na":false,"name_ko":"주행거리 신빙성","name_vi":"Độ tin cậy của số km","how_ko":"정비 기록, 페달과 핸들 마모를 주행거리와 비교한다","how_vi":"So số km với sổ bảo dưỡng, độ mòn bàn đạp và vô lăng"},
 {"code":"doc8","weight":"normal","na":false,"name_ko":"정비 기록과 보조키","name_vi":"Sổ bảo dưỡng và chìa khóa phụ","how_ko":"정비 기록부와 키 개수를 확인한다","how_vi":"Kiểm tra sổ bảo dưỡng và số lượng chìa"}]},
{"code":"frame","power":"all","name_ko":"사고·골격","name_vi":"Va chạm và khung xe","phrases":[{"code":"p1","ko":"용접·교체 흔적","vi":"Dấu hàn hoặc thay thế"},{"code":"p2","ko":"판금·펴기 흔적","vi":"Dấu gò nắn"},{"code":"p3","ko":"변형","vi":"Biến dạng"},{"code":"p4","ko":"균열","vi":"Nứt"},{"code":"p5","ko":"볼트 푼 흔적","vi":"Dấu tháo bu lông"},{"code":"p6","ko":"실리콘 재시공","vi":"Keo làm lại"}],"items":[
 {"code":"frame1","weight":"safety","na":false,"name_ko":"앞쪽 세로 골격","name_vi":"Dầm dọc phía trước","how_ko":"엔진룸 양쪽 골격의 주름, 용접, 도장 차이를 본다","how_vi":"Xem nếp gấp, vết hàn, màu sơn hai dầm khoang máy"},
 {"code":"frame2","weight":"safety","na":false,"name_ko":"뒤쪽 세로 골격","name_vi":"Dầm dọc phía sau","how_ko":"트렁크 바닥과 차 아래에서 뒤쪽 골격을 본다","how_vi":"Xem dầm sau từ sàn cốp và gầm xe"},
 {"code":"frame3","weight":"safety","na":false,"name_ko":"A·B·C 필러","name_vi":"Trụ A, B, C","how_ko":"문을 열고 용접점 간격과 실링을 본다","how_vi":"Mở cửa, xem khoảng cách điểm hàn và keo"},
 {"code":"frame4","weight":"safety","na":false,"name_ko":"사이드실","name_vi":"Bậu cửa (dầm bên)","how_ko":"문 아래 골격의 눌림과 재용접을 본다","how_vi":"Xem vết móp và hàn lại dưới cửa"},
 {"code":"frame5","weight":"safety","na":false,"name_ko":"바닥 패널과 크로스멤버","name_vi":"Sàn xe và dầm ngang","how_ko":"차 아래에서 휘거나 용접한 곳을 찾는다","how_vi":"Tìm chỗ cong hoặc hàn từ dưới gầm"},
 {"code":"frame6","weight":"major","na":false,"name_ko":"앞 휠하우스","name_vi":"Hốc bánh trước","how_ko":"안쪽 패널의 주름과 실링을 본다","how_vi":"Xem nếp gấp và keo tấm trong"},
 {"code":"frame7","weight":"major","na":false,"name_ko":"뒤 휠하우스","name_vi":"Hốc bánh sau","how_ko":"안쪽 패널의 주름과 실링을 본다","how_vi":"Xem nếp gấp và keo tấm trong"},
 {"code":"frame8","weight":"major","na":false,"name_ko":"라디에이터 서포트","name_vi":"Khung đỡ két nước","how_ko":"볼트 자국과 교체 여부를 본다","how_vi":"Xem dấu bu lông và việc thay thế"},
 {"code":"frame9","weight":"major","na":false,"name_ko":"앞 격벽(카울)","name_vi":"Vách ngăn khoang máy","how_ko":"격벽의 변형과 도장 차이를 본다","how_vi":"Xem biến dạng và khác màu sơn"},
 {"code":"frame10","weight":"major","na":false,"name_ko":"루프 패널","name_vi":"Tấm nóc xe","how_ko":"루프 몰딩 안쪽 용접점과 도막을 본다","how_vi":"Xem điểm hàn trong nẹp nóc và độ dày sơn"},
 {"code":"frame11","weight":"major","na":false,"name_ko":"트렁크 바닥","name_vi":"Sàn cốp","how_ko":"스페어타이어 자리의 주름과 용접을 본다","how_vi":"Xem nếp gấp, vết hàn ở hốc lốp dự phòng"},
 {"code":"frame12","weight":"major","na":false,"name_ko":"뒤 패널","name_vi":"Tấm ốp sau","how_ko":"트렁크 안쪽에서 용접점과 실링을 본다","how_vi":"Xem điểm hàn và keo từ trong cốp"},
 {"code":"frame13","weight":"major","na":false,"name_ko":"문 교체 흔적","name_vi":"Dấu thay cửa","how_ko":"경첩 볼트와 실링 모양을 본다","how_vi":"Xem bu lông bản lề và đường keo"},
 {"code":"frame14","weight":"major","na":false,"name_ko":"보닛·펜더 교체 흔적","name_vi":"Dấu thay nắp ca-pô, vè","how_ko":"고정 볼트의 도장 벗겨짐을 본다","how_vi":"Xem sơn bong ở bu lông bắt"},
 {"code":"frame15","weight":"major","na":false,"name_ko":"좌우 간격과 단차","name_vi":"Khe hở và độ lệch hai bên","how_ko":"패널 사이 간격이 좌우가 같은지 비교한다","how_vi":"So khe hở giữa các tấm hai bên"}]},
{"code":"body","power":"all","name_ko":"외관·도장","name_vi":"Ngoại thất và sơn","phrases":[{"code":"p1","ko":"긁힘","vi":"Trầy xước"},{"code":"p2","ko":"찌그러짐","vi":"Móp"},{"code":"p3","ko":"재도장","vi":"Sơn lại"},{"code":"p4","ko":"도장 벗겨짐","vi":"Bong sơn"},{"code":"p5","ko":"깨짐·금","vi":"Vỡ, nứt"},{"code":"p6","ko":"색 차이","vi":"Lệch màu"}],"items":[
 {"code":"body1","weight":"normal","na":false,"name_ko":"앞 범퍼","name_vi":"Cản trước","how_ko":"긁힘, 깨짐, 고정 상태를 본다","how_vi":"Xem trầy, vỡ, độ chắc"},
 {"code":"body2","weight":"normal","na":false,"name_ko":"뒤 범퍼","name_vi":"Cản sau","how_ko":"긁힘, 깨짐, 고정 상태를 본다","how_vi":"Xem trầy, vỡ, độ chắc"},
 {"code":"body3","weight":"major","na":false,"name_ko":"보닛 도막 두께","name_vi":"Độ dày sơn nắp ca-pô","how_ko":"도막측정기로 여러 곳을 잰다","how_vi":"Đo nhiều điểm bằng máy đo sơn"},
 {"code":"body4","weight":"major","na":false,"name_ko":"왼쪽 펜더·문 도막 두께","name_vi":"Độ dày sơn vè, cửa trái","how_ko":"도막측정기로 패널마다 잰다","how_vi":"Đo từng tấm bằng máy đo sơn"},
 {"code":"body5","weight":"major","na":false,"name_ko":"오른쪽 펜더·문 도막 두께","name_vi":"Độ dày sơn vè, cửa phải","how_ko":"도막측정기로 패널마다 잰다","how_vi":"Đo từng tấm bằng máy đo sơn"},
 {"code":"body6","weight":"major","na":false,"name_ko":"트렁크·루프 도막 두께","name_vi":"Độ dày sơn cốp, nóc","how_ko":"도막측정기로 여러 곳을 잰다","how_vi":"Đo nhiều điểm bằng máy đo sơn"},
 {"code":"body7","weight":"normal","na":false,"name_ko":"도장 색과 광택","name_vi":"Màu và độ bóng sơn","how_ko":"밝은 곳에서 패널별 색 차이를 본다","how_vi":"Xem khác màu giữa các tấm dưới ánh sáng"},
 {"code":"body8","weight":"major","na":false,"name_ko":"앞유리","name_vi":"Kính chắn gió","how_ko":"금, 돌 자국, 교체 표시를 본다","how_vi":"Xem nứt, vết đá, dấu thay kính"},
 {"code":"body9","weight":"normal","na":false,"name_ko":"옆·뒤 유리","name_vi":"Kính bên và kính sau","how_ko":"제조 표시가 서로 같은지 본다","how_vi":"So ký hiệu sản xuất trên các kính"},
 {"code":"body10","weight":"major","na":false,"name_ko":"전조등","name_vi":"Đèn pha","how_ko":"깨짐, 습기, 황변을 본다","how_vi":"Xem vỡ, đọng nước, ố vàng"},
 {"code":"body11","weight":"normal","na":false,"name_ko":"후미등","name_vi":"Đèn hậu","how_ko":"깨짐과 습기를 본다","how_vi":"Xem vỡ và đọng nước"},
 {"code":"body12","weight":"normal","na":false,"name_ko":"사이드미러 외관","name_vi":"Vỏ gương chiếu hậu","how_ko":"깨짐과 고정 상태를 본다","how_vi":"Xem vỡ và độ chắc"},
 {"code":"body13","weight":"normal","na":false,"name_ko":"문·트렁크·보닛 여닫힘","name_vi":"Đóng mở cửa, cốp, ca-pô","how_ko":"걸림 없이 닫히는지 본다","how_vi":"Đóng mở có bị kẹt không"},
 {"code":"body14","weight":"normal","na":false,"name_ko":"고무 몰딩","name_vi":"Gioăng cao su","how_ko":"찢어짐과 경화를 본다","how_vi":"Xem rách và chai cứng"},
 {"code":"body15","weight":"normal","na":true,"name_ko":"외장 부착물·개조","name_vi":"Phụ kiện, độ xe","how_ko":"추가 장착품의 고정과 적법 여부를 확인한다","how_vi":"Kiểm tra độ chắc và tính hợp lệ của đồ độ"}]},
{"code":"flood","power":"all","name_ko":"침수·부식","name_vi":"Ngập nước và gỉ sét","phrases":[{"code":"p1","ko":"물때 자국","vi":"Vết ngấn nước"},{"code":"p2","ko":"진흙·모래","vi":"Bùn, cát"},{"code":"p3","ko":"부식","vi":"Gỉ sét"},{"code":"p4","ko":"악취","vi":"Mùi hôi"},{"code":"p5","ko":"교체 흔적","vi":"Dấu thay thế"}],"items":[
 {"code":"flood1","weight":"major","na":false,"name_ko":"안전벨트 끝까지 당겨 보기","name_vi":"Kéo hết dây an toàn","how_ko":"끝부분의 물때와 진흙을 본다","how_vi":"Xem vết nước, bùn ở cuối dây"},
 {"code":"flood2","weight":"major","na":false,"name_ko":"카펫 아래","name_vi":"Dưới thảm sàn","how_ko":"카펫을 들어 습기, 진흙, 녹을 본다","how_vi":"Nhấc thảm xem ẩm, bùn, gỉ"},
 {"code":"flood3","weight":"major","na":false,"name_ko":"시트 레일과 볼트","name_vi":"Ray ghế và bu lông","how_ko":"녹과 분해 흔적을 본다","how_vi":"Xem gỉ và dấu tháo"},
 {"code":"flood4","weight":"major","na":false,"name_ko":"퓨즈박스와 배선","name_vi":"Hộp cầu chì và dây điện","how_ko":"커넥터의 부식과 물때를 본다","how_vi":"Xem gỉ và vết nước ở giắc cắm"},
 {"code":"flood5","weight":"major","na":false,"name_ko":"대시보드 아래","name_vi":"Dưới táp-lô","how_ko":"금속 브래킷의 녹과 진흙을 본다","how_vi":"Xem gỉ và bùn ở giá kim loại"},
 {"code":"flood6","weight":"major","na":false,"name_ko":"스페어타이어 자리","name_vi":"Hốc lốp dự phòng","how_ko":"고인 물과 녹을 본다","how_vi":"Xem nước đọng và gỉ"},
 {"code":"flood7","weight":"normal","na":false,"name_ko":"실내 냄새","name_vi":"Mùi trong xe","how_ko":"문을 닫고 곰팡이와 방향제 냄새를 확인한다","how_vi":"Đóng cửa, kiểm tra mùi mốc hoặc mùi thơm che giấu"},
 {"code":"flood8","weight":"normal","na":false,"name_ko":"램프 안쪽 물때","name_vi":"Vết nước trong đèn","how_ko":"전조등과 후미등 안쪽을 본다","how_vi":"Xem bên trong đèn pha và đèn hậu"},
 {"code":"flood9","weight":"major","na":false,"name_ko":"차체 하부 부식","name_vi":"Gỉ sét gầm xe","how_ko":"바닥과 골격의 녹 정도를 본다","how_vi":"Xem mức độ gỉ ở sàn và khung"},
 {"code":"flood10","weight":"normal","na":false,"name_ko":"문·휀더 가장자리 부식","name_vi":"Gỉ mép cửa, mép vè","how_ko":"접힌 끝부분의 부풀음을 본다","how_vi":"Xem phồng rộp ở mép gập"}]},
{"code":"engine","power":"combustion","name_ko":"엔진·냉각","name_vi":"Động cơ và làm mát","phrases":[{"code":"p1","ko":"누유","vi":"Rò dầu"},{"code":"p2","ko":"누수","vi":"Rò nước"},{"code":"p3","ko":"이상 소음","vi":"Tiếng ồn lạ"},{"code":"p4","ko":"진동","vi":"Rung"},{"code":"p5","ko":"마모","vi":"Mòn"},{"code":"p6","ko":"오염","vi":"Bẩn"}],"items":[
 {"code":"engine1","weight":"major","na":false,"name_ko":"엔진 오일 누유","name_vi":"Rò dầu động cơ","how_ko":"커버와 이음새, 차 아래를 본다","how_vi":"Xem nắp máy, mối ghép và gầm"},
 {"code":"engine2","weight":"major","na":false,"name_ko":"엔진 오일 상태","name_vi":"Tình trạng dầu máy","how_ko":"양, 색, 물 섞임을 본다","how_vi":"Xem mức, màu, lẫn nước"},
 {"code":"engine3","weight":"major","na":false,"name_ko":"시동성","name_vi":"Khả năng khởi động","how_ko":"냉간 시동 시간과 소리를 확인한다","how_vi":"Kiểm tra thời gian và tiếng khi nổ máy nguội"},
 {"code":"engine4","weight":"major","na":false,"name_ko":"공회전 안정성","name_vi":"Độ ổn định cầm chừng","how_ko":"회전수 흔들림을 본다","how_vi":"Xem dao động vòng tua"},
 {"code":"engine5","weight":"major","na":false,"name_ko":"엔진 이상 소음","name_vi":"Tiếng ồn động cơ","how_ko":"가속하며 금속음과 타격음을 듣는다","how_vi":"Tăng ga nghe tiếng kim loại, tiếng gõ"},
 {"code":"engine6","weight":"major","na":false,"name_ko":"배기가스 색","name_vi":"Màu khí xả","how_ko":"파란색, 흰색, 검은색 연기를 본다","how_vi":"Xem khói xanh, trắng, đen"},
 {"code":"engine7","weight":"safety","na":false,"name_ko":"연료 누출","name_vi":"Rò nhiên liệu","how_ko":"배관과 연료탱크 주변의 냄새와 젖음을 본다","how_vi":"Kiểm tra mùi và vết ướt quanh ống, bình xăng"},
 {"code":"engine8","weight":"major","na":false,"name_ko":"냉각수 상태","name_vi":"Tình trạng nước làm mát","how_ko":"양, 색, 기름 섞임을 본다","how_vi":"Xem mức, màu, lẫn dầu"},
 {"code":"engine9","weight":"major","na":false,"name_ko":"냉각수 누수","name_vi":"Rò nước làm mát","how_ko":"호스, 라디에이터, 펌프 주변을 본다","how_vi":"Xem ống, két nước, bơm nước"},
 {"code":"engine10","weight":"major","na":false,"name_ko":"엔진 온도","name_vi":"Nhiệt độ động cơ","how_ko":"충분히 예열한 뒤 온도와 팬 작동을 본다","how_vi":"Xem nhiệt độ và quạt sau khi máy nóng"},
 {"code":"engine11","weight":"normal","na":false,"name_ko":"구동 벨트","name_vi":"Dây cu-roa","how_ko":"균열과 장력을 본다","how_vi":"Xem nứt và độ căng"},
 {"code":"engine12","weight":"normal","na":false,"name_ko":"엔진·미션 마운트","name_vi":"Cao su chân máy","how_ko":"진동과 고무 갈라짐을 본다","how_vi":"Xem rung và nứt cao su"},
 {"code":"engine13","weight":"normal","na":false,"name_ko":"흡기 계통과 에어필터","name_vi":"Đường nạp và lọc gió","how_ko":"호스 갈라짐과 필터 오염을 본다","how_vi":"Xem nứt ống và độ bẩn lọc gió"},
 {"code":"engine14","weight":"major","na":true,"name_ko":"터보차저","name_vi":"Turbo tăng áp","how_ko":"부스트, 소음, 오일 누유를 확인한다","how_vi":"Kiểm tra lực tăng áp, tiếng ồn, rò dầu"},
 {"code":"engine15","weight":"normal","na":false,"name_ko":"배기 계통","name_vi":"Hệ thống xả","how_ko":"누기, 부식, 소음을 확인한다","how_vi":"Kiểm tra xì hơi, gỉ, tiếng ồn"}]},
{"code":"drive","power":"combustion","name_ko":"변속·구동","name_vi":"Hộp số và truyền động","phrases":[{"code":"p1","ko":"변속 충격","vi":"Giật khi chuyển số"},{"code":"p2","ko":"미끄러짐","vi":"Trượt"},{"code":"p3","ko":"누유","vi":"Rò dầu"},{"code":"p4","ko":"이상 소음","vi":"Tiếng ồn lạ"},{"code":"p5","ko":"유격","vi":"Rơ"}],"items":[
 {"code":"drive1","weight":"major","na":false,"name_ko":"변속 충격과 지연","name_vi":"Giật và trễ khi vào số","how_ko":"P-R-N-D를 옮기며 충격을 확인한다","how_vi":"Chuyển P-R-N-D, kiểm tra giật"},
 {"code":"drive2","weight":"major","na":false,"name_ko":"주행 중 변속","name_vi":"Chuyển số khi chạy","how_ko":"가속과 감속 때 변속을 확인한다","how_vi":"Kiểm tra sang số khi tăng, giảm tốc"},
 {"code":"drive3","weight":"major","na":false,"name_ko":"변속기 누유","name_vi":"Rò dầu hộp số","how_ko":"케이스와 이음새를 본다","how_vi":"Xem vỏ và mối ghép"},
 {"code":"drive4","weight":"normal","na":true,"name_ko":"변속기 오일 상태","name_vi":"Dầu hộp số","how_ko":"확인할 수 있는 차에서 색과 냄새를 본다","how_vi":"Xem màu và mùi nếu xe cho phép kiểm tra"},
 {"code":"drive5","weight":"major","na":true,"name_ko":"클러치","name_vi":"Bộ ly hợp","how_ko":"수동변속기의 미끄러짐과 페달 높이를 본다","how_vi":"Xe số sàn: kiểm tra trượt và độ cao bàn đạp"},
 {"code":"drive6","weight":"major","na":false,"name_ko":"드라이브 샤프트·등속조인트","name_vi":"Trục láp và khớp CV","how_ko":"부트 찢어짐과 회전 소음을 본다","how_vi":"Xem rách chụp cao su và tiếng khi đánh lái"},
 {"code":"drive7","weight":"major","na":true,"name_ko":"프로펠러 샤프트","name_vi":"Trục các-đăng","how_ko":"유격과 진동을 확인한다","how_vi":"Kiểm tra độ rơ và rung"},
 {"code":"drive8","weight":"major","na":true,"name_ko":"디퍼렌셜","name_vi":"Vi sai","how_ko":"누유와 소음을 확인한다","how_vi":"Kiểm tra rò dầu và tiếng ồn"},
 {"code":"drive9","weight":"major","na":true,"name_ko":"사륜구동 전환","name_vi":"Chuyển chế độ hai cầu","how_ko":"전환과 경고등을 확인한다","how_vi":"Kiểm tra chuyển cầu và đèn báo"},
 {"code":"drive10","weight":"major","na":false,"name_ko":"스캐너 변속기 고장 코드","name_vi":"Mã lỗi hộp số","how_ko":"진단기로 고장 코드를 읽는다","how_vi":"Đọc mã lỗi bằng máy chẩn đoán"}]},
{"code":"ev","power":"ev","name_ko":"배터리·충전·구동모터","name_vi":"Pin, sạc và động cơ điện","phrases":[{"code":"p1","ko":"충전 안 됨","vi":"Không sạc được"},{"code":"p2","ko":"배터리 성능 저하","vi":"Pin suy giảm"},{"code":"p3","ko":"경고등 점등","vi":"Đèn báo sáng"},{"code":"p4","ko":"이상 소음","vi":"Tiếng ồn lạ"},{"code":"p5","ko":"손상·긁힘","vi":"Hư hỏng, trầy"},{"code":"p6","ko":"누수","vi":"Rò nước làm mát"}],"items":[
 {"code":"ev1","weight":"major","na":false,"name_ko":"배터리 건강도(SOH)","name_vi":"Độ khỏe của pin (SOH)","how_ko":"진단기나 차량 화면에서 수치를 읽는다","how_vi":"Đọc chỉ số bằng máy chẩn đoán hoặc màn hình xe"},
 {"code":"ev2","weight":"major","na":false,"name_ko":"완충 시 주행 가능 거리","name_vi":"Quãng đường khi sạc đầy","how_ko":"표시 거리와 제조사 수치를 비교한다","how_vi":"So quãng đường hiển thị với công bố của hãng"},
 {"code":"ev3","weight":"major","na":false,"name_ko":"셀 전압 편차","name_vi":"Chênh lệch điện áp cell","how_ko":"진단기로 최대·최소 차이를 확인한다","how_vi":"Đọc chênh lệch cao nhất, thấp nhất bằng máy chẩn đoán"},
 {"code":"ev4","weight":"safety","na":false,"name_ko":"배터리 팩 하부 손상","name_vi":"Hư hỏng đáy khối pin","how_ko":"차 아래에서 눌림, 긁힘, 갈라짐을 본다","how_vi":"Xem móp, trầy, nứt từ dưới gầm"},
 {"code":"ev5","weight":"safety","na":false,"name_ko":"고전압 절연 경고","name_vi":"Cảnh báo cách điện cao áp","how_ko":"진단기와 계기판의 절연 경고를 확인한다","how_vi":"Kiểm tra cảnh báo cách điện trên máy chẩn đoán và đồng hồ"},
 {"code":"ev6","weight":"major","na":false,"name_ko":"배터리 냉각 계통","name_vi":"Hệ thống làm mát pin","how_ko":"냉각수 양과 누수를 본다","how_vi":"Xem mức nước và rò rỉ"},
 {"code":"ev7","weight":"major","na":false,"name_ko":"배터리 온도","name_vi":"Nhiệt độ pin","how_ko":"주행 전후 온도를 확인한다","how_vi":"Kiểm tra nhiệt độ trước và sau khi chạy"},
 {"code":"ev8","weight":"major","na":false,"name_ko":"배터리 보증·소유 조건","name_vi":"Bảo hành, sở hữu hoặc thuê pin","how_ko":"배터리 구독 여부와 보증 기간을 서류로 확인한다","how_vi":"Kiểm tra giấy tờ thuê pin và thời hạn bảo hành"},
 {"code":"ev9","weight":"major","na":false,"name_ko":"완속 충전","name_vi":"Sạc chậm (AC)","how_ko":"연결해 충전이 시작되는지 본다","how_vi":"Cắm sạc và xem có bắt đầu sạc không"},
 {"code":"ev10","weight":"major","na":false,"name_ko":"급속 충전","name_vi":"Sạc nhanh (DC)","how_ko":"가능한 곳에서 충전 시작을 확인한다","how_vi":"Thử sạc nhanh nếu có trụ"},
 {"code":"ev11","weight":"normal","na":false,"name_ko":"충전구와 잠금장치","name_vi":"Cổng sạc và khóa","how_ko":"핀 손상, 이물질, 잠금을 본다","how_vi":"Xem hỏng chân cắm, dị vật, khóa"},
 {"code":"ev12","weight":"normal","na":true,"name_ko":"휴대용 충전기","name_vi":"Bộ sạc di động","how_ko":"구성품과 작동을 확인한다","how_vi":"Kiểm tra đủ bộ và hoạt động"},
 {"code":"ev13","weight":"safety","na":false,"name_ko":"고전압 배선과 커넥터","name_vi":"Dây và giắc cao áp","how_ko":"피복 손상과 임의 수리 흔적을 눈으로 본다","how_vi":"Quan sát vỏ dây hỏng và dấu tự sửa"},
 {"code":"ev14","weight":"major","na":false,"name_ko":"구동모터 소음","name_vi":"Tiếng ồn động cơ điện","how_ko":"가속과 감속 때 소리를 듣는다","how_vi":"Nghe khi tăng và giảm tốc"},
 {"code":"ev15","weight":"major","na":false,"name_ko":"구동모터 출력","name_vi":"Công suất động cơ","how_ko":"가속 반응과 출력 제한을 확인한다","how_vi":"Kiểm tra phản ứng ga và giới hạn công suất"},
 {"code":"ev16","weight":"major","na":false,"name_ko":"감속기","name_vi":"Hộp giảm tốc","how_ko":"소음과 누유를 확인한다","how_vi":"Kiểm tra tiếng ồn và rò dầu"},
 {"code":"ev17","weight":"major","na":false,"name_ko":"인버터·전력 변환 장치","name_vi":"Bộ biến tần","how_ko":"경고와 냉각 상태를 확인한다","how_vi":"Kiểm tra cảnh báo và làm mát"},
 {"code":"ev18","weight":"major","na":false,"name_ko":"온보드 충전기","name_vi":"Bộ sạc trên xe (OBC)","how_ko":"충전 속도와 고장 코드를 확인한다","how_vi":"Kiểm tra tốc độ sạc và mã lỗi"},
 {"code":"ev19","weight":"major","na":false,"name_ko":"회생제동","name_vi":"Phanh tái sinh","how_ko":"단계별 감속 차이를 확인한다","how_vi":"Kiểm tra độ giảm tốc từng mức"},
 {"code":"ev20","weight":"major","na":false,"name_ko":"드라이브 샤프트","name_vi":"Trục truyền động","how_ko":"부트 찢어짐과 회전 소음을 본다","how_vi":"Xem rách chụp cao su và tiếng khi đánh lái"},
 {"code":"ev21","weight":"normal","na":false,"name_ko":"모터 마운트","name_vi":"Cao su chân động cơ","how_ko":"진동과 갈라짐을 본다","how_vi":"Xem rung và nứt"},
 {"code":"ev22","weight":"major","na":false,"name_ko":"저전압(12V) 배터리와 변환기","name_vi":"Ắc quy 12V và bộ chuyển đổi","how_ko":"전압과 충전 상태를 잰다","how_vi":"Đo điện áp và tình trạng sạc"},
 {"code":"ev23","weight":"normal","na":false,"name_ko":"주행 모드 전환","name_vi":"Chuyển chế độ lái","how_ko":"모드별 반응을 확인한다","how_vi":"Kiểm tra phản ứng từng chế độ"},
 {"code":"ev24","weight":"major","na":false,"name_ko":"고전압 계통 고장 코드","name_vi":"Mã lỗi hệ thống cao áp","how_ko":"진단기로 고장 코드를 읽는다","how_vi":"Đọc mã lỗi bằng máy chẩn đoán"},
 {"code":"ev25","weight":"normal","na":false,"name_ko":"소프트웨어·리콜 이력","name_vi":"Phần mềm và triệu hồi","how_ko":"업데이트와 리콜 조치를 확인한다","how_vi":"Kiểm tra cập nhật và việc xử lý triệu hồi"}]},
{"code":"hybrid","power":"hybrid","name_ko":"하이브리드 배터리","name_vi":"Pin hybrid","phrases":[{"code":"p1","ko":"배터리 성능 저하","vi":"Pin suy giảm"},{"code":"p2","ko":"경고등 점등","vi":"Đèn báo sáng"},{"code":"p3","ko":"냉각 불량","vi":"Làm mát kém"}],"items":[
 {"code":"hybrid1","weight":"major","na":false,"name_ko":"고전압 배터리 건강도","name_vi":"Độ khỏe của pin cao áp","how_ko":"진단기로 블록별 상태를 읽는다","how_vi":"Đọc tình trạng từng khối bằng máy chẩn đoán"},
 {"code":"hybrid2","weight":"safety","na":false,"name_ko":"고전압 절연 경고","name_vi":"Cảnh báo cách điện cao áp","how_ko":"진단기와 계기판의 경고를 확인한다","how_vi":"Kiểm tra cảnh báo trên máy chẩn đoán và đồng hồ"},
 {"code":"hybrid3","weight":"normal","na":false,"name_ko":"배터리 냉각 팬과 필터","name_vi":"Quạt và lọc làm mát pin","how_ko":"먼지 막힘과 소음을 확인한다","how_vi":"Kiểm tra bụi tắc và tiếng ồn"},
 {"code":"hybrid4","weight":"major","na":false,"name_ko":"모터·엔진 전환","name_vi":"Chuyển giữa điện và xăng","how_ko":"저속 전기 주행과 전환 충격을 확인한다","how_vi":"Kiểm tra chạy điện ở tốc độ thấp và giật khi chuyển"},
 {"code":"hybrid5","weight":"major","na":false,"name_ko":"하이브리드 고장 코드","name_vi":"Mã lỗi hybrid","how_ko":"진단기로 고장 코드를 읽는다","how_vi":"Đọc mã lỗi bằng máy chẩn đoán"}]},
{"code":"under","power":"all","name_ko":"하체·서스펜션","name_vi":"Gầm và hệ thống treo","phrases":[{"code":"p1","ko":"마모","vi":"Mòn"},{"code":"p2","ko":"유격","vi":"Rơ"},{"code":"p3","ko":"누유","vi":"Rò dầu"},{"code":"p4","ko":"이상 소음","vi":"Tiếng ồn lạ"},{"code":"p5","ko":"부트 찢어짐","vi":"Rách chụp cao su"}],"items":[
 {"code":"under1","weight":"safety","na":false,"name_ko":"조향 유격과 타이로드","name_vi":"Độ rơ lái và rô-tuyn lái","how_ko":"바퀴를 잡고 흔들어 유격을 확인한다","how_vi":"Lắc bánh xe để kiểm tra độ rơ"},
 {"code":"under2","weight":"safety","na":false,"name_ko":"볼조인트와 로어암","name_vi":"Rô-tuyn trụ và càng A","how_ko":"유격과 부트 상태를 본다","how_vi":"Xem độ rơ và chụp cao su"},
 {"code":"under3","weight":"major","na":false,"name_ko":"앞 쇼크업소버","name_vi":"Giảm xóc trước","how_ko":"누유와 반동을 확인한다","how_vi":"Kiểm tra rò dầu và độ nảy"},
 {"code":"under4","weight":"major","na":false,"name_ko":"뒤 쇼크업소버","name_vi":"Giảm xóc sau","how_ko":"누유와 반동을 확인한다","how_vi":"Kiểm tra rò dầu và độ nảy"},
 {"code":"under5","weight":"major","na":false,"name_ko":"스프링","name_vi":"Lò xo","how_ko":"부러짐과 차 높이 차이를 본다","how_vi":"Xem gãy và chênh chiều cao xe"},
 {"code":"under6","weight":"normal","na":false,"name_ko":"스태빌라이저 링크·부싱","name_vi":"Thanh cân bằng và cao su","how_ko":"소음과 고무 갈라짐을 본다","how_vi":"Xem tiếng ồn và nứt cao su"},
 {"code":"under7","weight":"major","na":false,"name_ko":"휠 베어링","name_vi":"Bạc đạn bánh xe","how_ko":"바퀴를 돌려 소음과 유격을 확인한다","how_vi":"Quay bánh, kiểm tra tiếng ồn và độ rơ"},
 {"code":"under8","weight":"major","na":false,"name_ko":"조향 기어와 파워스티어링","name_vi":"Thước lái và trợ lực","how_ko":"누유, 소음, 무거움을 확인한다","how_vi":"Kiểm tra rò dầu, tiếng ồn, nặng lái"},
 {"code":"under9","weight":"major","na":false,"name_ko":"서브프레임","name_vi":"Khung phụ","how_ko":"변형, 부식, 볼트를 본다","how_vi":"Xem biến dạng, gỉ, bu lông"},
 {"code":"under10","weight":"normal","na":false,"name_ko":"하부 커버와 충격 흔적","name_vi":"Tấm che gầm và vết va đập","how_ko":"긁힘과 빠진 부품을 본다","how_vi":"Xem vết trầy và chi tiết thiếu"}]},
{"code":"brake","power":"all","name_ko":"타이어·브레이크","name_vi":"Lốp và phanh","phrases":[{"code":"p1","ko":"마모","vi":"Mòn"},{"code":"p2","ko":"편마모","vi":"Mòn lệch"},{"code":"p3","ko":"균열","vi":"Nứt"},{"code":"p4","ko":"누유","vi":"Rò dầu"},{"code":"p5","ko":"떨림·소음","vi":"Rung, tiếng ồn"},{"code":"p6","ko":"교체 필요","vi":"Cần thay"}],"items":[
 {"code":"brake1","weight":"safety","na":false,"name_ko":"앞 타이어","name_vi":"Lốp trước","how_ko":"홈 깊이, 균열, 혹을 확인한다","how_vi":"Kiểm tra độ sâu gai, nứt, phồng"},
 {"code":"brake2","weight":"safety","na":false,"name_ko":"뒤 타이어","name_vi":"Lốp sau","how_ko":"홈 깊이, 균열, 혹을 확인한다","how_vi":"Kiểm tra độ sâu gai, nứt, phồng"},
 {"code":"brake3","weight":"normal","na":false,"name_ko":"타이어 제조 시기와 규격","name_vi":"Năm sản xuất, kích cỡ lốp","how_ko":"네 바퀴의 DOT 번호와 규격을 비교한다","how_vi":"So mã DOT và kích cỡ bốn bánh"},
 {"code":"brake4","weight":"normal","na":false,"name_ko":"휠","name_vi":"Mâm xe","how_ko":"휨, 균열, 긁힘을 본다","how_vi":"Xem cong, nứt, trầy"},
 {"code":"brake5","weight":"normal","na":true,"name_ko":"스페어타이어·수리 키트","name_vi":"Lốp dự phòng, bộ vá","how_ko":"상태와 공구를 확인한다","how_vi":"Kiểm tra tình trạng và dụng cụ"},
 {"code":"brake6","weight":"safety","na":false,"name_ko":"앞 브레이크 패드·디스크","name_vi":"Má và đĩa phanh trước","how_ko":"남은 두께와 홈을 본다","how_vi":"Xem độ dày còn lại và rãnh"},
 {"code":"brake7","weight":"safety","na":false,"name_ko":"뒤 브레이크","name_vi":"Phanh sau","how_ko":"패드나 라이닝 두께를 본다","how_vi":"Xem độ dày má phanh"},
 {"code":"brake8","weight":"safety","na":false,"name_ko":"브레이크액과 배관 누유","name_vi":"Dầu phanh và rò rỉ","how_ko":"액 높이와 배관의 젖음을 본다","how_vi":"Xem mức dầu và vết ướt trên ống"},
 {"code":"brake9","weight":"safety","na":false,"name_ko":"제동력과 쏠림","name_vi":"Lực phanh và lệch hướng","how_ko":"안전한 곳에서 제동해 본다","how_vi":"Phanh thử ở nơi an toàn"},
 {"code":"brake10","weight":"major","na":false,"name_ko":"주차 브레이크","name_vi":"Phanh tay","how_ko":"경사에서 밀림을 확인한다","how_vi":"Kiểm tra trôi xe trên dốc"}]},
{"code":"elec","power":"all","name_ko":"전기·전자","name_vi":"Điện và điện tử","phrases":[{"code":"p1","ko":"작동 안 함","vi":"Không hoạt động"},{"code":"p2","ko":"간헐적으로 작동","vi":"Lúc được lúc không"},{"code":"p3","ko":"경고등 점등","vi":"Đèn báo sáng"},{"code":"p4","ko":"고장 코드 있음","vi":"Có mã lỗi"},{"code":"p5","ko":"임의 배선","vi":"Dây điện tự chế"}],"items":[
 {"code":"elec1","weight":"safety","na":false,"name_ko":"에어백 경고등과 장치","name_vi":"Đèn báo và hệ thống túi khí","how_ko":"시동 때 점등 후 꺼지는지, 고장 코드를 확인한다","how_vi":"Xem đèn sáng rồi tắt khi khởi động và mã lỗi"},
 {"code":"elec2","weight":"safety","na":false,"name_ko":"ABS·자세제어 경고등","name_vi":"Đèn báo ABS, cân bằng","how_ko":"점등 상태와 고장 코드를 확인한다","how_vi":"Xem đèn báo và mã lỗi"},
 {"code":"elec3","weight":"major","na":false,"name_ko":"계기판 경고등","name_vi":"Đèn báo trên đồng hồ","how_ko":"남아 있는 경고등을 확인한다","how_vi":"Kiểm tra đèn báo còn sáng"},
 {"code":"elec4","weight":"major","na":false,"name_ko":"전체 고장 코드","name_vi":"Mã lỗi toàn xe","how_ko":"진단기로 모든 장치를 읽는다","how_vi":"Quét toàn bộ hệ thống bằng máy chẩn đoán"},
 {"code":"elec5","weight":"major","na":false,"name_ko":"배터리(12V) 전압","name_vi":"Điện áp ắc quy 12V","how_ko":"시동 전 전압을 잰다","how_vi":"Đo điện áp trước khi nổ máy"},
 {"code":"elec6","weight":"major","na":false,"name_ko":"충전 전압","name_vi":"Điện áp sạc","how_ko":"작동 중 전압을 잰다","how_vi":"Đo điện áp khi xe hoạt động"},
 {"code":"elec7","weight":"major","na":false,"name_ko":"전조등·안개등 작동","name_vi":"Hoạt động đèn pha, sương mù","how_ko":"상향, 하향, 안개등을 켜 본다","how_vi":"Bật đèn chiếu xa, gần, sương mù"},
 {"code":"elec8","weight":"major","na":false,"name_ko":"브레이크등·방향지시등","name_vi":"Đèn phanh, xi nhan","how_ko":"모든 등을 켜 본다","how_vi":"Bật kiểm tra tất cả đèn"},
 {"code":"elec9","weight":"normal","na":false,"name_ko":"와이퍼와 워셔","name_vi":"Gạt mưa và nước rửa kính","how_ko":"작동과 닦임을 확인한다","how_vi":"Kiểm tra hoạt động và độ sạch"},
 {"code":"elec10","weight":"normal","na":false,"name_ko":"경음기","name_vi":"Còi xe","how_ko":"소리를 확인한다","how_vi":"Kiểm tra tiếng còi"},
 {"code":"elec11","weight":"normal","na":true,"name_ko":"카메라와 주차 센서","name_vi":"Camera và cảm biến đỗ xe","how_ko":"화면과 경고음을 확인한다","how_vi":"Kiểm tra hình ảnh và tiếng báo"},
 {"code":"elec12","weight":"normal","na":true,"name_ko":"운전자 보조 장치","name_vi":"Hỗ trợ lái (ADAS)","how_ko":"경고등과 기본 작동을 확인한다","how_vi":"Kiểm tra đèn báo và hoạt động cơ bản"}]},
{"code":"cabin","power":"all","name_ko":"실내·편의","name_vi":"Nội thất và tiện nghi","phrases":[{"code":"p1","ko":"작동 안 함","vi":"Không hoạt động"},{"code":"p2","ko":"찢어짐·파손","vi":"Rách, vỡ"},{"code":"p3","ko":"심한 마모","vi":"Mòn nhiều"},{"code":"p4","ko":"이상 소음","vi":"Tiếng ồn lạ"},{"code":"p5","ko":"냉방 약함","vi":"Máy lạnh yếu"}],"items":[
 {"code":"cabin1","weight":"safety","na":false,"name_ko":"안전벨트 잠김","name_vi":"Khóa dây an toàn","how_ko":"모든 좌석의 잠김과 되감김을 확인한다","how_vi":"Kiểm tra khóa và cuốn dây mọi ghế"},
 {"code":"cabin2","weight":"major","na":false,"name_ko":"에어컨 냉방","name_vi":"Làm lạnh điều hòa","how_ko":"송풍구 온도와 압축기 소리를 확인한다","how_vi":"Kiểm tra nhiệt độ cửa gió và tiếng lốc lạnh"},
 {"code":"cabin3","weight":"normal","na":false,"name_ko":"송풍과 풍향 조절","name_vi":"Quạt gió và hướng gió","how_ko":"단계와 방향을 바꿔 본다","how_vi":"Thử các mức và hướng gió"},
 {"code":"cabin4","weight":"normal","na":false,"name_ko":"창문","name_vi":"Cửa kính điện","how_ko":"모든 창문을 끝까지 여닫는다","how_vi":"Lên xuống hết tất cả cửa kính"},
 {"code":"cabin5","weight":"normal","na":false,"name_ko":"중앙 잠금과 스마트키","name_vi":"Khóa trung tâm và chìa thông minh","how_ko":"키와 버튼으로 잠가 본다","how_vi":"Khóa bằng chìa và nút bấm"},
 {"code":"cabin6","weight":"normal","na":false,"name_ko":"시트 조절과 상태","name_vi":"Ghế và chỉnh ghế","how_ko":"움직임과 찢어짐을 확인한다","how_vi":"Kiểm tra chuyển động và vết rách"},
 {"code":"cabin7","weight":"normal","na":false,"name_ko":"오디오와 화면","name_vi":"Âm thanh và màn hình","how_ko":"소리, 터치, 연결을 확인한다","how_vi":"Kiểm tra âm thanh, cảm ứng, kết nối"},
 {"code":"cabin8","weight":"normal","na":true,"name_ko":"선루프","name_vi":"Cửa sổ trời","how_ko":"여닫힘과 누수 흔적을 확인한다","how_vi":"Kiểm tra đóng mở và vết dột"},
 {"code":"cabin9","weight":"normal","na":false,"name_ko":"사이드미러 조절","name_vi":"Chỉnh gương chiếu hậu","how_ko":"각도 조절과 접힘을 확인한다","how_vi":"Kiểm tra chỉnh góc và gập gương"},
 {"code":"cabin10","weight":"normal","na":false,"name_ko":"내장재와 천장","name_vi":"Ốp nội thất và trần xe","how_ko":"파손, 처짐, 얼룩을 본다","how_vi":"Xem hỏng, xệ, ố"}]},
{"code":"road","power":"all","name_ko":"시운전","name_vi":"Lái thử","phrases":[{"code":"p1","ko":"쏠림","vi":"Lệch hướng"},{"code":"p2","ko":"진동","vi":"Rung"},{"code":"p3","ko":"이상 소음","vi":"Tiếng ồn lạ"},{"code":"p4","ko":"가속 불량","vi":"Tăng tốc kém"},{"code":"p5","ko":"시운전 거부","vi":"Không cho lái thử"}],"items":[
 {"code":"road1","weight":"major","na":false,"name_ko":"출발과 가속","name_vi":"Khởi hành và tăng tốc","how_ko":"멈칫거림과 힘을 확인한다","how_vi":"Kiểm tra độ ì và sức kéo"},
 {"code":"road2","weight":"safety","na":false,"name_ko":"직진성과 조향","name_vi":"Đi thẳng và đánh lái","how_ko":"평지에서 쏠림과 핸들 떨림을 확인한다","how_vi":"Kiểm tra lệch lái và rung vô lăng trên đường bằng"},
 {"code":"road3","weight":"major","na":false,"name_ko":"주행 중 소음과 진동","name_vi":"Tiếng ồn và rung khi chạy","how_ko":"속도별 소음과 진동을 확인한다","how_vi":"Kiểm tra tiếng ồn, rung theo tốc độ"},
 {"code":"road4","weight":"major","na":false,"name_ko":"요철 통과","name_vi":"Đi qua gờ giảm tốc","how_ko":"하체 소음과 충격을 확인한다","how_vi":"Nghe tiếng gầm và độ xóc"},
 {"code":"road5","weight":"major","na":false,"name_ko":"주행 후 재점검","name_vi":"Kiểm tra lại sau khi chạy","how_ko":"누유, 냄새, 경고등을 다시 본다","how_vi":"Xem lại rò rỉ, mùi, đèn báo"}]}
]}$json$);
