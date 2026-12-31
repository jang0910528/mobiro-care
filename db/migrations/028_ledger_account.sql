-- 입금받은 우리 계좌. 등록할 때 고객에게 안내한 회사 계좌로 채우고 담당자가 고칠 수 있다. 전에 등록한 입금은 비어 있다
ALTER TABLE check_ledger ADD COLUMN to_account text NOT NULL DEFAULT '';
