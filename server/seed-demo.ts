// 화면 확인용 데모 데이터. 모두 is_test=true 이므로 실제 통계에서 제외된다. 운영환경에서는 실행되지 않는다.
import { randomBytes } from 'node:crypto'
import { addDays, cfg, hashPassword, localDate, localToUtc, one, pool, q, tx, type Row } from './core.ts'
import { insertBooking, move, type User } from './bookings.ts'
import sharp from 'sharp'
import { CONSULT_TERMS } from '../shared/check.ts'
import { BASE_PHOTOS, checklist, itemsFor, type AnswerRow } from '../shared/inspection.ts'
import { addLedger } from './check/bookings.ts'
import { buildContent } from './check/inspection.ts'
import { addDemoPhotos } from './demo-photos.ts'
import { saveImage } from './files.ts'
import { migrate } from './migrate.ts'

if (cfg.prod) throw new Error('데모 데이터는 운영환경에 넣을 수 없습니다')
await migrate()
if (await one(`SELECT 1 FROM users WHERE is_test AND source='demo'`)) {
  console.log('데모 데이터가 이미 있습니다')
  process.exit(0)
}
const password = process.env.DEMO_PASSWORD || randomBytes(6).toString('base64url')
const hash = await hashPassword(password)
const user = async (email: string, name: string, role: string, lang = 'vi', phone: string | null = null) =>
  (await one('INSERT INTO users (email,password_hash,name,role,lang,phone,is_test,source) VALUES ($1,$2,$3,$4,$5,$6,true,$7) RETURNING *', [email, hash, name, role, lang, phone, role === 'customer' ? 'demo' : null])) as User
const boss = await user('admin@demo.care', 'Demo Admin', 'super_admin', 'ko')
const kh = await user('khach@demo.care', 'Khách Demo', 'customer', 'vi', '+84901000001')
const k2 = await user('khach2@demo.care', '데모 고객', 'customer', 'ko', '+84901000002')

const hours = JSON.stringify(Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, d ? ['08:00', '18:00'] : ['08:00', '12:00']])))
const shops: Row[] = []
for (const [i, s] of ([
  ['Gara Demo Phú Mỹ Hưng', 5, 10.7302, 106.7189, 'Đường mẫu số 1, Quận 7', true, true],
  ['Gara Demo Tân Quy', 5, 10.7411, 106.7098, 'Đường mẫu số 2, Quận 7', true, false],
  ['Gara Demo Bến Thành', 1, 10.7721, 106.6982, 'Đường mẫu số 3, Quận 1', false, false],
  ['Gara Demo Thảo Điền', 10, 10.8028, 106.7391, 'Đường mẫu số 4, Thủ Đức', true, true],
] as const).entries()) {
  const owner = await user(`gara${i + 1}@demo.care`, `Chủ gara ${i + 1}`, 'shop_owner')
  const shop = (await one(`INSERT INTO shops (status,name,biz_no,representative,contact_name,phone,address,region_id,lat,lng,ev,verified,recommended,hours,slot_capacity,description_vi,description_ko,equipment,mechanics,warranty,brands,is_test,approved_at,category_ids,auto_confirm)
    VALUES ('approved',$1,$2,'Demo','Demo',$3,$4,$5,$6,$7,$8,$9,$10,$11,2,'Gara mẫu để xem thử giao diện.','화면 확인용 데모 정비소입니다.','Cầu nâng 2 trụ, máy đọc lỗi',5,'3 tháng hoặc 5.000 km',$12,true,now(),'{1,2,3,4,5,6,7,8}',$13) RETURNING *`,
    [s[0], `DEMO-${i + 1}`, `+8490100001${i}`, s[4], s[1], s[2], s[3], s[6], s[5], i === 0, hours, ['Toyota', 'Hyundai', 'Kia', 'Mazda'], i === 1]))!
  await q(`INSERT INTO shop_members VALUES ($1,$2,'owner')`, [shop.id, owner.id])
  shops.push(Object.assign(shop, { owner }))
  const p = (cat: number, ko: string, vi: string, price: number, type: string, min: number, brand = '', promo: number | null = null, options: Row[] = []) =>
    q('INSERT INTO products (shop_id,category_id,name_ko,name_vi,price,price_type,duration_min,part_brand,promo_price,options,warranty) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [shop.id, cat, ko, vi, price + i * 40000, type, min, brand, promo && promo + i * 40000, JSON.stringify(options), type === 'quote' ? '' : '3 tháng'])
  await p(1, '합성 엔진오일 4L 교체', 'Thay dầu tổng hợp 4L', 950000, 'fixed', 45, 'Demo Oil 5W-30', i % 2 ? null : 820000, [{ name_ko: '오일 필터 교체', name_vi: 'Thay lọc dầu', price: 180000 }, { name_ko: '에어 필터 교체', name_vi: 'Thay lọc gió động cơ', price: 250000 }])
  await p(3, '배터리 교체 45Ah', 'Thay ắc quy 45Ah', 1450000, 'fixed', 30, 'Demo Battery')
  await p(4, '에어컨 점검·청소', 'Vệ sinh, kiểm tra điều hòa', 600000, 'from', 90)
  await p(9, '실내외 세차', 'Rửa xe trong và ngoài', 150000, 'fixed', 45)
  await p(8, '범퍼 도색', 'Sơn cản xe', 0, 'quote', 480)
}
const today = localDate(new Date(), 'Asia/Ho_Chi_Minh')
const car = async (u: User, make: string, model: string, year: number, plate: string, km: number, primary = true) =>
  (await one(`INSERT INTO vehicles (user_id,make,model,year,fuel,plate,mileage,is_primary,insurance_expiry,inspection_expiry) VALUES ($1,$2,$3,$4,'gasoline',$5,$6,$7,$8,$9) RETURNING *`, [u.id, make, model, year, plate, km, primary, addDays(today, 24), addDays(today, 190)]))!
const v1 = await car(kh, 'Toyota', 'Vios', 2021, '51K-000.01', 46320)
await car(kh, 'Kia', 'Seltos', 2023, '51K-000.02', 12800, false)
const v2 = await car(k2, 'Hyundai', 'Tucson', 2022, '51K-000.03', 31500)
await q('INSERT INTO maintenance_records (vehicle_id,category_id,date,mileage,cost,shop_name) VALUES ($1,1,$2,42500,980000,$3),($1,4,$2,42500,600000,$3)', [v1.id, addDays(today, -95), 'Gara Demo Tân Quy'])

const FLOW = ['confirmed', 'checked_in', 'inspecting', 'in_repair', 'completed', 'paid', 'closed'] as const
let n = 0
async function trade(u: User, v: Row, shop: Row, cat: number, daysAgo: number, until: string, review?: [number, string]) {
  await tx(async (db) => {
    const p = (await one('SELECT * FROM products WHERE shop_id=$1 AND category_id=$2', [shop.id, cat], db))!
    const start = localToUtc(addDays(today, -daysAgo), `${String(8 + (n % 9)).padStart(2, '0')}:00`, 'Asia/Ho_Chi_Minh')
    const price = p.promo_price ?? p.price
    let b = await insertBooking(db, u, { code: `DEMO-${String(++n).padStart(3, '0')}`, kind: 'instant', user_id: u.id, shop_id: shop.id, vehicle_id: v.id, vehicle: { make: v.make, model: v.model, trim: '', year: v.year, fuel: v.fuel, mileage: v.mileage }, category_id: cat, product_id: p.id, title_ko: p.name_ko, title_vi: p.name_vi, options: '[]', currency: 'VND', slot_start: start, slot_end: new Date(start.getTime() + p.duration_min * 60e3), status: 'requested', checkin_code: '246810', price_type: p.price_type, price_initial: price, price_approved: price, source: 'demo', idempotency_key: 'demo-' + n, is_test: true })
    if (until === 'cancelled') b = await move(db, b, 'cancelled', 'customer', u, { cancel_reason: 'Đổi lịch' })
    else if (until !== 'requested') for (const s of FLOW) {
      b = await move(db, b, s, s === 'closed' ? 'customer' : 'shop', s === 'closed' ? u : shop.owner, s === 'paid' ? { price_final: price, payment_method: 'cash' } : {})
      if (s === until) break
    }
    if (daysAgo > 0) {
      await db.query(`UPDATE bookings SET created_at=$2::timestamptz-interval '1 day', confirmed_at=$2::timestamptz-interval '20 hours', checked_in_at=CASE WHEN checked_in_at IS NOT NULL THEN $2 END, completed_at=CASE WHEN completed_at IS NOT NULL THEN $2::timestamptz+interval '1 hour' END, paid_at=CASE WHEN paid_at IS NOT NULL THEN $2::timestamptz+interval '1 hour' END, closed_at=CASE WHEN closed_at IS NOT NULL THEN $2::timestamptz+interval '2 hours' END WHERE id=$1`, [b.id, start])
      await db.query(`UPDATE commissions SET due_date=$2 WHERE booking_id=$1`, [b.id, addDays(today, 14 - daysAgo)])
    }
    if (review) await db.query('INSERT INTO reviews (booking_id,shop_id,user_id,price,quality,kindness,punctual,clean,overall,body) VALUES ($1,$2,$3,$4,$4,5,$4,4,$4,$5)', [b.id, shop.id, u.id, review[0], review[1]])
  })
}
await trade(k2, v2, shops[0], 1, 24, 'closed', [5, 'Thay dầu nhanh, báo giá rõ ràng. (đánh giá mẫu)'])
await trade(k2, v2, shops[1], 9, 19, 'closed', [4, '예약 시간에 바로 시작했습니다. (데모 후기)'])
await trade(k2, v2, shops[0], 4, 13, 'closed')
await trade(k2, v2, shops[3], 3, 9, 'cancelled')
await trade(k2, v2, shops[0], 9, 6, 'closed', [5, 'Sạch sẽ, nhân viên thân thiện. (đánh giá mẫu)'])
await trade(k2, v2, shops[2], 1, 3, 'closed')
await trade(k2, v2, shops[1], 3, 0, 'in_repair')
await trade(k2, v2, shops[0], 1, -1, 'requested')
await q(`UPDATE commissions SET status='paid', settled_at=now() WHERE id IN (SELECT id FROM commissions ORDER BY due_date LIMIT 2)`)
await q(`INSERT INTO banners (title_ko,title_vi,body_ko,body_vi,link,position,sponsored,sort) VALUES ('엔진오일 교체 할인','Ưu đãi thay dầu động cơ','데모 배너입니다','Banner mẫu','/gara?category=1','top',true,1)`)
await q(`INSERT INTO notices (title_ko,title_vi,body_ko,body_vi) VALUES ('데모 환경 안내','Môi trường thử nghiệm','화면 확인용 데이터입니다. 실제 정비소가 아닙니다.','Dữ liệu dùng để xem thử. Không phải gara thật.')`)

// MOBIRO CHECK: 가격, 입금 계좌, 승인된 전문가. 이름과 금액은 모두 예시다
for (const [code, price] of Object.entries({ small: 900_000, mid: 1_100_000, large: 1_400_000, premium: 1_900_000 })) await q('UPDATE check_classes SET price=$2 WHERE code=$1', [code, price])
for (const [k, v] of Object.entries({ check_open: true, check_contract_price: 200_000, check_cancel_fee: 200_000, check_bank: { bin: '970436', bank: 'Demo Bank', account: '0000000000', name: 'MOBIRO DEMO' } }))
  await q('UPDATE settings SET value=$2 WHERE key=$1', [k, JSON.stringify(v)])
const checkers: Row[] = []
const hanoi = (await q(`SELECT id FROM regions WHERE city='HN' ORDER BY sort LIMIT 6`)).map((r) => r.id)
for (const [i, [years, brands, ev, regions]] of ([[12, ['Toyota', 'Honda'], false, [1, 2, 5, 10]], [8, ['VinFast', 'Hyundai'], true, [5, 10]], [17, ['Mercedes-Benz', 'Ford'], false, hanoi]] as const).entries()) {
  const u = await user(`chuyengia${i + 1}@demo.care`, `Chuyên gia Demo ${i + 1}`, 'customer', 'vi', `+8490200001${i}`)
  const e = (await one(`INSERT INTO check_experts (user_id,intro,career_years,career,certificates,brands,equipment,ev,not_dealer,hours,status,approved_at,is_test)
    VALUES ($1,'Hồ sơ mẫu để xem thử giao diện.',$2,'Kỹ thuật viên sửa chữa ô tô (dữ liệu mẫu)','Kỹ sư ô tô (dữ liệu mẫu)',$3,$4,$5,true,$6,'approved',now(),true) RETURNING id`, [u.id, years, brands, ['paint_gauge', 'scanner', 'tread_gauge', ...(ev ? ['battery_tester'] : [])], ev, hours]))!
  for (const [n, r] of regions.entries()) await q('INSERT INTO check_expert_regions VALUES ($1,$2,$3)', [e.id, r, n * 50_000])
  checkers.push({ id: e.id, region: regions[0] })
}
await addDemoPhotos()
// 상태별 예약. 실제 진행 순서대로 기록과 장부를 남긴다
const done = ['requested', 'accepted', 'confirmed', 'inspecting', 'reporting', 'completed']
const PATHS = { requested: ['requested'], accepted: ['requested', 'accepted'], confirmed: ['requested', 'accepted', 'confirmed'], cancelled: ['requested', 'accepted', 'confirmed', 'cancelled'], no_show: ['requested', 'accepted', 'confirmed', 'no_show'], completed: done, disputed: [...done, 'disputed'] }
const BY = { requested: 'customer', accepted: 'expert', confirmed: 'admin', cancelled: 'expert', no_show: 'admin', inspecting: 'expert', reporting: 'expert', completed: 'expert', disputed: 'customer' } as Record<string, string>
const list = (await one(`SELECT version,content FROM check_checklists WHERE status='active'`))!, points = checklist.parse(list.content)
/** 데모 리포트. 사진 자리에는 '예시'라고 적힌 그림을 넣는다 */
async function report(id: string, vehicle: Row, expert: string, start: Date, disputed: boolean) {
  const answers = new Map(itemsFor(points, vehicle.fuel).map((i) => [i.code, { answer: 'ok', phrases: [], note: '', cost_min: null, cost_max: null } as AnswerRow]))
  Object.assign(answers.get('brake6')!, { answer: 'caution', phrases: ['p1'], note: 'Má phanh trước còn khoảng 30%.', cost_min: 900_000, cost_max: 1_300_000 })
  Object.assign(answers.get('under6')!, { answer: 'defect', phrases: ['p1'], note: 'Cao su thanh cân bằng trước bị nứt.', cost_min: 500_000, cost_max: 800_000 })
  Object.assign(answers.get('doc8')!, { answer: 'unknown', note: 'Người bán chưa đưa sổ bảo dưỡng.' })
  const summary = 'Dữ liệu mẫu. Xe hoạt động ổn định, nên thay má phanh trước và cao su thanh cân bằng.'
  await q(`INSERT INTO check_inspections (booking_id,checklist_version,device,vehicle,odometer,plate,vin,summary,rev,started_at,finished_at,report_due,published_at,dispute_until,call_until)
    VALUES ($1,$2,'demo-device',$3,60500,'51K-000.00','DEMO0000000000000',$4,1,$5::timestamptz,$5::timestamptz+interval '2 hours',$5::timestamptz+interval '50 hours',now()-interval '2 hours',now()+interval '7 days',now()+interval '3 days')`, [id, list.version, vehicle, summary, start])
  for (const [k, a] of answers) await q('INSERT INTO check_answers (booking_id,item,answer,phrases,note,cost_min,cost_max,rev) VALUES ($1,$2,$3,$4,$5,$6,$7,1)', [id, k, a.answer, a.phrases, a.note, a.cost_min, a.cost_max])
  const photos: Row[] = []
  for (const item of [...BASE_PHOTOS.map((b) => 'base:' + b), 'under6']) {
    const img = await saveImage(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#d5dde6"/><path d="M120 390v-70l90-20 80-90h220l90 90 90 20v70z" fill="#7b8ea3"/><circle cx="250" cy="390" r="48" fill="#33475c"/><circle cx="560" cy="390" r="48" fill="#33475c"/><text x="400" y="120" font-size="44" text-anchor="middle" fill="#33475c" font-family="sans-serif">MẪU ${item.replace('base:', '')}</text></svg>`)).png().toBuffer())
    const f = (await one(`INSERT INTO files (owner_id,kind,ref_id,path,mime,size) SELECT user_id,'check_photo',$2,$3,$4,$5 FROM check_experts WHERE id=$1 RETURNING id`, [expert, id, img.path, img.mime, img.size]))!
    await q('INSERT INTO check_photos (id,booking_id,file_id,item) VALUES (gen_random_uuid(),$1,$2,$3)', [id, f.id, item])
    photos.push({ item, file_id: f.id })
  }
  const content = buildContent({ list: points, version: list.version, reviewed: false, vehicle, booked: vehicle, odometer: 60_500, inspectedAt: start, summary, lang: 'vi', answers, photos })
  await q(`INSERT INTO check_reports (booking_id,edition,content,private,signed_name,signature,at) VALUES ($1,1,$2,$3,'Chuyên gia Demo','M30 80C60 20 90 110 120 60S180 40 210 80 260 90 290 50',now()-interval '2 hours')`, [id, content, { plate: '51K-000.00', vin: 'DEMO0000000000000' }])
  if (disputed) await q(`INSERT INTO check_disputes (booking_id,reason) VALUES ($1,'Dữ liệu mẫu. Lốp sau mòn hơn so với báo cáo.')`, [id])
  else await q(`INSERT INTO check_reviews (booking_id,expert_id,user_id,rating,keywords,body,share_result) VALUES ($1,$2,$3,5,'{kind,detailed}','Đánh giá mẫu để xem thử giao diện.',true)`, [id, expert, k2.id])
}
const old: string[] = [] // 문제 제기 기간이 끝나 지급할 수 있는 예약
for (const [i, [status, make, name, cls, price, days, who]] of ([['requested', 'Hyundai', 'Accent', 'small', 900_000, 4, 1], ['accepted', 'Mazda', 'CX-5', 'mid', 1_100_000, 5, 1], ['confirmed', 'Ford', 'Everest', 'large', 1_400_000, 3, 2], ['cancelled', 'Kia', 'Morning', 'small', 900_000, 6, 2], ['no_show', 'Toyota', 'Camry', 'mid', 1_100_000, -2, 2],
  ['confirmed', 'Toyota', 'Vios', 'small', 900_000, 0, 1], ['completed', 'Mazda', '3', 'small', 900_000, -1, 2], ['disputed', 'Honda', 'City', 'small', 900_000, -3, 2],
  ['completed', 'Toyota', 'Vios', 'small', 900_000, -14, 2], ['completed', 'Hyundai', 'Tucson', 'mid', 1_100_000, -20, 2]] as const).entries()) {
  const steps = PATHS[status], paid = steps.includes('confirmed'), over = ['cancelled', 'no_show'].includes(status)
  // 0일은 지금 바로 현장 검수를 시작해 볼 수 있는 예약이다
  const start = days ? localToUtc(addDays(localDate(new Date(), 'Asia/Ho_Chi_Minh'), days), '09:00', 'Asia/Ho_Chi_Minh') : new Date(Date.now() + 30 * 60_000)
  const m = await one('SELECT id FROM check_models WHERE make=$1 AND model=$2', [make, name])
  const vehicle = { model_id: m?.id ?? null, make, model: name, class: cls, ev: false, year: 2020, fuel: 'gasoline', mileage: 60_000 }
  const id = await tx(async (db) => {
    const b = (await one(`INSERT INTO check_bookings (code,user_id,expert_id,vehicle,region_id,address,lat,lng,mode,contract,slot_start,slot_end,status,price_inspection,price_contract,travel_fee,total,commission_rate,accept_by,pay_by,accepted_at,confirmed_at,transfer_reported_at,cancelled_by,cancel_reason,refund_due,refund_account,idempotency_key,cancel_fee,is_test)
      SELECT $1,$2,$3,$4,g.id,'Địa chỉ mẫu',g.lat,g.lng,'accompany',false,$6::timestamptz,$6::timestamptz+interval '2 hours',$7,$8,0,0,$8,25,now()+interval '2 hours',CASE WHEN $9 THEN now()+interval '2 hours' END,CASE WHEN $9 THEN now() END,CASE WHEN $10 THEN now() END,CASE WHEN $7='accepted' THEN now() END,$11,$12,$13,$14,$1,200000,true FROM regions g WHERE g.id=$5 RETURNING id`,
      [`K-DEMO${i + 1}`, k2.id, checkers[who].id, vehicle, checkers[who].region, start, status, price, status !== 'requested', paid, status === 'cancelled' ? 'expert' : null, over ? 'Dữ liệu mẫu' : null, over ? price : 0, over ? 'Demo Bank 0000000000 DEMO' : ''], db))!
    for (const [n, to] of steps.entries()) await db.query('INSERT INTO check_booking_events (booking_id,from_status,to_status,actor_role) VALUES ($1,$2,$3,$4)', [b.id, steps[n - 1] ?? null, to, BY[to]])
    if (paid) await addLedger(db, { id: b.id }, 'payment', { amount: price, bank_ref: `DEMO-${i + 1}`, note: 'Dữ liệu mẫu' }, boss.id)
    return b.id as string
  })
  if (status === 'completed' || status === 'disputed') await report(id, vehicle, checkers[who].id, start, status === 'disputed')
  if (days < -10) {
    await q(`UPDATE check_inspections SET published_at=$2::timestamptz+interval '1 day', dispute_until=$2::timestamptz+interval '8 days', call_until=$2::timestamptz+interval '4 days' WHERE booking_id=$1`, [id, start])
    old.push(id)
  }
}
// 4단계: 번역이 붙은 리포트 한 건, 상담과 제휴사
await q(`INSERT INTO check_translations (booking_id,edition,lang,status,texts,done_at) SELECT id,1,'ko','done',$1,now() FROM check_bookings WHERE code='K-DEMO7'`, [{ summary: '예시 자료입니다. 차는 안정적으로 움직이며, 앞 브레이크 패드와 스태빌라이저 고무를 바꾸는 것이 좋습니다.', notes: { brake6: '앞 브레이크 패드가 30% 정도 남았습니다.', under6: '앞 스태빌라이저 고무가 갈라졌습니다.', doc8: '판매자가 정비 수첩을 아직 주지 않았습니다.' } }])
await q(`UPDATE settings SET value='true' WHERE key IN ('check_consult_open','check_ai_open')`)
await q(`INSERT INTO check_partners (name,kinds) VALUES ('Ngân hàng Demo (mẫu)','{loan}'),('Bảo hiểm Demo (mẫu)','{insurance}')`)
await q(`INSERT INTO check_consults (booking_id,user_id,kind,call_time,note,consent_version,is_test) SELECT id,user_id,'insurance','Sau 18 giờ','Dữ liệu mẫu',$1,true FROM check_bookings WHERE code='K-DEMO9'`, [CONSULT_TERMS])
// 정산: 전문가 3은 지급 대기 한 건과 받은 내역 한 건, 전문가 2는 계좌 확인 대기, 전문가 1은 계좌 없음
await q(`UPDATE check_experts SET bank_bin='970436', bank_account='0000000003', bank_holder='CHUYEN GIA DEMO 3', bank_confirmed_at=now() WHERE id=$1`, [checkers[2].id])
await q(`UPDATE check_experts SET bank_bin='970407', bank_account='0000000002', bank_holder='CHUYEN GIA DEMO 2' WHERE id=$1`, [checkers[1].id])
await tx(async (db) => {
  const ref = 'DEMO-PAY-1', pay = 825_000
  const p = (await one(`INSERT INTO check_payouts (expert_id,gross,offset_amount,deduction,bank,bank_ref,note,is_test,created_by,at) VALUES ($1,$2,0,0,$3,$4,'Dữ liệu mẫu',true,$5,now()-interval '5 days') RETURNING id`, [checkers[2].id, pay, { bin: '970436', bank: 'Vietcombank', account: '0000000003', holder: 'CHUYEN GIA DEMO 3' }, ref, boss.id], db))!
  const l = (await one(`INSERT INTO check_ledger (booking_id,kind,amount,bank_ref,created_by,at) VALUES ($1,'payout',$2,$3,$4,now()-interval '5 days') RETURNING id`, [old[1], pay, ref, boss.id], db))!
  await db.query('INSERT INTO check_payout_items (payout_id,booking_id,amount,kept,ledger_id) VALUES ($1,$2,$3,1100000,$4)', [p.id, old[1], pay, l.id])
})
await pool.query('DELETE FROM notifications WHERE user_id=$1', [k2.id])
console.log(`데모 계정 비밀번호: ${password}
  고객   khach@demo.care
  업체   gara1@demo.care ~ gara4@demo.care
  전문가 chuyengia1@demo.care ~ chuyengia3@demo.care (CHECK)
  관리자 admin@demo.care`)
await pool.end()
