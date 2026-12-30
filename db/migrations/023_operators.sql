-- 운영자 초대 링크. 링크의 열쇠 자체는 남기지 않는다. 운영자마다 마지막 링크 하나만 쓸 수 있다
CREATE TABLE admin_invites (
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL
);
