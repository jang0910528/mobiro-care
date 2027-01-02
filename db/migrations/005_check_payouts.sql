-- MOBIRO CHECK 3단계: 전문가 지급 정산

-- 예전에 글로 적은 bank_info는 다시 입력할 때 참고하도록 남겨 둔다
ALTER TABLE check_experts ADD COLUMN bank_bin text, ADD COLUMN bank_account text, ADD COLUMN bank_holder text, ADD COLUMN bank_confirmed_at timestamptz, ADD COLUMN bank_note text NOT NULL DEFAULT '',
  ADD CHECK (num_nonnulls(bank_bin, bank_account, bank_holder) IN (0, 3)), ADD CHECK (bank_confirmed_at IS NULL OR bank_account IS NOT NULL);
-- 관리자가 정한 지급액. 비어 있으면 규칙대로 계산한다
ALTER TABLE check_bookings ADD COLUMN pay_override bigint CHECK (pay_override >= 0), ADD COLUMN pay_reason text NOT NULL DEFAULT '';

CREATE TABLE check_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), expert_id uuid NOT NULL REFERENCES check_experts, gross bigint NOT NULL CHECK (gross > 0),
  offset_amount bigint NOT NULL CHECK (offset_amount >= 0), deduction bigint NOT NULL CHECK (deduction >= 0), deduction_reason text NOT NULL DEFAULT '',
  net bigint NOT NULL GENERATED ALWAYS AS (gross - offset_amount - deduction) STORED CHECK (net >= 0),
  bank jsonb NOT NULL, bank_ref text NOT NULL, note text NOT NULL DEFAULT '', is_test boolean NOT NULL, created_by uuid REFERENCES users, at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz, reversed_by uuid REFERENCES users, reverse_reason text NOT NULL DEFAULT '',
  unreturned boolean NOT NULL DEFAULT false CHECK (NOT unreturned OR reversed_at IS NOT NULL), -- 기록은 되돌렸지만 보낸 돈은 돌아오지 않음
  CHECK ((gross = offset_amount + deduction) = (bank_ref = '')) -- 보낸 돈이 없으면 거래번호도 없다
);
CREATE INDEX ON check_payouts (expert_id, at);
CREATE UNIQUE INDEX ON check_payouts (bank_ref) WHERE (reversed_at IS NULL OR unreturned) AND bank_ref <> '';
CREATE TABLE check_payout_items (
  payout_id uuid NOT NULL REFERENCES check_payouts, booking_id uuid NOT NULL REFERENCES check_bookings, amount bigint NOT NULL CHECK (amount > 0), kept bigint NOT NULL, -- kept는 지급할 때 예약에 남아 있던 돈
  ledger_id bigint REFERENCES check_ledger, released boolean NOT NULL DEFAULT false, PRIMARY KEY (payout_id, booking_id)
);
CREATE UNIQUE INDEX ON check_payout_items (booking_id) WHERE NOT released; -- 한 예약은 살아 있는 지급에 한 번만
-- 다음 지급에서 뺄 금액. 음수는 앞서 적은 차감을 줄이는 기록이다. sent는 은행에서 실제로 나가거나(양수) 돌아온(음수) 돈
CREATE TABLE check_debits (id bigserial PRIMARY KEY, expert_id uuid NOT NULL REFERENCES check_experts, amount bigint NOT NULL CHECK (amount <> 0), reason text NOT NULL, sent boolean NOT NULL, created_by uuid REFERENCES users, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON check_debits (expert_id);

-- 되돌리는 표시만 한 번 할 수 있고, 나머지는 고치거나 지울 수 없다
CREATE FUNCTION check_payouts_locked() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'check_payouts' THEN
    IF OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL AND to_jsonb(NEW) - '{reversed_at,reversed_by,reverse_reason,unreturned,net}'::text[] = to_jsonb(OLD) - '{reversed_at,reversed_by,reverse_reason,unreturned,net}'::text[] THEN RETURN NEW; END IF;
  ELSIF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'check_payout_items' THEN
    IF NOT OLD.released AND NEW.released AND to_jsonb(NEW) - 'released' = to_jsonb(OLD) - 'released' THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION '% is immutable', TG_TABLE_NAME;
END $$;
CREATE TRIGGER check_payouts_locked BEFORE UPDATE OR DELETE ON check_payouts FOR EACH ROW EXECUTE FUNCTION check_payouts_locked();
CREATE TRIGGER check_payout_items_locked BEFORE UPDATE OR DELETE ON check_payout_items FOR EACH ROW EXECUTE FUNCTION check_payouts_locked();
CREATE TRIGGER check_debits_locked BEFORE UPDATE OR DELETE ON check_debits FOR EACH ROW EXECUTE FUNCTION check_payouts_locked();

INSERT INTO settings VALUES ('check_payout_weekday','2');
