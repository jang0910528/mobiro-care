-- 쇼룸 공유: 몇 번 열렸는지, 관리자가 닫았는지. 받은 사람이 누구인지는 남기지 않는다
ALTER TABLE check_shares ADD COLUMN views int NOT NULL DEFAULT 0, ADD COLUMN seen_at timestamptz, ADD COLUMN closed_by uuid REFERENCES users;
INSERT INTO settings VALUES ('check_share_open','true'),('check_share_days','7');
