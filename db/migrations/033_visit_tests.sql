-- 시험하거나 관리자가 쓰는 기기. 이 기기의 방문은 통계에서 뺀다. 기록은 지우지 않아 되돌릴 수 있다
CREATE TABLE check_visit_tests (visitor uuid PRIMARY KEY, at timestamptz NOT NULL DEFAULT now());
INSERT INTO check_visit_tests (visitor) SELECT DISTINCT visitor FROM check_visits WHERE source IN ('test','setup-test');
