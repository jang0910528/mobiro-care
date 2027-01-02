-- MOBIRO CHECK 1단계. 회원·세션·파일·알림·감사 기록은 Care와 함께 쓴다.
ALTER TABLE regions ADD COLUMN services text[] NOT NULL DEFAULT '{care,check}';
INSERT INTO regions (country,city,name_ko,name_vi,lat,lng,sort,services) VALUES
 ('VN','HN','하노이 호안끼엠','Hà Nội - Hoàn Kiếm',21.0287,105.8524,101,'{check}'),('VN','HN','하노이 바딘','Hà Nội - Ba Đình',21.0341,105.8372,102,'{check}'),
 ('VN','HN','하노이 동다','Hà Nội - Đống Đa',21.0181,105.8297,103,'{check}'),('VN','HN','하노이 하이바쯩','Hà Nội - Hai Bà Trưng',21.0059,105.8575,104,'{check}'),
 ('VN','HN','하노이 꺼우저이','Hà Nội - Cầu Giấy',21.0362,105.7906,105,'{check}'),('VN','HN','하노이 타인쑤언','Hà Nội - Thanh Xuân',20.9936,105.8142,106,'{check}'),
 ('VN','HN','하노이 호앙마이','Hà Nội - Hoàng Mai',20.9746,105.8637,107,'{check}'),('VN','HN','하노이 롱비엔','Hà Nội - Long Biên',21.0549,105.8885,108,'{check}'),
 ('VN','HN','하노이 떠이호','Hà Nội - Tây Hồ',21.0707,105.8188,109,'{check}'),('VN','HN','하노이 남뜨리엠','Hà Nội - Nam Từ Liêm',21.0128,105.7609,110,'{check}'),
 ('VN','HN','하노이 박뜨리엠','Hà Nội - Bắc Từ Liêm',21.0691,105.7573,111,'{check}'),('VN','HN','하노이 하동','Hà Nội - Hà Đông',20.9714,105.7788,112,'{check}');

CREATE TABLE check_classes (code text PRIMARY KEY, name_ko text NOT NULL, name_vi text NOT NULL, price bigint CHECK (price > 0), sort int NOT NULL);
-- 가격은 출시 전에 관리자가 입력한다. 비어 있는 차급은 예약할 수 없다
INSERT INTO check_classes VALUES ('small','소형','Xe nhỏ',NULL,1),('mid','중형','Xe tầm trung',NULL,2),('large','대형','Xe lớn',NULL,3),('premium','고급','Xe sang',NULL,4),('sport','스포츠','Xe thể thao',NULL,5);
CREATE TABLE check_models (
  id serial PRIMARY KEY, make text NOT NULL, model text NOT NULL, class text NOT NULL REFERENCES check_classes, ev boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true, UNIQUE (make, model)
);
-- 초안. 차급은 관리자가 화면에서 고친다
INSERT INTO check_models (make,model,class,ev) VALUES
 ('Toyota','Wigo','small',false),('Toyota','Vios','small',false),('Toyota','Yaris','small',false),('Toyota','Raize','small',false),('Toyota','Corolla Altis','mid',false),('Toyota','Corolla Cross','mid',false),('Toyota','Veloz Cross','mid',false),('Toyota','Innova','mid',false),('Toyota','Camry','large',false),('Toyota','Fortuner','large',false),('Toyota','Hilux','large',false),
 ('Hyundai','Grand i10','small',false),('Hyundai','Accent','small',false),('Hyundai','Creta','mid',false),('Hyundai','Elantra','mid',false),('Hyundai','Tucson','mid',false),('Hyundai','Santa Fe','large',false),
 ('Kia','Morning','small',false),('Kia','Soluto','small',false),('Kia','Sonet','small',false),('Kia','K3','mid',false),('Kia','Seltos','mid',false),('Kia','Sportage','mid',false),('Kia','Sorento','large',false),('Kia','Carnival','large',false),
 ('Mazda','2','small',false),('Mazda','3','mid',false),('Mazda','6','large',false),('Mazda','CX-5','mid',false),('Mazda','CX-8','large',false),
 ('Honda','Brio','small',false),('Honda','City','small',false),('Honda','Civic','mid',false),('Honda','HR-V','mid',false),('Honda','CR-V','mid',false),
 ('Mitsubishi','Attrage','small',false),('Mitsubishi','Xpander','mid',false),('Mitsubishi','Outlander','mid',false),('Mitsubishi','Triton','large',false),
 ('Ford','EcoSport','small',false),('Ford','Territory','mid',false),('Ford','Ranger','large',false),('Ford','Everest','large',false),
 ('Suzuki','Swift','small',false),('Suzuki','XL7','mid',false),('Nissan','Almera','small',false),('Nissan','Navara','large',false),
 ('VinFast','Fadil','small',false),('VinFast','Lux A2.0','large',false),('VinFast','VF 3','small',true),('VinFast','VF 5','small',true),('VinFast','VF e34','mid',true),('VinFast','VF 6','mid',true),('VinFast','VF 8','large',true),('VinFast','VF 9','large',true),
 ('Mercedes-Benz','C-Class','premium',false),('Mercedes-Benz','E-Class','premium',false),('Mercedes-Benz','GLC','premium',false),('BMW','3 Series','premium',false),('BMW','5 Series','premium',false),('BMW','X3','premium',false),('Audi','A4','premium',false),('Lexus','RX','premium',false),
 ('Porsche','911','sport',false),('Porsche','718','sport',false),('Ford','Mustang','sport',false);

CREATE TABLE check_experts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL UNIQUE REFERENCES users,
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','reviewing','needs_info','approved','rejected','suspended')), review_note text,
  intro text NOT NULL, notice text NOT NULL DEFAULT '', career_years int NOT NULL CHECK (career_years BETWEEN 5 AND 70), career text NOT NULL, certificates text NOT NULL DEFAULT '',
  brands text[] NOT NULL DEFAULT '{}', equipment text[] NOT NULL DEFAULT '{}', excluded_classes text[] NOT NULL DEFAULT '{}', ev boolean NOT NULL DEFAULT false,
  not_dealer boolean NOT NULL CHECK (not_dealer), bank_info text NOT NULL DEFAULT '',
  hours jsonb NOT NULL DEFAULT '{"1":["08:00","18:00"],"2":["08:00","18:00"],"3":["08:00","18:00"],"4":["08:00","18:00"],"5":["08:00","18:00"],"6":["08:00","18:00"]}',
  closed_dates date[] NOT NULL DEFAULT '{}', is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz
);
CREATE INDEX ON check_experts (status);
CREATE TABLE check_expert_regions (
  expert_id uuid NOT NULL REFERENCES check_experts, region_id int NOT NULL REFERENCES regions, travel_fee bigint NOT NULL DEFAULT 0 CHECK (travel_fee >= 0), PRIMARY KEY (expert_id, region_id)
);

CREATE TABLE check_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES users, expert_id uuid NOT NULL REFERENCES check_experts,
  vehicle jsonb NOT NULL, listing_url text, region_id int NOT NULL REFERENCES regions, address text NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL,
  seller_name text NOT NULL DEFAULT '', seller_phone text NOT NULL DEFAULT '', mode text NOT NULL CHECK (mode IN ('accompany','proxy')), contract boolean NOT NULL, notes text NOT NULL DEFAULT '',
  slot_start timestamptz NOT NULL, slot_end timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','accepted','confirmed','inspecting','reporting','completed','cancelled','no_show','disputed')),
  price_inspection bigint NOT NULL, price_contract bigint NOT NULL, travel_fee bigint NOT NULL, total bigint NOT NULL CHECK (total = price_inspection + price_contract + travel_fee), commission_rate numeric(5,2) NOT NULL, cancel_fee bigint NOT NULL DEFAULT 0 CHECK (cancel_fee >= 0),
  accept_by timestamptz NOT NULL, pay_by timestamptz, transfer_reported_at timestamptz, accepted_at timestamptz, confirmed_at timestamptz,
  cancelled_by text, cancel_reason text, refund_due bigint NOT NULL DEFAULT 0 CHECK (refund_due >= 0), refund_account text NOT NULL DEFAULT '',
  idempotency_key text NOT NULL, is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, idempotency_key)
);
CREATE INDEX ON check_bookings (expert_id, slot_start);
CREATE INDEX ON check_bookings (status);
CREATE TABLE check_booking_events (
  id bigserial PRIMARY KEY, booking_id uuid NOT NULL REFERENCES check_bookings, from_status text, to_status text NOT NULL,
  actor_id uuid REFERENCES users, actor_role text NOT NULL, note text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON check_booking_events (booking_id);

-- 돈의 기록은 추가만 한다. 정정은 reverses_id로 연결한 반대 금액 기록
CREATE TABLE check_ledger (
  id bigserial PRIMARY KEY, booking_id uuid NOT NULL REFERENCES check_bookings, kind text NOT NULL CHECK (kind IN ('payment','refund','payout')),
  amount bigint NOT NULL CHECK (amount <> 0 AND (amount > 0) = (reverses_id IS NULL)), bank_ref text NOT NULL, reverses_id bigint UNIQUE REFERENCES check_ledger,
  note text NOT NULL DEFAULT '', created_by uuid REFERENCES users, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON check_ledger (booking_id);
CREATE FUNCTION check_ledger_locked() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'check_ledger is append-only'; END $$;
CREATE TRIGGER check_ledger_locked BEFORE UPDATE OR DELETE ON check_ledger FOR EACH ROW EXECUTE FUNCTION check_ledger_locked();
-- 같은 은행 거래를 두 번 등록하지 못하게 한다. 정정하면 번호를 풀어 올바른 예약에 다시 등록할 수 있다
CREATE TABLE check_bank_refs (kind text NOT NULL, bank_ref text NOT NULL, ledger_id bigint NOT NULL REFERENCES check_ledger, PRIMARY KEY (kind, bank_ref));

ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('vehicle','quote','shop_photo','shop_doc','product','extra','receipt','review','banner','expert_doc','expert_photo'));
INSERT INTO settings VALUES ('check_open','false'),('check_commission_rate','25'),('check_cancel_fee','0'),('check_contract_price','null'),('check_bank','null');
