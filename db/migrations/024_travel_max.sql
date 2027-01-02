-- 전문가가 지역마다 받을 수 있는 출장비의 한도. 이미 잡힌 예약의 금액은 바뀌지 않는다
INSERT INTO settings (key, value) VALUES ('check_travel_max', '200000') ON CONFLICT (key) DO NOTHING;
