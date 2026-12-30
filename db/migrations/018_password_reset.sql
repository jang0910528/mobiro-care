-- 비밀번호 찾기: 이메일로 보낸 6자리 번호. 번호 자체는 남기지 않는다
CREATE TABLE email_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, email text NOT NULL,
  code_hash text NOT NULL, attempts int NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON email_codes (email, created_at);
