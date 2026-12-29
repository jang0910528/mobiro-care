-- 전문가 신청: 정비 자격증은 다른 증빙 서류와 나누어 받는다. 신청할 때 꼭 있어야 한다
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('vehicle','quote','shop_photo','shop_doc','product','extra','receipt','review','banner','expert_cert','expert_doc','expert_photo','check_photo','check_dispute'));
