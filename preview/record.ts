// 서버 없이 보는 미리보기용 데이터. 실제 서버로 거래 한 건을 끝까지 진행하며 단계마다 모든 조회 응답을 저장한다.
// 실행: DATABASE_URL=<care_preview DB, 데모 데이터 포함> OTP_DEV_ECHO=true node preview/record.ts
import { writeFileSync } from 'node:fs'
import { addDays, localDate, one, pool, q } from '../server/core.ts'
import { build } from '../server/app.ts'
if (!/care_preview/.test(process.env.DATABASE_URL ?? '')) throw new Error('care_preview DB에서만 실행')
const app = await build()
const today = localDate(new Date(), 'Asia/Ho_Chi_Minh')
const who: Record<string, string> = {}
let ip = 1
const login = async (role: string, email: string) => {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '10.9.0.' + ip++, payload: { email, password: process.env.DEMO_PASSWORD } })
  if (r.statusCode !== 200) throw new Error(email + r.body)
  who[role] = 'care_session=' + r.cookies.find((c) => c.name === 'care_session')!.value
}
const call = async (role: string, method: string, path: string, payload?: any) => {
  const r = await app.inject({ method: method as any, url: '/api' + path, headers: { cookie: who[role] }, payload })
  if (r.statusCode !== 200) throw new Error(`${role} ${method} ${path} ${r.statusCode} ${r.body}`)
  return r.json()
}
const bodies: any[] = [], index = new Map<string, number>()
const put = (v: any) => { const s = JSON.stringify(v); if (!index.has(s)) { index.set(s, bodies.length); bodies.push(v) } return index.get(s)! }
const common: Record<string, number> = {}

await login('customer', 'khach@demo.care'); await login('partner', 'gara1@demo.care'); await login('g2', 'gara2@demo.care'); await login('admin', 'admin@demo.care')
// 미리보기에서는 통계 화면에 숫자가 보이도록 테스트 표시를 끈다(이 DB에만)
for (const t of ['users', 'shops', 'bookings', 'quote_requests', 'events']) await q(`UPDATE ${t} SET is_test=false`)
const car = (await call('customer', 'GET', '/vehicles'))[0]
const rq = await call('customer', 'POST', '/quote-requests', { vehicle_id: car.id, category_id: 8, region_id: 5, items: '앞범퍼 오른쪽 긁힘 도색', symptom: '주차 중 기둥에 긁혔습니다. 깨진 곳은 없습니다.', mobile: false, notes: '', key: crypto.randomUUID() })
const bid = (parts: number, labor: number, o: any) => ({ items: '앞범퍼 부분 도색', parts, labor, extra: 0, part_type: 'none', part_maker: '', duration_hours: 24, available_from: addDays(today, 1), warranty: '6개월', comment: '', valid_until: addDays(today, 14), may_change: true, ...o })
await call('partner', 'PUT', `/partner/requests/${rq.id}/bid`, bid(700000, 1500000, { comment: '탈거 후 도색을 권합니다.' }))
await call('g2', 'PUT', `/partner/requests/${rq.id}/bid`, bid(500000, 1300000, { duration_hours: 48, warranty: '3개월' }))
const closes = (await call('customer', 'GET', `/quote-requests/${rq.id}`)).request.closes_at

const base = await call('customer', 'GET', '/shops')
for (let r = 1; r <= 12; r++) common[`/home?region=${r}`] = put(await call('customer', 'GET', `/home?region=${r}`))
common['/bootstrap'] = put(await call('customer', 'GET', '/bootstrap'))
const slots: Record<string, any> = {}
for (const s of base.shops) for (const p of [null, ...(await call('customer', 'GET', `/shops/${s.id}`)).products]) for (let d = 1; d <= 7; d++) {
  const date = addDays(today, d)
  slots[`${s.id}|${p?.id ?? ''}|${new Date(date).getUTCDay()}`] = (await call('customer', 'GET', `/shops/${s.id}/slots?date=${date}${p ? '&product=' + p.id : ''}`)).slots.map((x: any) => x.time)
}
const shop1 = base.shops.find((s: any) => s.name.includes('Phú Mỹ Hưng'))
const product = (await call('customer', 'GET', `/shops/${shop1.id}`)).products.find((p: any) => p.category_id === 1)

async function snap() {
  const m: Record<string, number> = {}
  const get = async (role: string, path: string) => { const v = await call(role, 'GET', path); m[role + path] = put(v); return v }
  for (const p of ['/me', '/inquiries', '/notifications']) await get('customer', p)
  for (const v of await get('customer', '/vehicles')) await get('customer', `/vehicles/${v.id}/records`)
  for (const b of await get('customer', '/bookings')) await get('customer', `/bookings/${b.id}`)
  for (const b of await get('customer', '/quote-requests')) await get('customer', `/quote-requests/${b.id}`)
  for (const s of base.shops) await get('customer', `/shops/${s.id}`)
  for (const c of ['', ...Array.from({ length: 16 }, (_, i) => `?category=${i + 1}`)]) await get('customer', '/shops' + c)
  for (const p of ['/me', '/notifications', '/partner/dashboard', '/partner/shop', '/partner/products', '/partner/customers', '/partner/reviews', `/partner/settlement?month=${today.slice(0, 7)}`]) await get('partner', p)
  for (const b of await get('partner', '/partner/bookings')) await get('partner', `/partner/bookings/${b.id}`)
  for (const b of await get('partner', '/partner/requests')) await get('partner', `/partner/requests/${b.id}`)
  for (const p of ['/me', '/admin/settings', ...['categories', 'banners', 'notices', 'regions'].map((k) => '/admin/content/' + k), ...[7, 30, 90, 365].map((d) => `/admin/kpi?days=${d}`)]) await get('admin', p)
  for (const n of ['users', 'commissions', 'policies', 'reviews', 'inquiries', 'audit']) await get('admin', '/admin/list/' + n)
  for (const n of ['shops', 'bookings', 'requests']) for (const x of await get('admin', '/admin/list/' + n)) await get('admin', `/admin/${n}/${x.id}`)
  return m
}
// 옵션 조합(없음, 1, 2, 1+2)마다 같은 거래를 처음부터 끝까지 진행
const start = await snap()
const runs = []
for (const options of [[], [0], [0, 1], [1]]) {
  const stages = [start]
  const date = addDays(today, 1), total = options.reduce((a: number, i: number) => a + product.options[i].price, product.sale_price)
  const saved = await one('SELECT max(id) n, max(at) FROM audit_logs')
  const b = await call('customer', 'POST', '/bookings', { product_id: product.id, vehicle_id: car.id, options, date, time: '11:00', notes: '', expected_total: total, key: crypto.randomUUID() })
  const full = await call('customer', 'GET', `/bookings/${b.id}`)
  const code = full.booking.checkin_code
  stages.push(await snap())
  const P = `/partner/bookings/${b.id}`, C = `/bookings/${b.id}`
  const step = async (role: string, path: string, body: any = {}) => { const r = await call(role, 'POST', path, body); stages.push(await snap()); return r }
  await step('partner', P + '/move', { to: 'confirmed' })
  const code2 = (await call('customer', 'GET', C)).booking.checkin_code
  await step('partner', P + '/checkin', { code: code2 ?? code })
  await step('partner', P + '/move', { to: 'inspecting' })
  await step('partner', P + '/extras', { description: '@@EXTRA@@', parts: 450000, labor: 100000, files: [] })
  const ex = (await call('customer', 'GET', C)).extras[0].id
  await step('customer', `${C}/extras/${ex}`, { approve: true })
  await step('partner', P + '/move', { to: 'completed' })
  await step('partner', P + '/payment', { amount: total + 550000, discount: 0, method: 'cash', files: [] })
  await step('customer', C + '/confirm-payment')
  await step('customer', C + '/review', { price: 5, quality: 5, kindness: 5, punctual: 5, clean: 5, overall: 5, body: '@@REVIEW@@', files: [] })
  const cm = (await call('admin', 'GET', '/admin/list/commissions')).find((c: any) => c.code === full.booking.code)
  await call('admin', 'POST', '/auth/elevate', { password: process.env.DEMO_PASSWORD })
  await step('admin', `/admin/commissions/${cm.id}`, { action: 'paid', note: '' })
  runs.push({ options, id: b.id, code: code2 ?? code, total, slot_start: full.booking.slot_start, commission: cm.id, extra: ex, stages })
  // 다음 조합을 위해 이 거래만 지운다
  for (const s of [`DELETE FROM commissions WHERE booking_id='${b.id}'`, `DELETE FROM reviews WHERE booking_id='${b.id}'`, `DELETE FROM maintenance_records WHERE booking_id='${b.id}'`, `DELETE FROM extra_quotes WHERE booking_id='${b.id}'`, `DELETE FROM booking_events WHERE booking_id='${b.id}'`, `DELETE FROM events WHERE ref_id='${b.id}'`, `DELETE FROM notifications WHERE link LIKE '%${b.id}%' OR params->>'code'='${full.booking.code}'`, `DELETE FROM bookings WHERE id='${b.id}'`, `DELETE FROM audit_logs WHERE id>${saved!.n ?? 0}`]) await q(s)
}
// 실제 번호와 겹치지 않도록 존재할 수 없는 번호로 바꾼다
const out = JSON.stringify({ today, closes, product: product.id, shop: shop1.id, car: car.id, quote: rq.id, common, runs, slots, bodies }).replace(/\+84901(\d{3})(\d{3})/g, '+84 000 $1 $2')
writeFileSync(new URL('./data.json', import.meta.url), out)
console.log('응답', bodies.length, '크기', (out.length / 1e6).toFixed(2), 'MB, 단계', runs.map((r) => r.stages.length))
await app.close(); await pool.end()
