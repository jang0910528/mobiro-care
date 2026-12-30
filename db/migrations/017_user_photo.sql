-- 고객이 마이에서 올리는 자기 사진. 본인과 관리자만 본다
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('vehicle','quote','shop_photo','shop_doc','product','extra','receipt','review','banner','expert_cert','expert_doc','expert_photo','check_photo','check_dispute','user_photo'));
