-- 자동 접속으로 의심되는 방문. auto: 자동으로 움직이는 브라우저, clock: 시계가 세계 표준시, server: 서버 시설의 주소, no: 관리자가 실제 손님이라고 정함
-- 서버 시설이 있는 도시에서 한 화면만 열고 나간 방문은 적지 않고 셀 때 가려낸다(지난 기록에도 맞는다)
ALTER TABLE check_visits ADD COLUMN bot text CHECK (bot IN ('auto','clock','server','no'));
