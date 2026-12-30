-- 잘로로 가입한 전문가가 적은 연락처. 인증하지 않은 번호라 로그인에 쓰는 users.phone과 따로 두고, 고객과 관리자가 연락할 때만 쓴다
ALTER TABLE users ADD COLUMN contact_phone text;
