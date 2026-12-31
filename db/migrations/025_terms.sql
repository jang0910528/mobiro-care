-- MOBIRO CHECK의 약관과 동의 문구. 고칠 때마다 한 줄이 늘고, 가장 나중 줄이 지금 쓰는 글이다. 줄이 없으면 앱에 든 기본 글을 쓴다
-- version은 consents.version에 그대로 남아, 누가 어떤 글에 동의했는지 알 수 있다
CREATE TABLE check_terms (
  id bigserial PRIMARY KEY, doc text NOT NULL CHECK (doc IN ('terms','privacy','marketing')), version text NOT NULL,
  texts jsonb NOT NULL, draft boolean NOT NULL DEFAULT true, created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (doc, version)
);
CREATE INDEX ON consents (type, version);
