-- 모비로에 로그인하고 온 사람이 약관에 동의하고 가입할 때까지 기다리는 자리
CREATE TABLE mobiro_joins (
  ticket_hash text PRIMARY KEY, mobiro_id text NOT NULL, name text NOT NULL, phone text, contact_phone text, country text NOT NULL, expires_at timestamptz NOT NULL
);
