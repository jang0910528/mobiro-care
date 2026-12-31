-- 취소되었거나 검수하지 못한 예약에서 담당자가 직접 정한 출장비. 비어 있으면 아직 정하지 않은 것이고 지급하지 않는다
ALTER TABLE check_bookings ADD COLUMN travel_pay bigint CHECK (travel_pay >= 0);
