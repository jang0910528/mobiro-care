-- MOBIRO Care 초기 스키마. 금액은 최소 통화 단위 정수(VND·KRW 모두 소수 없음).
CREATE TABLE countries (
  code text PRIMARY KEY, currency text NOT NULL, dial_code text NOT NULL,
  phone_pattern text NOT NULL, timezone text NOT NULL, default_lang text NOT NULL, active boolean NOT NULL DEFAULT false
);
CREATE TABLE regions (
  id serial PRIMARY KEY, country text NOT NULL REFERENCES countries, city text NOT NULL,
  name_ko text NOT NULL, name_vi text NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL,
  sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text UNIQUE, email text UNIQUE, password_hash text, name text NOT NULL,
  lang text NOT NULL DEFAULT 'vi' CHECK (lang IN ('vi','ko')),
  country text NOT NULL DEFAULT 'VN' REFERENCES countries,
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','shop_owner','shop_staff','inspector','admin','super_admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked','deleted')),
  marketing_consent boolean NOT NULL DEFAULT false,
  mobiro_user_id text UNIQUE, source text, is_test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), last_active_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE TABLE consents (
  id bigserial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, type text NOT NULL CHECK (type IN ('terms','privacy','marketing')),
  version text NOT NULL, granted boolean NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE otp_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text NOT NULL, code_hash text NOT NULL, ip text,
  attempts int NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL, verified_at timestamptz, ticket_hash text, used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON otp_codes (phone, created_at);
CREATE INDEX ON otp_codes (ip, created_at);
CREATE TABLE login_attempts (id bigserial PRIMARY KEY, key text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON login_attempts (key, at);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, elevated_until timestamptz, revoked_at timestamptz
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE categories (
  id serial PRIMARY KEY, slug text UNIQUE NOT NULL, name_ko text NOT NULL, name_vi text NOT NULL, icon text NOT NULL DEFAULT 'wrench',
  mode text NOT NULL CHECK (mode IN ('instant','quote')), interval_km int, interval_months int,
  sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true, deleted_at timestamptz
);

CREATE TABLE shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), country text NOT NULL DEFAULT 'VN' REFERENCES countries,
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','reviewing','needs_info','approved','rejected','suspended')),
  review_note text, name text NOT NULL, biz_no text NOT NULL, representative text NOT NULL, contact_name text NOT NULL,
  phone text NOT NULL, email text, address text NOT NULL, region_id int NOT NULL REFERENCES regions,
  lat double precision NOT NULL, lng double precision NOT NULL,
  kind text NOT NULL DEFAULT 'independent' CHECK (kind IN ('official','independent')),
  ev boolean NOT NULL DEFAULT false, mobile_service boolean NOT NULL DEFAULT false,
  brands text[] NOT NULL DEFAULT '{}', category_ids int[] NOT NULL DEFAULT '{}', equipment text NOT NULL DEFAULT '', mechanics int NOT NULL DEFAULT 1,
  description_ko text NOT NULL DEFAULT '', description_vi text NOT NULL DEFAULT '', warranty text NOT NULL DEFAULT '',
  hours jsonb NOT NULL DEFAULT '{"1":["08:00","18:00"],"2":["08:00","18:00"],"3":["08:00","18:00"],"4":["08:00","18:00"],"5":["08:00","18:00"],"6":["08:00","18:00"]}',
  closed_dates date[] NOT NULL DEFAULT '{}', slot_minutes int NOT NULL DEFAULT 60 CHECK (slot_minutes BETWEEN 15 AND 240),
  slot_capacity int NOT NULL DEFAULT 1 CHECK (slot_capacity BETWEEN 1 AND 50), auto_confirm boolean NOT NULL DEFAULT false,
  bank_info text NOT NULL DEFAULT '', recommended boolean NOT NULL DEFAULT false, verified boolean NOT NULL DEFAULT false,
  restricted boolean NOT NULL DEFAULT false, is_test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz
);
CREATE INDEX ON shops (status, region_id);
CREATE TABLE shop_members (
  shop_id uuid NOT NULL REFERENCES shops, user_id uuid NOT NULL UNIQUE REFERENCES users,
  role text NOT NULL CHECK (role IN ('owner','staff')), PRIMARY KEY (shop_id, user_id)
);

CREATE TABLE files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid REFERENCES users, kind text NOT NULL
    CHECK (kind IN ('vehicle','quote','shop_photo','shop_doc','product','extra','receipt','review','banner')),
  ref_id uuid, mime text NOT NULL, size int NOT NULL, path text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON files (kind, ref_id);

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), shop_id uuid NOT NULL REFERENCES shops, category_id int NOT NULL REFERENCES categories,
  name_ko text NOT NULL, name_vi text NOT NULL, desc_ko text NOT NULL DEFAULT '', desc_vi text NOT NULL DEFAULT '',
  price bigint NOT NULL DEFAULT 0 CHECK (price >= 0), price_type text NOT NULL CHECK (price_type IN ('fixed','from','estimate','quote')),
  promo_price bigint CHECK (promo_price >= 0), promo_from date, promo_to date,
  options jsonb NOT NULL DEFAULT '[]', part_brand text NOT NULL DEFAULT '', duration_min int NOT NULL DEFAULT 60 CHECK (duration_min BETWEEN 10 AND 1440),
  warranty text NOT NULL DEFAULT '', brands text[] NOT NULL DEFAULT '{}', active boolean NOT NULL DEFAULT true, deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON products (shop_id);

CREATE TABLE vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users,
  make text NOT NULL, model text NOT NULL, trim text NOT NULL DEFAULT '', year int NOT NULL, fuel text NOT NULL CHECK (fuel IN ('gasoline','diesel','hybrid','ev','lpg')),
  plate text NOT NULL, mileage int NOT NULL DEFAULT 0 CHECK (mileage >= 0), vin text,
  purchase_date date, last_service_date date, insurance_expiry date, inspection_expiry date, reminders boolean NOT NULL DEFAULT true,
  is_primary boolean NOT NULL DEFAULT false, mobiro_vehicle_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE UNIQUE INDEX one_primary_vehicle ON vehicles (user_id) WHERE is_primary AND deleted_at IS NULL;

CREATE TABLE quote_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, user_id uuid NOT NULL REFERENCES users,
  vehicle_id uuid NOT NULL REFERENCES vehicles, vehicle jsonb NOT NULL, region_id int NOT NULL REFERENCES regions, category_id int NOT NULL REFERENCES categories,
  items text NOT NULL, symptom text NOT NULL DEFAULT '', since text NOT NULL DEFAULT '', desired_date date, mobile boolean NOT NULL DEFAULT false, notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','selected','expired','cancelled')),
  closes_at timestamptz NOT NULL, parent_id uuid REFERENCES quote_requests, idempotency_key text NOT NULL,
  is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, idempotency_key)
);
CREATE INDEX ON quote_requests (status, closes_at);
CREATE TABLE bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES quote_requests, shop_id uuid NOT NULL REFERENCES shops,
  items text NOT NULL, parts bigint NOT NULL CHECK (parts >= 0), labor bigint NOT NULL CHECK (labor >= 0), extra bigint NOT NULL DEFAULT 0 CHECK (extra >= 0),
  total bigint GENERATED ALWAYS AS (parts + labor + extra) STORED,
  part_type text NOT NULL CHECK (part_type IN ('oem','aftermarket','mixed','none')), part_maker text NOT NULL DEFAULT '',
  duration_hours int NOT NULL CHECK (duration_hours > 0), available_from date NOT NULL, warranty text NOT NULL DEFAULT '', comment text NOT NULL DEFAULT '',
  valid_until date NOT NULL, may_change boolean NOT NULL DEFAULT true, status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','selected','not_selected')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (request_id, shop_id)
);
CREATE TABLE bid_revisions (id bigserial PRIMARY KEY, bid_id uuid NOT NULL REFERENCES bids, by_user uuid NOT NULL REFERENCES users, snapshot jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now());

CREATE TABLE commission_policies (
  id serial PRIMARY KEY, country text NOT NULL DEFAULT 'VN' REFERENCES countries, category_id int REFERENCES categories, shop_id uuid REFERENCES shops,
  min_amount bigint NOT NULL DEFAULT 0, rate numeric(5,2) NOT NULL CHECK (rate BETWEEN 0 AND 100), note text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz, ended_by uuid REFERENCES users
);
-- 같은 적용 대상·구간에는 유효 정책이 하나만 존재
CREATE UNIQUE INDEX one_live_policy ON commission_policies (country, COALESCE(category_id,0), COALESCE(shop_id,'00000000-0000-0000-0000-000000000000'), min_amount) WHERE ended_at IS NULL;

CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL, kind text NOT NULL CHECK (kind IN ('instant','quote')),
  user_id uuid NOT NULL REFERENCES users, shop_id uuid NOT NULL REFERENCES shops, vehicle_id uuid NOT NULL REFERENCES vehicles, vehicle jsonb NOT NULL,
  category_id int NOT NULL REFERENCES categories, product_id uuid REFERENCES products, request_id uuid REFERENCES quote_requests, bid_id uuid UNIQUE REFERENCES bids,
  title_ko text NOT NULL, title_vi text NOT NULL, options jsonb NOT NULL DEFAULT '[]', notes text NOT NULL DEFAULT '', currency text NOT NULL,
  slot_start timestamptz NOT NULL, slot_end timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('requested','confirmed','checked_in','inspecting','awaiting_approval','in_repair','completed','paid','closed','cancelled','no_show','disputed')),
  checkin_code text NOT NULL, checkin_attempts int NOT NULL DEFAULT 0, price_type text NOT NULL,
  price_initial bigint NOT NULL, price_approved bigint NOT NULL, price_final bigint, discount bigint NOT NULL DEFAULT 0,
  payment_method text CHECK (payment_method IN ('cash','transfer','card')),
  commission_tiers jsonb, cancel_reason text, dispute_reason text, dispute_from text, source text,
  idempotency_key text NOT NULL, is_test boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), confirmed_at timestamptz, checked_in_at timestamptz, completed_at timestamptz, paid_at timestamptz, closed_at timestamptz,
  UNIQUE (user_id, idempotency_key), CHECK (price_final IS NULL OR price_final <= price_approved)
);
CREATE INDEX ON bookings (shop_id, slot_start);
CREATE INDEX ON bookings (status);
CREATE TABLE booking_events (
  id bigserial PRIMARY KEY, booking_id uuid NOT NULL REFERENCES bookings, from_status text, to_status text NOT NULL,
  actor_id uuid REFERENCES users, actor_role text NOT NULL, note text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON booking_events (booking_id);
CREATE TABLE extra_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid NOT NULL REFERENCES bookings, description text NOT NULL,
  parts bigint NOT NULL CHECK (parts >= 0), labor bigint NOT NULL CHECK (labor >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_by uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(), decided_by uuid REFERENCES users, decided_at timestamptz
);
CREATE UNIQUE INDEX one_pending_extra ON extra_quotes (booking_id) WHERE status = 'pending';

CREATE TABLE commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid UNIQUE NOT NULL REFERENCES bookings, shop_id uuid NOT NULL REFERENCES shops,
  base bigint NOT NULL, rate numeric(5,2) NOT NULL, amount bigint NOT NULL, policy_id int REFERENCES commission_policies,
  status text NOT NULL DEFAULT 'due' CHECK (status IN ('due','paid','disputed','waived')), due_date date NOT NULL,
  dispute_note text, admin_note text, settled_by uuid REFERENCES users, settled_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON commissions (shop_id, status);

CREATE TABLE maintenance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id uuid NOT NULL REFERENCES vehicles, booking_id uuid UNIQUE REFERENCES bookings,
  category_id int NOT NULL REFERENCES categories, date date NOT NULL, mileage int NOT NULL, cost bigint NOT NULL DEFAULT 0, shop_name text NOT NULL DEFAULT '', note text NOT NULL DEFAULT ''
);
CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid UNIQUE NOT NULL REFERENCES bookings, shop_id uuid NOT NULL REFERENCES shops, user_id uuid NOT NULL REFERENCES users,
  price int NOT NULL CHECK (price BETWEEN 1 AND 5), quality int NOT NULL CHECK (quality BETWEEN 1 AND 5), kindness int NOT NULL CHECK (kindness BETWEEN 1 AND 5),
  punctual int NOT NULL CHECK (punctual BETWEEN 1 AND 5), clean int NOT NULL CHECK (clean BETWEEN 1 AND 5), overall int NOT NULL CHECK (overall BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '', reply text, replied_at timestamptz, status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','reported','hidden')),
  report_reason text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON reviews (shop_id, status);

CREATE TABLE banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title_ko text NOT NULL, title_vi text NOT NULL, body_ko text NOT NULL DEFAULT '', body_vi text NOT NULL DEFAULT '',
  link text NOT NULL DEFAULT '/', position text NOT NULL DEFAULT 'top' CHECK (position IN ('top','middle')), sponsored boolean NOT NULL DEFAULT false,
  starts_at date NOT NULL DEFAULT CURRENT_DATE, ends_at date, sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true
);
CREATE TABLE notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title_ko text NOT NULL, title_vi text NOT NULL, body_ko text NOT NULL, body_vi text NOT NULL,
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users, ref_code text, body text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered')), reply text, replied_by uuid REFERENCES users, replied_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
-- 알림은 문구가 아니라 유형+매개변수로 저장(언어 전환·추후 푸시 채널에서 재사용)
CREATE TABLE notifications (
  id bigserial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, type text NOT NULL, params jsonb NOT NULL DEFAULT '{}', link text NOT NULL DEFAULT '',
  dedupe_key text UNIQUE, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, id);
CREATE TABLE events (id bigserial PRIMARY KEY, name text NOT NULL, user_id uuid, ref_id text, props jsonb NOT NULL DEFAULT '{}', is_test boolean NOT NULL DEFAULT false, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX ON events (name, at);
CREATE TABLE audit_logs (id bigserial PRIMARY KEY, actor_id uuid REFERENCES users, action text NOT NULL, target text NOT NULL DEFAULT '', detail jsonb NOT NULL DEFAULT '{}', ip text, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE translations (key text NOT NULL, lang text NOT NULL CHECK (lang IN ('vi','ko')), value text NOT NULL, PRIMARY KEY (key, lang));
