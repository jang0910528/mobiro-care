-- 약관과 개인정보 동의를 고객용(terms, privacy)과 전문가용(pro_terms, pro_privacy)으로 나눈다. 소식 받기는 사람마다 하나라서 함께 쓴다
ALTER TABLE consents DROP CONSTRAINT consents_type_check;
ALTER TABLE consents ADD CONSTRAINT consents_type_check CHECK (type IN ('terms','privacy','marketing','pro_terms','pro_privacy'));
ALTER TABLE check_terms DROP CONSTRAINT check_terms_doc_check;
ALTER TABLE check_terms ADD CONSTRAINT check_terms_doc_check CHECK (doc IN ('terms','privacy','marketing','pro_terms','pro_privacy'));
