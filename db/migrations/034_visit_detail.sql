-- 세부 인입경로(via: 링크 표시, 광고, 앞 사이트, 앱 안의 브라우저)와 운영체제
ALTER TABLE check_visits ADD COLUMN via text, ADD COLUMN ref text, ADD COLUMN medium text, ADD COLUMN os text;
-- 홈 화면에 설치한 앱이 여는 주소의 표시(pwa)를 다른 경로로 세고 있었다
UPDATE check_visits SET source='app' WHERE source='pwa';
UPDATE check_visits SET via='link' WHERE campaign IS NOT NULL;
