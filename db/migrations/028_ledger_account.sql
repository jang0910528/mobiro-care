-- 입금을 받은 계좌. 앞의 기록은 어느 계좌였는지 적지 않았으므로 비워 둔다
ALTER TABLE check_ledger ADD COLUMN account text NOT NULL DEFAULT '';
