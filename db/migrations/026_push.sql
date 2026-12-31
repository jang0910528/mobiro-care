-- 휴대폰과 PC에 바로 뜨는 푸시 알림(CHECK). 브라우저가 준 주소와 열쇠를 켠 사람과 로그인에 묶어 둔다
CREATE TABLE push_subs (
  id bigserial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, app text NOT NULL CHECK (app IN ('customer','expert','admin')), lang text NOT NULL CHECK (lang IN ('vi','ko','en')),
  endpoint text NOT NULL UNIQUE, p256dh text NOT NULL, auth text NOT NULL, session_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON push_subs (user_id);
-- 이미 있던 알림은 보낸 것으로 둔다
ALTER TABLE notifications ADD COLUMN pushed_at timestamptz;
UPDATE notifications SET pushed_at=now();
CREATE INDEX ON notifications (id) WHERE pushed_at IS NULL;
