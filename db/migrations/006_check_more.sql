-- MOBIRO CHECK 4단계: 공유 링크, 상담 신청, AI 초안과 번역

-- 주소는 id와 서버 비밀값으로 만들어 저장하지 않는다. photos는 고객이 보고 고른 사진이다
CREATE TABLE check_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES check_bookings, edition int NOT NULL, photos uuid[] NOT NULL DEFAULT '{}',
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON check_shares (booking_id);

CREATE TABLE check_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, kinds text[] NOT NULL CHECK (kinds <@ '{loan,insurance}' AND kinds <> '{}'), active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
-- 동의한 문구의 판과 시각을 남긴다. 제휴사에 넘기는 동의는 회사 이름을 보고 따로 받는다
CREATE TABLE check_consults (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES check_bookings, user_id uuid NOT NULL REFERENCES users, kind text NOT NULL CHECK (kind IN ('loan','insurance')),
  call_time text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', consent_version text NOT NULL, consented_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','contacted','forwarded','closed','cancelled')), admin_note text NOT NULL DEFAULT '',
  partner_id uuid REFERENCES check_partners, partner_name text, partner_asked_at timestamptz, partner_answer text CHECK (partner_answer IN ('yes','no')), partner_answered_at timestamptz, partner_consent_version text, share_report boolean NOT NULL DEFAULT false,
  forwarded_at timestamptz, ended_at timestamptz, left_name text, left_phone text, -- 탈퇴한 고객. 제휴사에 삭제를 알릴 때까지만 둔다
  withdraw_told_at timestamptz, purged_at timestamptz, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (forwarded_at IS NULL OR partner_answer = 'yes')
);
CREATE UNIQUE INDEX ON check_consults (booking_id, kind) WHERE status IN ('received','contacted','forwarded');

-- 호출 한 번이 한 줄. 월 한도와 한 판의 초안 횟수를 센다
CREATE TABLE check_ai_uses (
  id bigserial PRIMARY KEY, booking_id uuid NOT NULL REFERENCES check_bookings, edition int NOT NULL, kind text NOT NULL CHECK (kind IN ('draft','translate')), user_id uuid REFERENCES users,
  result text NOT NULL DEFAULT 'started', tokens_in int, tokens_out int, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON check_ai_uses (at);
CREATE INDEX ON check_ai_uses (booking_id);
ALTER TABLE check_inspections ADD COLUMN ai_draft text NOT NULL DEFAULT ''; -- 마지막 초안. 그대로 발행하는지 비교한다
-- 서명된 리포트는 바꾸지 않고 번역을 옆에 둔다
CREATE TABLE check_translations (
  booking_id uuid NOT NULL, edition int NOT NULL, lang text NOT NULL CHECK (lang IN ('ko','vi')), status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','done','failed')), hidden boolean NOT NULL DEFAULT false,
  texts jsonb NOT NULL DEFAULT '{}', dropped int NOT NULL DEFAULT 0, tries int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz,
  PRIMARY KEY (booking_id, edition), FOREIGN KEY (booking_id, edition) REFERENCES check_reports (booking_id, edition)
);
CREATE INDEX ON check_translations (next_at) WHERE status = 'waiting';

INSERT INTO settings VALUES ('check_consult_open','false'),('check_ai_open','false'),('check_ai_monthly','500');
