// 녹화한 서버 응답으로 /api 호출에 답한다. 저장되는 것은 "예시 거래 한 건"의 진행 단계뿐이다.
import raw from './data.json'
const D = raw as any
type Row = Record<string, any>
export type Role = 'customer' | 'partner' | 'admin'
const VN = (d = new Date()) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10)
export const st = { role: 'customer' as Role, stage: 0, run: 0, date: '', time: '', extra: '', review: '', read: {} as Row, closes: Date.now() + 100 * 60e3 }
const KEY = 'care-preview'
export const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(st)) } catch { /* 저장이 막힌 브라우저 */ } }
export const reset = () => { Object.assign(st, { role: 'customer', stage: 0, run: 0, date: '', time: '', extra: '', review: '', read: {}, closes: Date.now() + 100 * 60e3 }); save() }
try { Object.assign(st, JSON.parse(sessionStorage.getItem(KEY) ?? '{}')) } catch { /* 새로 시작 */ }
let changed = () => {}
export const onStage = (f: () => void) => { changed = f }
export const run = () => D.runs[st.run]

const shift = Math.round((Date.parse(VN()) - Date.parse(D.today)) / 864e5)
const move = (s: string) => s.replace(/20\d\d-\d\d-\d\d(?=["T])/g, (d) => new Date(Date.parse(d) + shift * 864e5).toISOString().slice(0, 10))
const esc = (s: string) => JSON.stringify(s).slice(1, -1)
function read(i: number) {
  const r = run()
  let s = JSON.stringify(D.bodies[i]).replaceAll(D.closes, '@@CLOSES@@').replaceAll(r.slot_start, '@@SLOT@@')
  s = move(s).replaceAll('@@CLOSES@@', new Date(st.closes).toISOString())
    .replaceAll('@@SLOT@@', st.date ? new Date(`${st.date}T${st.time}:00+07:00`).toISOString() : r.slot_start)
    .replaceAll('@@EXTRA@@', () => esc(st.extra) as any).replaceAll('@@REVIEW@@', () => esc(st.review) as any)
  return JSON.parse(s)
}
const no = (error = 'preview') => ({ status: 409, body: { error } })
const ok = (body: any = { ok: true }) => ({ status: 200, body })
const hours = (a: Row, b: Row) => { const r = Math.PI / 180, x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2; return Math.round(12742 * Math.asin(Math.sqrt(x)) * 10) / 10 }
const boot = () => {
  const b = read(D.common['/bootstrap'])
  b.map = { tiles: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', attribution: '미리보기에서는 지도 배경이 나오지 않습니다' }
  const T: Row = {
    preview: ['미리보기에서는 저장되지 않습니다. 위 안내의 예시 거래만 끝까지 진행할 수 있습니다.', 'Bản xem thử không lưu thao tác này. Hãy làm theo hướng dẫn phía trên.'],
    preview_product: ['미리보기에서는 Phú Mỹ Hưng 정비소의 엔진오일 교체를 예약해 주세요.', 'Bản xem thử chỉ đặt được dịch vụ thay dầu tại Gara Demo Phú Mỹ Hưng.'],
    preview_car: ['미리보기에서는 Toyota Vios를 선택해 주세요.', 'Bản xem thử chỉ dùng xe Toyota Vios.'],
    preview_once: ['예시 예약이 이미 있습니다. 다시 하려면 위의 "처음부터"를 누르세요.', 'Đã có lịch hẹn mẫu.'],
    preview_extra: ['미리보기에서는 부품비 450.000, 공임 100.000을 입력해 주세요.', 'Nhập phụ tùng 450.000 và tiền công 100.000.'],
    preview_repair: ['이번에는 "추가 정비 요청"을 눌러 고객 승인 과정을 확인해 보세요.', 'Hãy chọn "Đề xuất phát sinh".'],
    preview_pay: ['미리보기에서는 금액을 그대로 두고 현금으로 등록해 주세요.', 'Giữ nguyên số tiền và chọn tiền mặt.'],
    preview_star: ['미리보기에서는 모든 항목을 별 5개로 선택해 주세요.', 'Hãy chọn 5 sao cho tất cả.'],
  }
  b.translations = Object.entries(T).flatMap(([k, [ko, vi]]) => [{ lang: 'ko', key: 'err.' + k, value: ko }, { lang: 'vi', key: 'err.' + k, value: vi }])
  return b
}
function search(u: URL, m: Row) {
  const p = u.searchParams, c = p.get('category'), bt = read(D.common['/bootstrap'])
  const rg = bt.regions.find((r: Row) => String(r.id) === p.get('region'))
  const at = rg ?? bt.regions[0], text = (p.get('q') ?? '').toLowerCase()
  const shops = (read(m['customer/shops' + (c ? `?category=${c}` : '')]).shops as Row[]).filter((s) => (!rg || s.region_id === rg.id) && (!p.get('kind') || s.kind === p.get('kind')) && (p.get('ev') !== '1' || s.ev) && (p.get('verified') !== '1' || s.verified)
    && (!p.get('max') || (s.from_price != null && s.from_price <= Number(p.get('max')))) && (!p.get('brand') || s.brands.some((x: string) => x.toLowerCase() === p.get('brand')!.toLowerCase()))
    && (!text || JSON.stringify([s.name, s.address, read(m['customer/shops/' + s.id]).products.map((x: Row) => [x.name_ko, x.name_vi])]).toLowerCase().includes(text))).map((s) => ({ ...s, km: hours(at, s) }))
  const by: Row = { distance: (s: Row) => s.km, price: (s: Row) => s.from_price ?? 1e15, rating: (s: Row) => -(s.stats.rating ?? 0), recommended: (s: Row) => -s.recommended }
  const f = by[p.get('sort') ?? 'distance']
  return { shops: shops.sort((a, b) => f(a) - f(b) || a.km - b.km), center: { lat: at.lat, lng: at.lng } }
}
function get(u: URL): { status: number; body: any } {
  const path = u.pathname.slice(4), m = run().stages[st.stage], role = st.role, p = u.searchParams
  if (path === '/bootstrap') return ok(boot())
  if (path === '/home') return ok(read(D.common['/home?region=' + p.get('region')] ?? D.common['/home?region=1']))
  if (path === '/me') { const v = read(m[role + '/me']); if (st.read[role] === st.stage) v.unread = 0; return ok(v) }
  if (path === '/shops') return ok(search(u, m))
  const sl = /^\/shops\/([^/]+)\/slots$/.exec(path)
  if (sl) {
    const date = p.get('date')!, now = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16)
    return ok({ today: VN(), slots: (D.slots[`${sl[1]}|${p.get('product') ?? ''}|${new Date(date).getUTCDay()}`] ?? []).map((time: string) => ({ time, left: date === VN() && time <= now ? 0 : 2 })) })
  }
  if (path === '/partner/bookings') {
    const s = p.get('status')?.split(','), d = p.get('date')
    return ok(read(m['partner/partner/bookings']).filter((b: Row) => (!s || s.includes(b.status)) && (!d || VN(new Date(b.slot_start)) === d)))
  }
  const ls = /^\/admin\/list\/(\w+)$/.exec(path)
  if (ls) {
    const s = p.get('status')?.split(',').filter(Boolean) ?? [], text = (p.get('q') ?? '').toLowerCase()
    return ok(read(m['admin' + path]).filter((r: Row) => (!s.length || s.includes(r.status)) && (!text || JSON.stringify(r).toLowerCase().includes(text))))
  }
  if (path === '/admin/kpi') return ok(read(m['admin/admin/kpi?days=' + p.get('days')]))
  if (path === '/partner/settlement') {
    const k = Object.keys(m).find((x) => x.startsWith('partner/partner/settlement'))!, v = read(m[k])
    return p.get('month') === VN().slice(0, 7) || !Array.isArray(v.rows) ? ok(v) : ok({ ...v, rows: [] })
  }
  const i = m[role + path + u.search] ?? m[role + path] ?? m['customer' + path]
  return i == null ? { status: 404, body: { error: 'not_found' } } : ok(read(i))
}
function next(body: any = { ok: true }) { st.stage++; save(); setTimeout(changed); return ok(body) }
function write(path: string, b: Row) {
  const r = run(), s = st.stage, P = `/partner/bookings/${r.id}`, C = `/bookings/${r.id}`
  if (path === '/notifications/read') { st.read[st.role] = s; save(); return ok() }
  if (path === '/auth/elevate') return ok()
  if (path === '/bookings') {
    if (b.product_id !== D.product) return no('preview_product')
    if (b.vehicle_id !== D.car) return no('preview_car')
    if (s) return no('preview_once')
    const i = D.runs.findIndex((x: Row) => [...x.options].join() === [...b.options].sort().join())
    Object.assign(st, { run: i, date: b.date, time: b.time })
    return next({ id: run().id })
  }
  if (path === P + '/move') {
    if ((s === 1 && b.to === 'confirmed') || (s === 3 && b.to === 'inspecting') || (s === 6 && b.to === 'completed')) return next()
    return no(s === 4 && b.to === 'in_repair' ? 'preview_repair' : 'preview')
  }
  if (path === P + '/checkin' && s === 2) return b.code === r.code ? next() : { status: 400, body: { error: 'checkin_wrong' } }
  if (path === P + '/extras' && s === 4) { if (b.parts !== 450000 || b.labor !== 100000) return no('preview_extra'); st.extra = b.description; return next() }
  if (path === `${C}/extras/${r.extra}` && s === 5 && b.approve) return next()
  if (path === P + '/payment' && s === 7) return b.amount === r.total + 550000 && !b.discount && b.method === 'cash' ? next() : no('preview_pay')
  if (path === C + '/confirm-payment' && s === 8) return next()
  if (path === C + '/review' && s === 9) { if (['price', 'quality', 'kindness', 'punctual', 'clean', 'overall'].some((k) => b[k] !== 5)) return no('preview_star'); st.review = b.body ?? ''; return next() }
  if (path === '/admin/commissions/' + r.commission && s === 10 && b.action === 'paid') return next()
  return no()
}
const real = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const url = String(input)
  if (!url.startsWith('/api/')) return real(input, init)
  const u = new URL(url, 'http://x'), m = init?.method ?? 'GET'
  await new Promise((r) => setTimeout(r, 120))
  const a = m === 'GET' ? get(u) : write(u.pathname.slice(4), typeof init?.body === 'string' ? JSON.parse(init.body) : {})
  return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } })
}
