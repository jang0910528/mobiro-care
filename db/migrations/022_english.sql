-- 영어를 쓸 수 있게 한다. 이미 고른 언어는 그대로 둔다
ALTER TABLE users DROP CONSTRAINT users_lang_check, ADD CONSTRAINT users_lang_check CHECK (lang IN ('vi','ko','en'));
ALTER TABLE translations DROP CONSTRAINT translations_lang_check, ADD CONSTRAINT translations_lang_check CHECK (lang IN ('vi','ko','en'));
ALTER TABLE check_inspections DROP CONSTRAINT check_inspections_lang_check, ADD CONSTRAINT check_inspections_lang_check CHECK (lang IN ('vi','ko','en'));
ALTER TABLE check_translations DROP CONSTRAINT check_translations_lang_check, ADD CONSTRAINT check_translations_lang_check CHECK (lang IN ('vi','ko','en'));
