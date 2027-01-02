-- 전문가 신청 기준을 정비 경력 5년에서 3년으로 낮춘다
ALTER TABLE check_experts DROP CONSTRAINT check_experts_career_years_check, ADD CONSTRAINT check_experts_career_years_check CHECK (career_years BETWEEN 3 AND 70);
