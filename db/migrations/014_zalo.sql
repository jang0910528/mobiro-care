-- Zalo 로그인. Zalo는 전화번호를 주지 않으므로, 처음 한 번은 쓰던 계정이나 새 가입에 연결한다
ALTER TABLE users ADD COLUMN zalo_user_id text UNIQUE;
CREATE TABLE zalo_links (
  ticket_hash text PRIMARY KEY, zalo_id text NOT NULL, name text NOT NULL, expires_at timestamptz NOT NULL
);
