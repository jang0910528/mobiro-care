-- FILE_STORE=db일 때만 쓴다. 디스크가 남지 않는 서버(시험용 사이트)에서 올린 파일을 보관
CREATE TABLE file_blobs (path text PRIMARY KEY, data bytea NOT NULL, at timestamptz NOT NULL DEFAULT now());
