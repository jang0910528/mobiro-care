-- 예약에서 지도 핀을 받지 않는다. 전문가는 주소로 찾아간다. 전에 받은 좌표는 그대로 둔다
ALTER TABLE check_bookings ALTER COLUMN lat DROP NOT NULL, ALTER COLUMN lng DROP NOT NULL;
