-- 회원이 CHECK 앱을 연 기록. 회원의 접속기록이라 누구인지 모르는 방문 통계(check_visits)와 따로 두고 잇지 않는다. 접속 주소와 지역은 남기지 않는다
CREATE TABLE check_access (
  id bigserial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, app text CHECK (app IN ('customer','expert')),
  at timestamptz NOT NULL DEFAULT now(), last_at timestamptz NOT NULL DEFAULT now(), device text, os text
);
CREATE INDEX ON check_access (user_id, at DESC);
CREATE INDEX ON check_access (at);
-- 이 표가 생기기 전의 것은 로그인한 때만 안다. 어느 앱, 무슨 기기였는지는 비워 둔다
INSERT INTO check_access (user_id,at,last_at) SELECT s.user_id,s.created_at,s.created_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.role='customer' AND u.status<>'deleted' AND s.created_at>now()-interval '400 days';
