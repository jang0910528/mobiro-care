-- 전문가 활동 서약서(pro_pledge). 회원 ID, 일시, 버전은 다른 동의처럼 consents에 남는다
ALTER TABLE consents DROP CONSTRAINT consents_type_check;
ALTER TABLE consents ADD CONSTRAINT consents_type_check CHECK (type IN ('terms','privacy','marketing','booking','pro_terms','pro_privacy','pro_pledge','booking_share','booking_refund','booking_scope','booking_travel','pro_profile','pro_share','pro_payout'));
ALTER TABLE check_terms DROP CONSTRAINT check_terms_doc_check;
ALTER TABLE check_terms ADD CONSTRAINT check_terms_doc_check CHECK (doc IN ('terms','privacy','marketing','booking','pro_terms','pro_privacy','pro_pledge','booking_share','booking_refund','booking_scope','booking_travel','pro_profile','pro_share','pro_payout'));
