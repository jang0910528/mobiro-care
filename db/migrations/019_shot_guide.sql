-- 촬영 가이드: 8방향과 추가 촬영, 찍지 못한 이유, 결함의 자리와 측정값
-- guide 1은 처음의 사진 10장, 2는 8방향을 포함한 19장. 이미 시작한 검수와 발행한 리포트는 1로 남는다
ALTER TABLE check_inspections ADD COLUMN guide int NOT NULL DEFAULT 1, ADD COLUMN skips jsonb NOT NULL DEFAULT '{}';
ALTER TABLE check_answers ADD COLUMN spots text[] NOT NULL DEFAULT '{}', ADD COLUMN measure text NOT NULL DEFAULT '', ADD COLUMN recheck boolean NOT NULL DEFAULT false;
