-- 문제 제기는 고객이 먼저 확인한다. 해결됐다고 하면 끝나고(solved), 아니라고 하면(unsolved_at) 관리자가 정한다
ALTER TABLE check_disputes DROP CONSTRAINT check_disputes_outcome_check, ADD CONSTRAINT check_disputes_outcome_check CHECK (outcome IN ('keep','revise','refund','solved')),
  ADD COLUMN unsolved_at timestamptz, ADD COLUMN unsolved_note text NOT NULL DEFAULT '';
