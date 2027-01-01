process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://care:care@localhost:5432/mobiro_care_test'
process.env.OTP_DEV_ECHO = 'true'
process.env.UPLOAD_DIR = '/tmp/mobiro-care-test-uploads'
if (!/_test(\?|$)/.test(process.env.DATABASE_URL)) throw new Error('테스트 DB 이름은 _test로 끝나야 합니다')
const core = await import('../server/core.ts')
const { migrate } = await import('../server/migrate.ts')
const { build } = await import('../server/app.ts')
export const { q, one, pool, hashPassword, cfg } = core
const { PRO_DOCS } = await import('../shared/check.ts')
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
await migrate()
export const app = await build()

let ips = 1
export class Client {
  cookie = ''
  ip = `10.0.${ips >> 8}.${ips++ & 255}`
  async call(method: string, url: string, body?: any, headers: Record<string, string> = {}) {
    const r = await app.inject({ method: method as any, url: '/api' + url, remoteAddress: this.ip, payload: body, headers: { ...headers, ...(this.cookie ? { cookie: this.cookie } : {}) } })
    const c = r.cookies.find((x) => x.name === 'care_session')
    if (c) this.cookie = c.value ? `care_session=${c.value}` : ''
    let json: any = null
    try { json = r.json() } catch { /* csv */ }
    return { status: r.statusCode, json, text: r.body, headers: r.headers }
  }
  get = (u: string) => this.call('GET', u)
  post = (u: string, b: any = {}) => this.call('POST', u, b)
  put = (u: string, b: any = {}) => this.call('PUT', u, b)
  del = (u: string) => this.call('DELETE', u)
  async ok(method: string, u: string, b?: any) {
    const r = await this.call(method, u, b)
    if (r.status >= 400) throw new Error(`${method} ${u} → ${r.status} ${r.text}`)
    return r.json
  }
  async upload(kind: string, data: Buffer, name = 'a.png') {
    const B = 'xxBOUNDARYxx'
    const payload = Buffer.concat([Buffer.from(`--${B}\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: application/octet-stream\r\n\r\n`), data, Buffer.from(`\r\n--${B}--\r\n`)])
    return this.call('POST', `/files?kind=${kind}`, payload, { 'content-type': `multipart/form-data; boundary=${B}` })
  }
}
let n = 10000000
export async function customer(name = 'Nguyễn An', lang = 'vi') {
  const c = new Client()
  const phone = '09' + ++n
  const { devCode } = await c.ok('POST', '/auth/otp/request', { phone })
  const { signupTicket } = await c.ok('POST', '/auth/otp/verify', { phone, code: devCode })
  await c.ok('POST', '/auth/signup', { ticket: signupTicket, name, lang, terms: true, privacy: true, marketing: false })
  return Object.assign(c, { phone })
}
export async function admin(role = 'super_admin') {
  const email = `${role}${++n}@care.test`
  await q('INSERT INTO users (email,password_hash,name,role) VALUES ($1,$2,$3,$4)', [email, await hashPassword('admin-password-1'), role, role])
  const c = new Client()
  await c.ok('POST', '/auth/login', { email, password: 'admin-password-1' })
  return c
}
export const elevate = (c: Client) => c.ok('POST', '/auth/elevate', { password: 'admin-password-1' })
export const car = { make: 'Toyota', model: 'Vios', year: 2021, fuel: 'gasoline', plate: '51K-123.45', mileage: 42000 }
export const tomorrow = (d = 1) => new Date(Date.now() + 7 * 3600e3 + d * 864e5).toISOString().slice(0, 10)
const everyday = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ['08:00', '18:00']]))
export async function shop(adm: Client, over: any = {}, ops: any = {}) {
  const c = await customer('Chủ gara')
  const base = { name: 'Gara ' + n, biz_no: '0312345678', representative: 'Trần B', contact_name: 'Trần B', phone: '0901234567', address: '12 Nguyễn Văn Linh, Quận 7', region_id: 5, lat: 10.734, lng: 106.72, ...over }
  const { id } = await c.ok('POST', '/partner/apply', base)
  await adm.ok('POST', `/admin/shops/${id}`, { status: 'approved' })
  await c.ok('PUT', '/partner/shop', { ...base, hours: everyday, closed_dates: [], slot_minutes: 60, slot_capacity: 1, auto_confirm: false, ...ops })
  return Object.assign(c, { id })
}
export const oil = { category_id: 1, name_ko: '엔진오일', name_vi: 'Thay dầu', price: 1_000_000, price_type: 'fixed', duration_min: 60, options: [{ name_ko: '필터', name_vi: 'Lọc dầu', price: 200_000 }] }
export const key = () => crypto.randomUUID()

/* ── MOBIRO CHECK ── */
const { default: sharp } = await import('sharp')
export const png = () => sharp({ create: { width: 40, height: 30, channels: 3, background: '#888' } }).png().toBuffer()
export const expertProfile = { intro: 'Kỹ sư ô tô, kiểm tra kỹ từng chi tiết.', notice: '', career_years: 8, career: 'Kỹ thuật viên hãng 8 năm', certificates: 'Kỹ sư ô tô 2015', brands: ['Toyota'], equipment: ['paint_gauge', 'scanner'], excluded_classes: [], ev: false, not_dealer: true, agree: [...PRO_DOCS], bank_info: 'VCB 0011 NGUYEN A' }
/** 승인된 전문가. 매일 08~18시, 지역 5, 출장비 100,000 */
export async function expert(adm: Client, over: any = {}, schedule: any = {}) {
  const c = await customer('Chuyên gia ' + n)
  const doc = (await c.upload('expert_cert', await png())).json.id
  const { id } = await c.ok('POST', '/check/pro/apply', { ...expertProfile, certs: [doc], ...over })
  await adm.ok('POST', `/admin/check/experts/${id}`, { status: 'approved' })
  await c.ok('PUT', '/check/pro/schedule', { hours: everyday, closed_dates: [], regions: [{ region_id: 5, travel_fee: 100_000 }], ...schedule })
  return Object.assign(c, { expertId: id as string, doc })
}
/** 가격·계좌를 넣고 CHECK를 연다 */
export async function openCheck() {
  await q('UPDATE check_classes SET price=900000')
  for (const [k, v] of Object.entries({ check_open: true, check_contract_price: 200_000, check_cancel_fee: 200_000, check_bank: { bin: '970436', bank: 'Vietcombank', account: '0123456789', name: 'MOBIRO' } }))
    await q('UPDATE settings SET value=$2 WHERE key=$1', [k, JSON.stringify(v)])
}
export const model = async (name: string) => (await one('SELECT id FROM check_models WHERE model=$1', [name]))!.id as number
export async function checkOrder(expertId: string, over: any = {}) {
  return { key: key(), expert_id: expertId, model_id: await model('Vios'), year: 2022, fuel: 'gasoline', mileage: 58320, listing_url: 'https://chotot.com/123', region_id: 5, address: '99 Nguyễn Thị Thập, Quận 7',
    seller_name: 'Anh Tuấn', seller_phone: '0907654321', seller_agreed: true, mode: 'accompany', contract: true, date: tomorrow(3), time: '10:00', notes: 'Gọi trước', expected_total: 1_200_000, agree: true, ...over }
}
/** 신청부터 원하는 상태까지 진행한 예약 */
export async function checkBooking(e: Client & { expertId: string }, upto: 'requested' | 'accepted' = 'accepted', over: any = {}) {
  const c = await customer('Phạm Hoa')
  const { id } = await c.ok('POST', '/check/bookings', await checkOrder(e.expertId, over))
  if (upto === 'accepted') await e.ok('POST', `/check/pro/bookings/${id}/accept`)
  return { c, id: id as string }
}
const { BASE_PHOTOS, itemsFor } = await import('../shared/inspection.ts')
const { saveImage } = await import('../server/files.ts')
export const DEVICE = 'device-aaaaaaaa'
export const SIGN = { device: DEVICE, name: 'Lê Minh', signature: 'M1 1L20 20', agree: true }
let slot = 0
/** 현장 검수가 끝나 리포트만 남은 예약. answers로 일부 답을, shots로 항목별 사진 수를 정한다 */
export async function reporting(adm: Client, e: Client & { expertId: string }, over: { answers?: Record<string, any>; shots?: Record<string, number>; summary?: string; lang?: string; order?: any; image?: () => Promise<Buffer> } = {}) {
  const x = await checkBooking(e, 'accepted', { date: new Date(Date.now() + (3 + (slot++ % 50)) * 864e5).toISOString().slice(0, 10), ...over.order })
  const b = (await one('SELECT * FROM check_bookings WHERE id=$1', [x.id]))!
  await adm.ok('POST', `/admin/check/bookings/${x.id}/payment`, { amount: b.total, bank_ref: key() })
  await q(`UPDATE check_bookings SET status='reporting', slot_start=now()-interval '3 hours', slot_end=now()-interval '1 hour' WHERE id=$1`, [x.id])
  const c = (await one(`SELECT version,content FROM check_checklists WHERE status='active'`))!
  await q(`INSERT INTO check_inspections (guide,booking_id,checklist_version,device,vehicle,odometer,plate,vin,summary,lang,rev,started_at,finished_at,report_due) VALUES (2,$1,$2,$3,$4,61000,'51K-123.45','RLA1234567ABCDEFG',$5,$6,1,now()-interval '3 hours',now(),now()+interval '2 days')`, [x.id, c.version, DEVICE, b.vehicle, over.summary ?? 'Xe chạy tốt, cần thay má phanh trước.', over.lang ?? 'vi'])
  const shots: Record<string, number> = { ...Object.fromEntries(BASE_PHOTOS.map((p) => ['base:' + p, 1])), ...over.shots }
  for (const i of itemsFor(c.content, b.vehicle.fuel)) {
    const a = { answer: 'ok', phrases: [], note: '', cost_min: null, cost_max: null, ...over.answers?.[i.code] }
    if (a.answer === 'defect') shots[i.code] ??= 1
    await q('INSERT INTO check_answers VALUES ($1,$2,$3,$4,$5,$6,$7,1)', [x.id, i.code, a.answer, a.phrases, a.note, a.cost_min, a.cost_max])
  }
  const user = (await one('SELECT user_id FROM check_experts WHERE id=$1', [e.expertId]))!.user_id, files: Record<string, string[]> = {}
  const f = await saveImage(await (over.image ?? png)()) // 같은 파일을 함께 쓴다
  for (const [item, n] of Object.entries(shots)) for (let k = 0; k < n; k++) (files[item] ??= []).push(await shotRow(x.id, user, item, f))
  return { ...x, code: b.code as string, files }
}
export async function addShot(id: string, user: string, item: string, buf: Buffer): Promise<string> {
  return shotRow(id, user, item, await saveImage(buf))
}
async function shotRow(id: string, user: string, item: string, f: { path: string; mime: string; size: number }): Promise<string> {
  const { id: file } = (await one(`INSERT INTO files (owner_id,kind,ref_id,mime,size,path) VALUES ($1,'check_photo',$2,$3,$4,$5) RETURNING id`, [user, id, f.mime, f.size, f.path]))!
  await q('INSERT INTO check_photos (id,booking_id,file_id,item) VALUES (gen_random_uuid(),$1,$2,$3)', [id, file, item])
  return file
}
export const publish = (e: Client, id: string, over: any = {}) => e.post(`/check/pro/bookings/${id}/inspection/publish`, { ...SIGN, ...over })
export async function published(adm: Client, e: Client & { expertId: string }, over: Parameters<typeof reporting>[2] = {}) {
  const x = await reporting(adm, e, over), r = await publish(e, x.id)
  if (r.status !== 200) throw new Error('publish ' + r.text)
  return x
}
/** 발행한 리포트를 고칠 수 있게 연다 */
export const revise = (e: Client, id: string) => e.ok('POST', `/check/pro/bookings/${id}/inspection/revise`, { device: DEVICE })
