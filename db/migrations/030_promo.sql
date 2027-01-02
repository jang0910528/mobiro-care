-- 오픈 기념 할인. price는 할인하는 동안 받는 금액, regular_price는 할인이 끝나면 받는 정상가다
ALTER TABLE check_classes ADD COLUMN regular_price bigint CHECK (regular_price > 0);
UPDATE check_classes SET regular_price = price + 200000 WHERE price IS NOT NULL;
-- 예약할 때 보인 정상가. 할인 없이 예약했으면 비어 있다
ALTER TABLE check_bookings ADD COLUMN price_regular bigint CHECK (price_regular > 0);
-- 종료일(check_promo_until)이 비어 있으면 끌 때까지 이어진다
INSERT INTO settings (key, value) VALUES ('check_promo_on', 'true'), ('check_promo_until', 'null') ON CONFLICT (key) DO NOTHING;
