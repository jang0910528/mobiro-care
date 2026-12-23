INSERT INTO countries VALUES
 ('VN','VND','+84','^\+84[35789][0-9]{8}$','Asia/Ho_Chi_Minh','vi',true),
 ('KR','KRW','+82','^\+8210[0-9]{8}$','Asia/Seoul','ko',false);
-- 이용자에게 익숙한 옛 군(quận) 단위의 "서비스 지역"이며 행정구역 코드가 아님
INSERT INTO regions (country,city,name_ko,name_vi,lat,lng,sort) VALUES
 ('VN','HCM','1군','Quận 1',10.7757,106.7004,1),('VN','HCM','3군','Quận 3',10.7844,106.6844,2),
 ('VN','HCM','4군','Quận 4',10.7578,106.7013,3),('VN','HCM','5군','Quận 5',10.7540,106.6634,4),
 ('VN','HCM','7군(푸미흥)','Quận 7 (Phú Mỹ Hưng)',10.7340,106.7216,5),('VN','HCM','10군','Quận 10',10.7746,106.6679,6),
 ('VN','HCM','빈탄','Bình Thạnh',10.8106,106.7091,7),('VN','HCM','떤빈','Tân Bình',10.8015,106.6526,8),
 ('VN','HCM','고밥','Gò Vấp',10.8387,106.6653,9),('VN','HCM','투득(2군·9군)','Thủ Đức (Quận 2, 9)',10.8231,106.7580,10),
 ('VN','HCM','빈떤','Bình Tân',10.7654,106.6040,11),('VN','HCM','12군','Quận 12',10.8672,106.6413,12);
INSERT INTO categories (slug,name_ko,name_vi,icon,mode,interval_km,interval_months,sort) VALUES
 ('oil','엔진오일 교체','Thay dầu động cơ','droplet','instant',5000,6,1),
 ('tire','타이어 교체','Thay lốp','circle-dot','instant',50000,NULL,2),
 ('battery','배터리 교체','Thay ắc quy','battery','instant',NULL,36,3),
 ('aircon','에어컨 정비','Bảo dưỡng điều hòa','snowflake','instant',NULL,12,4),
 ('regular','정기점검','Bảo dưỡng định kỳ','clipboard','instant',10000,12,5),
 ('brake','브레이크 정비','Bảo dưỡng phanh','disc','instant',30000,NULL,6),
 ('repair','자동차 수리','Sửa chữa ô tô','wrench','quote',NULL,NULL,7),
 ('paint','판금·도색','Đồng sơn ô tô','paint','quote',NULL,NULL,8),
 ('wash','자동차 세차','Rửa xe','wash','instant',NULL,NULL,9),
 ('detailing','디테일링','Chăm sóc xe','sparkles','instant',NULL,NULL,10),
 ('tint','선팅','Dán phim cách nhiệt','sun','instant',NULL,NULL,11),
 ('dashcam','블랙박스 설치','Lắp camera hành trình','camera','instant',NULL,NULL,12),
 ('accessory','자동차용품','Phụ kiện ô tô','bag','instant',NULL,NULL,13),
 ('mobile','출장 정비','Sửa chữa lưu động','truck','quote',NULL,NULL,14),
 ('inspection','중고차 구매 전 점검','Kiểm tra xe trước khi mua','search','instant',NULL,NULL,15),
 ('towing','자동차 견인','Cứu hộ ô tô','tow','quote',NULL,NULL,16);
-- 명세서의 제안 범위 중 초기값. 제휴 협의 후 관리자 화면에서 변경
INSERT INTO commission_policies (category_id,rate,note) SELECT NULL::int, 8, '기본(일반 정비 5~10%)'
 UNION ALL SELECT id, 12, '세차·디테일링 10~15%' FROM categories WHERE slug IN ('wash','detailing')
 UNION ALL SELECT id, 7, '타이어·배터리 5~10%' FROM categories WHERE slug IN ('tire','battery')
 UNION ALL SELECT id, 25, '중고차 점검 20~30%' FROM categories WHERE slug = 'inspection';
INSERT INTO settings VALUES
 ('bid_window_minutes','120'),('bid_radius_km','12'),('commission_due_days','14'),('auto_close_hours','72'),
 ('commission_on_discount','false'),('commission_tax_percent','0'),('overdue_visit_hours','3');
