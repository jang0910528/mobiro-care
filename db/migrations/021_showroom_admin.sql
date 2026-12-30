-- 관리자 쇼룸 관리: 3D 차량 모델, 쇼룸이 쓰는 모델, 차체 유형. 이용 통계는 events를 그대로 쓴다
ALTER TABLE files DROP CONSTRAINT files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('vehicle','quote','shop_photo','shop_doc','product','extra','receipt','review','banner','expert_cert','expert_doc','expert_photo','check_photo','check_dispute','user_photo','check_3d','check_3d_image'));
ALTER TABLE check_models ADD COLUMN body text CHECK (body IN ('sedan','hatch','suv','mpv','pickup','coupe'));
UPDATE check_models SET body = CASE
  WHEN model IN ('BT-50','Colorado','Ranger','Ranger Raptor','D-Max','Hilux','Navara','Triton') THEN 'pickup'
  WHEN model IN ('Carens','Carnival','Sedona','Rondo','Orlando','Custin','Stargazer','Xpander','Zinger','Traveller','Avanza','Avanza Premio','Innova','Innova Cross','Veloz Cross','Ertiga','M6') THEN 'mpv'
  WHEN model IN ('Spark','Matiz','Dolphin','Brio','Jazz','Getz','Grand i10','i10','i20','Morning','Rio','A3','1 Series','Fiesta','Focus','Lacetti','MG4','Cooper','Clubman','Mazda2','A-Class','Mirage','Tiida','Baleno','Celerio','Swift','Wigo','Yaris','Fadil','VF 3','Golf','Polo','Taycan','Panamera') THEN CASE WHEN model IN ('Taycan','Panamera','A3') THEN 'sedan' ELSE 'hatch' END
  WHEN model IN ('R8','M2','M4','2 Series','Continental GT','488','F8 Tributo','Mustang','F-Type','Huracán','AMG GT','718','911') THEN 'coupe'
  WHEN model IN ('Q2','Q3','Q5','Q7','Q8','X1','X3','X4','X5','X5 M','X6','X7','Atto 3','Bentayga','Escalade','Captiva','Trailblazer','Trax','EcoSport','Escape','Everest','Explorer','Territory','GV80','BR-V','CR-V','HR-V','Creta','Kona','Palisade','Santa Fe','Tucson','QX60','QX80','mu-X','F-Pace','Seltos','Sonet','Sorento','Sportage','Urus','Defender','Discovery','Discovery Sport','Range Rover','Range Rover Evoque','Range Rover Sport','GX','LX','NX','RX','Navigator','HS','RX5','ZS','Countryman','Levante','CX-3','CX-30','CX-5','CX-8','GLA','GLB','GLC','GLE','GLK','GLS','Outlander','Pajero','Pajero Sport','Xforce','Xpander Cross','Kicks','Terra','X-Trail','2008','3008','408','5008','Cayenne','Macan','Forester','Outback','XV','Grand Vitara','Vitara','XL7','Corolla Cross','Fortuner','Land Cruiser','Land Cruiser Prado','Raize','Yaris Cross','Lux SA2.0','VF 5','VF 6','VF 7','VF 8','VF 9','VF e34','T-Cross','Teramont','Tiguan','XC40','XC60','XC90','Hi-Lander') THEN CASE WHEN model='Hi-Lander' THEN 'pickup' ELSE 'suv' END
  WHEN model IN ('A4','A5','A6','A8','RS 5','RS 6','3 Series','5 Series','7 Series','M3','M5','Seal','Aveo','Cruze','Gentra','Magnus','Nubira','Mondeo','G80','Accord','City','Civic','Civic Type R','Accent','Avante','Elantra','Sonata','XE','XF','Cerato','Forte','K3','K5','Optima','Pride','Soluto','ES','GS','IS','LS','MG5','MG7','Ghibli','Mazda3','Mazda6','AMG C 63','C-Class','E-Class','S-Class','Attrage','Almera','Sunny','Teana','Ghost','Phantom','WRX STI','Camry','Corolla Altis','Vios','Lux A2.0','Passat','S60','S90') THEN 'sedan' END;

-- 파일과 맞춤 값은 한 번 켜면 바뀌지 않는다. 고칠 때는 같은 family의 새 version을 만든다
CREATE TABLE check_3d_models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), family uuid NOT NULL DEFAULT gen_random_uuid(), version int NOT NULL DEFAULT 1,
  name text NOT NULL, generation text NOT NULL DEFAULT '', make text NOT NULL DEFAULT '', model text NOT NULL DEFAULT '', year_from int, year_to int, body text NOT NULL CHECK (body IN ('sedan','hatch','suv','mpv','pickup','coupe')),
  color text NOT NULL DEFAULT 'silver', file_id uuid NOT NULL REFERENCES files, image_id uuid REFERENCES files, info jsonb NOT NULL DEFAULT '{}', conf jsonb NOT NULL DEFAULT '{}',
  license_name text NOT NULL DEFAULT '', license_url text NOT NULL DEFAULT '', license_until date, commercial boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','off')), activated_at timestamptz, created_by uuid REFERENCES users, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (family, version)
);
CREATE UNIQUE INDEX ON check_3d_models (family) WHERE status='active';
-- 발행할 때 고른 모델을 남긴다. model_id가 없으면 기본 세단이다
CREATE TABLE check_showrooms (
  booking_id uuid PRIMARY KEY REFERENCES check_bookings, model_id uuid REFERENCES check_3d_models, set_by uuid REFERENCES users, set_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_showroom ON events (at) WHERE name LIKE 'sr\_%';
CREATE INDEX events_showroom_ref ON events (ref_id) WHERE name LIKE 'sr\_%';
