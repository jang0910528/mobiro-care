-- 웹사이트 방문 한 번에 한 줄. 누구인지 알 수 있는 값(회원, 접속 주소)은 남기지 않는다
CREATE TABLE check_visits (
  id uuid PRIMARY KEY, visitor uuid NOT NULL, area text NOT NULL CHECK (area IN ('customer','expert')),
  at timestamptz NOT NULL DEFAULT now(), last_at timestamptz NOT NULL DEFAULT now(),
  country text, region text, city text,
  source text NOT NULL, campaign text, landing text NOT NULL, pages jsonb NOT NULL DEFAULT '{}', views int NOT NULL DEFAULT 1, seconds int NOT NULL DEFAULT 0,
  device text NOT NULL, lang text NOT NULL
);
CREATE INDEX ON check_visits (at);
CREATE INDEX ON check_visits (visitor, at);
