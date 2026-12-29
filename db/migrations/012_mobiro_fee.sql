-- 전문가가 내는 모비로 이용료: 25%에서 40%로. 관리자가 이미 다른 값으로 바꿨으면 그대로 둔다
UPDATE settings SET value='40' WHERE key='check_commission_rate' AND value='25';
-- 이용료율은 예약할 때 고정하므로 받은 예약은 바꾸지 않는다. 시험용 예약만, 아직 지급하지 않은 것에 한해 새 요율로 보여 준다
UPDATE check_bookings b SET commission_rate=40 WHERE b.is_test AND b.commission_rate=25
  AND NOT EXISTS (SELECT 1 FROM check_payout_items x WHERE x.booking_id=b.id AND NOT x.released);
