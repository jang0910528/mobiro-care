-- 회원 수에서 빼는 테스트 회원. users.is_test는 데모 정리 때 지우는 기준이라 실제로 가입한 사람에게는 쓰지 않는다
CREATE TABLE check_member_tests (user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, at timestamptz NOT NULL DEFAULT now());
-- 이름이 테스트뿐인 회원은 처음부터 뺀다
INSERT INTO check_member_tests (user_id) SELECT id FROM users WHERE role='customer' AND status<>'deleted' AND lower(btrim(name)) ~ '^(테스트|test)[ 0-9]*$';
