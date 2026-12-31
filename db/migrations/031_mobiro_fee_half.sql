-- 전문가가 내는 모비로 이용료를 50%로(전문가 50, 모비로 50). 대표가 모두 바꾸라고 정한 값이라 지금 값과 관계없이 바꾼다
UPDATE settings SET value='50' WHERE key='check_commission_rate';
-- 이용료율은 예약할 때 고정하므로 이미 받은 예약은 그 요율 그대로 정산한다
