-- 후기 사진과 고친 시각, 그리고 앱 밖에서 받은 후기를 관리자가 올리는 자리. 그런 후기는 예약과 회원이 없고 manual에 이름, 차, 받은 경로가 있다
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('vehicle','quote','shop_photo','shop_doc','product','extra','receipt','review','banner','expert_cert','expert_doc','expert_photo','check_photo','check_dispute','user_photo','check_3d','check_3d_image','check_review'));
ALTER TABLE check_reviews ADD COLUMN edited_at timestamptz, ADD COLUMN manual jsonb;
ALTER TABLE check_reviews ALTER COLUMN booking_id DROP NOT NULL, ALTER COLUMN user_id DROP NOT NULL, ALTER COLUMN expert_id DROP NOT NULL;
ALTER TABLE check_reviews ADD CONSTRAINT check_reviews_from CHECK ((manual IS NULL AND booking_id IS NOT NULL AND user_id IS NOT NULL AND expert_id IS NOT NULL) OR (manual IS NOT NULL AND booking_id IS NULL AND user_id IS NULL));
