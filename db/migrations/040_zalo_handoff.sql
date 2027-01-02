-- iPhone 홈 화면 앱의 잘로 로그인. Safari에서 잘로를 확인하고, 화면에 보인 6자리 번호를 앱에 적으면 앱이 로그인한다.
-- id는 앱만 아는 비밀값의 해시다. 번호와 비밀값이 모두 맞아야 쓸 수 있고, 한 번 쓰면 지운다
CREATE TABLE zalo_handoffs (
  id text PRIMARY KEY, code_hash text NOT NULL, zalo_id text NOT NULL, name text NOT NULL,
  tries int NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL
);
