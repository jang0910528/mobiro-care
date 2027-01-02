import assert from 'node:assert/strict'
import { bookedCar } from '../shared/check.ts'
import { after, before, describe, it } from 'node:test'
import { admin, app, cfg, checkBooking, Client, customer, elevate, expert, key, model, one, openCheck, png, pool, q } from './helpers.ts'
import { BASE_PHOTOS, itemsFor, type Checklist } from '../shared/inspection.ts'
import { showroomOf } from '../shared/showroom.ts'
const { runCheckJobs } = await import('../server/check/jobs.ts')

after(async () => { await app.close(); await pool.end() })
type Pro = Awaited<ReturnType<typeof expert>>
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
const row = async (id: string) => (await one('SELECT * FROM check_bookings WHERE id=$1', [id]))!
const ins = async (id: string) => (await one('SELECT * FROM check_inspections WHERE booking_id=$1', [id]))!
const at = (id: string, p = '') => `/check/pro/bookings/${id}/inspection${p}`
const D = 'device-aaaaaaaa'
const SIGN = { device: D, name: 'Lê Minh', signature: 'M1 1L20 20', agree: true }
let adm: Client, e: Pro, list: Checklist, version: number, slot = 0

/** 입금까지 끝나고 지금 시작할 수 있는 예약 */
async function ready(over: any = {}) {
  const x = await checkBooking(e, 'accepted', { date: new Date(Date.now() + (3 + slot++) * 864e5).toISOString().slice(0, 10), ...over })
  await adm.ok('POST', `/admin/check/bookings/${x.id}/payment`, { amount: (await row(x.id)).total, bank_ref: key() })
  await q(`UPDATE check_bookings SET slot_start=now()+interval '30 minutes', slot_end=now()+interval '150 minutes' WHERE id=$1`, [x.id])
  return x
}
const start = (id: string, device = D) => e.post(at(id, '/start'), { device, version, at: new Date().toISOString(), lang: 'vi', guide: 2 })
const answer = (id: string, answers: any[], device = D) => e.put(at(id, '/answers'), { device, answers })
const A = (item: string, a = 'ok', over = {}) => ({ item, answer: a, phrases: [], note: '', cost_min: null, cost_max: null, rev: 1, ...over })
async function photo(id: string, item: string, over: { pid?: string; device?: string; as?: Client } = {}) {
  const B = 'xxBOUNDARYxx', data = await png()
  return (over.as ?? e).call('POST', at(id, `/photos/${over.pid ?? key()}?item=${item}&device=${over.device ?? D}`), Buffer.concat([Buffer.from(`--${B}\r\ncontent-disposition: form-data; name="file"; filename="a.png"\r\ncontent-type: image/png\r\n\r\n`), data, Buffer.from(`\r\n--${B}--\r\n`)]), { 'content-type': `multipart/form-data; boundary=${B}` })
}
const info = (id: string, over = {}) => e.put(at(id), { device: D, rev: 1, model_id: null, year: 2022, fuel: 'gasoline', odometer: 61_000, plate: '51K-123.45', vin: 'RLA1234567', summary: 'Xe chạy tốt, cần thay má phanh trước.', lang: 'vi', ...over })
/** 모든 항목을 채운다. over로 일부 답을 바꾼다 */
async function fill(id: string, over: Record<string, any> = {}, fuel = 'gasoline') {
  const all = itemsFor(list, fuel).map((i) => over[i.code] ?? A(i.code))
  for (let i = 0; i < all.length; i += 25) assert.equal((await answer(id, all.slice(i, i + 25))).status, 200)
  for (const p of BASE_PHOTOS) assert.equal((await photo(id, 'base:' + p)).status, 200)
  assert.equal((await info(id, { fuel })).status, 200)
}
async function published(over: Record<string, any> = {}) {
  const x = await ready()
  assert.equal((await start(x.id)).status, 200)
  await fill(x.id, over)
  await e.ok('POST', at(x.id, '/finish'), { device: D })
  await e.ok('POST', at(x.id, '/publish'), SIGN)
  return x
}
before(async () => {
  adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm)
  const c = (await one(`SELECT version, content FROM check_checklists WHERE status='active'`))!
  list = c.content; version = c.version
})

describe('현장 검수', () => {
  it('예약 1시간 전부터 담당 전문가만 시작한다', async () => {
    const x = await ready(), other = await expert(adm)
    await q(`UPDATE check_bookings SET slot_start=now()+interval '61 minutes' WHERE id=$1`, [x.id])
    err(await start(x.id), 409, 'too_early')
    await q(`UPDATE check_bookings SET slot_start=now()+interval '59 minutes' WHERE id=$1`, [x.id])
    err(await other.post(at(x.id, '/start'), { device: D, version, at: new Date().toISOString(), lang: 'vi' }), 404, 'not_found')
    err(await other.get(at(x.id)), 404, 'not_found')
    const pack = (await e.get(at(x.id))).json
    assert.equal(pack.inspection, null)
    assert.equal(itemsFor(pack.checklist.content, pack.booking.vehicle.fuel).length, 120)
    assert.ok(pack.booking.address && !('user_phone' in pack.booking) && !('user_name' in pack.booking) && !('seller_phone' in pack.booking))
    for (let i = 0; i < 2; i++) assert.equal((await start(x.id)).status, 200) // 다시 보내도 같다
    assert.equal((await row(x.id)).status, 'inspecting')
    assert.equal((await one('SELECT count(*) n FROM check_booking_events WHERE booking_id=$1 AND to_status=$2', [x.id, 'inspecting']))!.n, 1)
    assert.ok((await x.c.get(`/check/bookings/${x.id}`)).json.booking.started_at)
  })
  it('신청 때 묻지 않은 연식, 연료, 주행거리는 전문가가 적어야 끝나고 리포트에 나온다', async () => {
    const x = await ready({ year: undefined, fuel: undefined, mileage: undefined })
    await start(x.id); await fill(x.id)
    for (const lack of [{ year: null }, { fuel: null }, { odometer: null }]) { assert.equal((await info(x.id, { rev: Date.now(), ...lack })).status, 200); err(await e.post(at(x.id, '/finish'), { device: D }), 409, 'inspection_incomplete'); await new Promise((r) => setTimeout(r, 5)) }
    assert.equal((await x.c.get(`/check/bookings/${x.id}`)).json.booking.seen_year, null)
    assert.equal((await info(x.id, { rev: Date.now(), year: 2019, fuel: 'diesel' })).status, 200)
    await e.ok('POST', at(x.id, '/finish'), { device: D }); await e.ok('POST', at(x.id, '/publish'), SIGN)
    const r = (await x.c.get(`/check/bookings/${x.id}/report`)).json, c = r.report.content
    assert.deepEqual([c.inspected_vehicle.year, c.inspected_vehicle.fuel, c.odometer, c.vehicle.year], [2019, 'diesel', 61_000, null])
    assert.equal((await x.c.get(`/check/bookings/${x.id}`)).json.booking.seen_year, 2019)
    assert.equal(bookedCar(c.vehicle, c.inspected_vehicle, String), '')
    assert.equal(bookedCar({ ...c.vehicle, year: 2020, fuel: 'gasoline' }, c.inspected_vehicle, String), 'Toyota Vios 2020, gasoline')
    const pdf = await x.c.get(`/check/bookings/${x.id}/report.pdf?lang=ko`); assert.equal(pdf.status, 200)
  })
  it('같은 답을 다시 보내거나 늦게 도착해도 마지막 답이 남는다', async () => {
    const x = await ready(); await start(x.id)
    assert.equal((await answer(x.id, [A('frame1', 'caution', { note: 'mới', rev: 5 })])).status, 200)
    assert.equal((await answer(x.id, [A('frame1', 'ok', { rev: 4 })])).status, 200)
    assert.equal((await answer(x.id, [A('frame1', 'ok', { rev: 5 })])).status, 200)
    const got = (await e.get(at(x.id))).json.answers
    assert.deepEqual(got.map((a: any) => [a.item, a.answer, a.note, a.rev]), [['frame1', 'caution', 'mới', 5]])
    err(await answer(x.id, [A('nope1')]), 400, 'invalid_input')
    err(await answer(x.id, [A('frame1', 'na', { rev: 9 })]), 400, 'invalid_input')
  })
  it('다른 기기의 기록은 넘겨받기 전까지 거절한다', async () => {
    const x = await ready(), B = 'device-bbbbbbbb'; await start(x.id)
    err(await start(x.id, B), 409, 'other_device')
    err(await answer(x.id, [A('frame1')], B), 409, 'other_device')
    err(await photo(x.id, 'frame1', { device: B }), 409, 'other_device')
    await e.ok('POST', at(x.id, '/take-over'), { device: B })
    err(await answer(x.id, [A('frame1', 'defect')], D), 409, 'other_device')
    assert.equal((await answer(x.id, [A('frame1')], B)).status, 200)
    assert.deepEqual((await e.get(at(x.id))).json.answers.map((a: any) => a.answer), ['ok'])
  })
  it('사진은 한 번만 저장되고 항목당 6장까지다', async () => {
    const x = await ready(), pid = key()
    err(await photo(x.id, 'frame1'), 409, 'invalid_transition')
    await start(x.id)
    for (let i = 0; i < 2; i++) assert.equal((await photo(x.id, 'frame1', { pid })).status, 200)
    for (let i = 0; i < 5; i++) await photo(x.id, 'frame1')
    assert.equal((await one('SELECT count(*) n FROM check_photos WHERE booking_id=$1', [x.id]))!.n, 6)
    err(await photo(x.id, 'frame1'), 409, 'too_many_photos')
    err(await photo(x.id, 'base:nope'), 400, 'invalid_input')
    assert.equal((await e.del(at(x.id, `/photos/${pid}?device=${D}`))).status, 200)
    assert.equal((await e.del(at(x.id, `/photos/${pid}?device=${D}`))).status, 200)
    assert.equal((await photo(x.id, 'frame1')).status, 200)
    const y = await ready(); await start(y.id)
    err(await photo(y.id, 'frame1', { pid: (await one('SELECT id FROM check_photos WHERE booking_id=$1 AND removed_at IS NULL LIMIT 1', [x.id]))!.id }), 404, 'not_found')
    // 검수 사진은 시간당 업로드 제한에 넣지 않는다
    await q(`INSERT INTO files (owner_id,kind,mime,size,path) SELECT user_id,'check_photo','image/webp',1,'x' FROM check_experts, generate_series(1,60) WHERE id=$1`, [e.expertId])
    assert.equal((await e.upload('expert_photo', await png())).status, 200)
    err(await e.upload('check_photo', await png()), 400, 'invalid_input')
  })
  it('다 채우고 전송해야 끝내고 발행한다', async () => {
    const x = await ready(); await start(x.id)
    err(await e.post(at(x.id, '/finish'), { device: D }), 409, 'inspection_incomplete')
    await fill(x.id, { brake6: A('brake6', 'defect', { note: 'Mòn', cost_min: 1_200_000, cost_max: 1_800_000 }) })
    err(await e.post(at(x.id, '/publish'), SIGN), 409, 'invalid_transition')
    for (let i = 0; i < 2; i++) await e.ok('POST', at(x.id, '/finish'), { device: D })
    const due = (await ins(x.id)).report_due.getTime() - Date.now()
    assert.ok(due > 47.9 * 3600e3 && due <= 48 * 3600e3)
    assert.equal((await row(x.id)).status, 'reporting')
    err(await e.post(at(x.id, '/publish'), SIGN), 409, 'inspection_incomplete') // 이상 항목에 사진이 없다
    await photo(x.id, 'brake6')
    err(await e.post(at(x.id, '/publish'), { ...SIGN, signature: '<svg>' }), 400, 'invalid_input')
    err(await e.post(at(x.id, '/publish'), { ...SIGN, agree: false }), 400, 'invalid_input')
    err(await x.c.get(`/check/bookings/${x.id}/report`), 404, 'not_found')
    const file = (await one(`SELECT file_id FROM check_photos WHERE booking_id=$1 AND item='brake6'`, [x.id]))!.file_id
    assert.equal((await x.c.get(`/files/${file}`)).status, 404)
    await e.ok('POST', at(x.id, '/publish'), SIGN)
    assert.equal((await row(x.id)).status, 'completed')
    const r = (await x.c.get(`/check/bookings/${x.id}/report`)).json
    assert.deepEqual([r.report.edition, r.report.content.result.grade, r.report.content.result.caps, r.report.content.odometer, r.report.content.vehicle.mileage], [1, 'C', ['safety_defect'], 61_000, 58_320])
    const bad = r.report.content.sections.flatMap((s: any) => s.items).find((i: any) => i.code === 'brake6')
    assert.deepEqual([bad.answer, bad.note, bad.cost_max, bad.photos], ['defect', 'Mòn', 1_800_000, [file]])
    assert.deepEqual(r.report.private, { plate: '51K-123.45', vin: 'RLA1234567' })
    assert.equal(r.report.content.base_photos.length, 19)
    assert.equal((await x.c.get(`/files/${file}`)).status, 200)
    const other = await customer()
    err(await other.get(`/check/bookings/${x.id}/report`), 404, 'not_found')
    assert.equal((await other.get(`/files/${file}`)).status, 404)
    assert.equal((await new Client().get(`/files/${file}`)).status, 404)
    err(await answer(x.id, [A('frame1', 'ok', { rev: 99 })]), 409, 'invalid_transition')
    err(await e.del(at(x.id, `/photos/${key()}?device=${D}`)), 409, 'invalid_transition')
    err(await e.post(at(x.id, '/publish'), SIGN), 409, 'invalid_transition')
  })
  it('차종과 연료가 다르면 맞는 체크리스트로 바뀐다', async () => {
    const x = await ready(); await start(x.id)
    const total = (await row(x.id)).total
    await info(x.id, { model_id: await model('VF 8'), fuel: 'gasoline' })
    const p = (await e.get(at(x.id))).json
    assert.deepEqual([p.inspection.vehicle.model, p.inspection.vehicle.fuel], ['VF 8', 'ev'])
    await fill(x.id, {}, 'gasoline')
    await info(x.id, { model_id: await model('VF 8'), rev: 3 })
    err(await e.post(at(x.id, '/finish'), { device: D }), 409, 'inspection_incomplete')
    await answer(x.id, itemsFor(list, 'ev').filter((i) => i.section === 'ev').map((i) => A(i.code)))
    await e.ok('POST', at(x.id, '/finish'), { device: D }); await e.ok('POST', at(x.id, '/publish'), SIGN)
    const c = (await x.c.get(`/check/bookings/${x.id}/report`)).json.report.content
    assert.equal(c.sections.flatMap((s: any) => s.items).length, 120)
    assert.ok(!c.sections.some((s: any) => s.code === 'engine'))
    assert.equal((await row(x.id)).total, total)
  })
})
describe('새 판과 기한', () => {
  it('사유를 적고 새 판을 내며 바뀐 항목을 보여 준다', async () => {
    const x = await published()
    err(await answer(x.id, [A('body1', 'caution', { note: 'Xước', rev: 2 })]), 409, 'invalid_transition')
    await e.ok('POST', at(x.id, '/revise'), { device: 'device-cccccccc' })
    assert.equal((await answer(x.id, [A('body1', 'caution', { note: 'Xước', rev: 2 })], 'device-cccccccc')).status, 200)
    assert.equal((await x.c.get(`/check/bookings/${x.id}/report`)).json.report.edition, 1)
    err(await e.post(at(x.id, '/publish'), { ...SIGN, device: 'device-cccccccc' }), 400, 'reason_required')
    await e.ok('POST', at(x.id, '/publish'), { ...SIGN, device: 'device-cccccccc', reason: 'Bổ sung vết xước' })
    const r = (await x.c.get(`/check/bookings/${x.id}/report`)).json
    assert.deepEqual([r.report.edition, r.report.reason, r.changed, r.editions.length], [2, 'Bổ sung vết xước', ['body1'], 2])
    const old = (await x.c.get(`/check/bookings/${x.id}/report?edition=1`)).json
    assert.deepEqual([old.report.edition, old.changed, old.report.content.result.counts.caution], [1, [], 0])
    assert.equal((await row(x.id)).status, 'completed')
  })
  it('발행 7일 뒤에는 관리자가 요청해야 새 판을 낸다', async () => {
    const x = await published()
    await q(`UPDATE check_inspections SET published_at=now()-interval '7 days 1 minute' WHERE booking_id=$1`, [x.id])
    err(await e.post(at(x.id, '/revise'), { device: D }), 409, 'revise_closed')
    await adm.ok('POST', `/admin/check/bookings/${x.id}/request-revision`, { note: 'Bổ sung ảnh' })
    assert.equal((await e.get(`/check/pro/bookings/${x.id}`)).json.booking.revise_note, 'Bổ sung ảnh')
    assert.ok(!('revise_note' in (await x.c.get(`/check/bookings/${x.id}`)).json.booking))
    await e.ok('POST', at(x.id, '/revise'), { device: D })
    await e.ok('POST', at(x.id, '/publish'), { ...SIGN, reason: 'Theo yêu cầu' })
    assert.equal((await ins(x.id)).revise_requested_at, null)
  })
  it('상담 기간이 지나면 서로의 연락처를 숨긴다', async () => {
    const x = await published()
    const see = async () => { const a = (await x.c.get(`/check/bookings/${x.id}`)).json.booking, b = (await e.get(`/check/pro/bookings/${x.id}`)).json.booking; return [!!a.expert_phone, !!b.user_phone, !!b.address, !!b.seller_phone] }
    assert.deepEqual(await see(), [true, true, true, true])
    await q(`UPDATE users SET contact_phone='+84901777888',phone=NULL WHERE id=(SELECT user_id FROM check_experts WHERE id=$1)`, [e.expertId])
    assert.equal((await x.c.get(`/check/bookings/${x.id}`)).json.booking.expert_phone, '+84901777888', '잘로로 가입한 전문가는 적은 연락처를 보인다')
    await q(`UPDATE check_inspections SET call_until=now()-interval '1 second' WHERE booking_id=$1`, [x.id])
    assert.deepEqual(await see(), [false, false, false, false])
  })
  it('늦은 시작과 리포트를 한 번만 알리고 관리자 할 일에 올린다', async () => {
    const x = await ready(), y = await ready()
    await q(`UPDATE check_bookings SET slot_start=now()-interval '31 minutes' WHERE id=$1`, [x.id])
    await start(y.id); await fill(y.id); await e.ok('POST', at(y.id, '/finish'), { device: D })
    await q(`UPDATE check_inspections SET report_due=now()+interval '11 hours' WHERE booking_id=$1`, [y.id])
    const before = (await adm.ok('GET', '/admin/check/todo'))
    await runCheckJobs(); await runCheckJobs()
    const types = async (id: string) => (await q('SELECT type FROM notifications WHERE link=$1', [`/pro/bookings/${id}`])).map((n: any) => n.type)
    assert.equal((await types(x.id)).filter((t) => t === 'check_pro_start_late').length, 1)
    assert.equal((await types(y.id)).filter((t) => t === 'check_pro_report_soon').length, 1)
    await q(`UPDATE check_inspections SET report_due=now()-interval '1 minute' WHERE booking_id=$1`, [y.id])
    const now = (await adm.ok('GET', '/admin/check/todo'))
    assert.ok(now.overdue >= 1); assert.equal(now.report_late, before.report_late + 1)
    assert.ok((await adm.ok('GET', '/admin/check/bookings?todo=report_late')).some((b: any) => b.id === y.id))
    // 리포트 작성 중에도 관리자는 환불하고 취소할 수 있다
    await adm.ok('POST', `/admin/check/bookings/${y.id}/cancel`, { reason: 'Quá hạn', refund: 1_200_000 })
    assert.deepEqual([(await row(y.id)).status, (await row(y.id)).refund_due], ['cancelled', 1_200_000])
    err(await e.post(at(y.id, '/publish'), SIGN), 409, 'invalid_transition')
  })
  it('검수 중에 정지된 전문가도 끝낼 수 있다', async () => {
    const x = await ready(); await start(x.id)
    await adm.ok('POST', `/admin/check/experts/${e.expertId}`, { status: 'suspended', note: 'Kiểm tra' })
    await fill(x.id); await e.ok('POST', at(x.id, '/finish'), { device: D }); await e.ok('POST', at(x.id, '/publish'), SIGN)
    await adm.ok('POST', `/admin/check/experts/${e.expertId}`, { status: 'approved' })
  })
  it('탈퇴하면 번호판, 차대번호와 그 사진을 지우고 검수 내용은 남긴다', async () => {
    const x = await published()
    const n = async (item: string) => (await one(`SELECT count(*) n FROM check_photos p JOIN files f ON f.id=p.file_id WHERE booking_id=$1 AND item=$2`, [x.id, item]))!.n
    assert.equal(await n('base:vin'), 1)
    assert.equal((await x.c.del('/me')).status, 200)
    const r = (await one('SELECT content, private FROM check_reports WHERE booking_id=$1', [x.id]))!
    assert.deepEqual([r.private, r.content.result.grade], [{}, 'A'])
    assert.deepEqual([await n('base:vin'), await n('base:cover'), await n('base:front'), await n('base:rear'), await n('base:dash')], [0, 0, 0, 0, 1])
    assert.deepEqual([(await ins(x.id)).plate, (await ins(x.id)).vin], ['', ''])
  })
})
describe('답을 고친 항목', () => {
  it('정상으로 되돌린 항목의 문구와 수리비는 리포트에 싣지 않는다', async () => {
    const sec = list.sections.find((x) => x.code === 'brake') ?? list.sections[1], code = sec.items[0].code
    // 화면에서 보이지 않는 수리비가 거꾸로 적혀 있어도 발행을 막지 않는다
    const x = await published({ [code]: A(code, 'ok', { phrases: [sec.phrases[0].code], cost_min: 2_000_000, cost_max: 1_000_000 }) })
    const c = (await x.c.get(`/check/bookings/${x.id}/report`)).json.report.content
    const i = c.sections.flatMap((s: any) => s.items).find((i: any) => i.code === code)
    assert.deepEqual([i.answer, i.phrases, i.cost_min, i.cost_max], ['ok', [], null, null])
  })
})

describe('문제 제기', () => {
  const dispute = (x: { c: Client; id: string }, over = {}) => x.c.post(`/check/bookings/${x.id}/dispute`, { reason: 'Phanh kêu nhưng báo cáo ghi bình thường', photos: [], ...over })
  const resolve = (id: string, b: any) => adm.post(`/admin/check/bookings/${id}/resolve`, { note: 'Đã xem xét', refund: 0, ...b })
  const pay = async (id: string) => ({ status: (await row(id)).status, due: (await row(id)).refund_due })
  it('발행 후 7일까지 한 번만 하고, 관리자가 유지로 끝낸다', async () => {
    const late = await published()
    await q(`UPDATE check_inspections SET dispute_until=now()-interval '1 second' WHERE booking_id=$1`, [late.id])
    err(await dispute(late), 409, 'dispute_closed')
    const x = await published(), other = await customer()
    const photo = (await x.c.upload('check_dispute', await png())).json.id
    assert.equal((await other.post(`/check/bookings/${x.id}/dispute`, { reason: 'Không phải của tôi', photos: [] })).status, 404)
    assert.equal((await dispute(x, { photos: [photo] })).status, 200)
    err(await dispute(x), 409, 'invalid_transition')
    assert.equal((await e.get(`/files/${photo}`)).status, 200)
    assert.equal((await other.get(`/files/${photo}`)).status, 404)
    assert.ok((await adm.ok('GET', '/admin/check/bookings?status=disputed')).some((b: any) => b.id === x.id))
    assert.equal((await x.c.get(`/check/bookings/${x.id}`)).json.booking.expert_phone, null)
    err(await x.c.post(`/check/bookings/${x.id}/review`, { rating: 1, keywords: [], body: '', share_result: false }), 409, 'invalid_transition')
    await e.ok('POST', `/check/pro/bookings/${x.id}/dispute-reply`, { reply: 'Lúc kiểm tra không có tiếng kêu.' })
    assert.equal((await resolve(x.id, { outcome: 'keep' })).status, 200)
    const d = (await x.c.get(`/check/bookings/${x.id}`)).json.dispute
    assert.deepEqual([(await row(x.id)).status, d.outcome, d.note, d.reply], ['completed', 'keep', 'Đã xem xét', 'Lúc kiểm tra không có tiếng kêu.'])
    assert.equal((await q('SELECT 1 FROM notifications WHERE type=$1 AND (link=$2 OR link=$3)', ['check_dispute_keep', `/bookings/${x.id}`, `/pro/bookings/${x.id}`])).length, 2)
    err(await dispute(x), 409, 'invalid_transition')
  })
  const say = (x: { c: Client; id: string }, solved: boolean, note = '') => x.c.post(`/check/bookings/${x.id}/dispute-result`, { solved, note })
  const reply = (id: string) => e.ok('POST', `/check/pro/bookings/${id}/dispute-reply`, { reply: 'Đã kiểm tra lại.' })
  const todo = async (id: string) => (await adm.ok('GET', '/admin/check/bookings?todo=disputes')).some((b: any) => b.id === id)
  const step = async (id: string) => { const b = (await e.get(`/check/pro/bookings/${id}`)).json.booking; return [b.dispute_step, b.dispute_answered] }
  it('고객이 해결됐다고 하면 관리자 없이 완료되고 정산이 풀린다', async () => {
    const x = await published(), other = await customer()
    err(await say(x, true), 409, 'invalid_transition')
    await dispute(x); assert.deepEqual(await step(x.id), ['expert', false])
    err(await say(x, false), 409, 'invalid_transition') // 전문가가 답하기 전에는 관리자에게 넘기지 않는다
    await reply(x.id); assert.deepEqual([await step(x.id), await todo(x.id)], [['customer', true], false])
    err(await other.post(`/check/bookings/${x.id}/dispute-result`, { solved: true }), 404, 'not_found')
    err(await e.post(`/check/bookings/${x.id}/dispute-result`, { solved: true }), 404, 'not_found')
    const rs = await Promise.all([say(x, true), say(x, true)])
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409])
    const got = (await x.c.get(`/check/bookings/${x.id}`)).json
    assert.deepEqual([got.booking.status, got.booking.refund_due, got.booking.dispute_step, got.dispute.outcome, !!got.dispute.resolved_at], ['completed', 0, null, 'solved', true])
    assert.equal((await e.get(`/check/pro/bookings/${x.id}`)).json.pay.state, 'ready')
    assert.equal((await q(`SELECT 1 FROM notifications WHERE type='check_dispute_solved' AND link=$1`, [`/pro/bookings/${x.id}`])).length, 1)
    err(await dispute(x), 409, 'invalid_transition'); err(await resolve(x.id, { outcome: 'keep' }), 409, 'invalid_transition')
  })
  it('해결되지 않았다고 하거나 3일 동안 멈춰 있으면 관리자의 할 일에 올라간다', async () => {
    const x = await published(); await dispute(x); await reply(x.id)
    assert.equal((await say(x, false, 'Phanh vẫn kêu')).status, 200); err(await say(x, false), 409, 'invalid_transition')
    assert.deepEqual([await step(x.id), await todo(x.id)], [['admin', true], true])
    const d = (await adm.ok('GET', `/admin/check/bookings/${x.id}`)).dispute; assert.deepEqual([!!d.unsolved_at, d.unsolved_note, d.outcome], [true, 'Phanh vẫn kêu', null])
    assert.equal((await resolve(x.id, { outcome: 'keep' })).status, 200); assert.equal(await todo(x.id), false)
    // 고객이 답하지 않을 때
    const y = await published(); await dispute(y); await reply(y.id)
    await q(`UPDATE check_disputes SET created_at=now()-interval '5 days', replied_at=now()-interval '71 hours' WHERE booking_id=$1`, [y.id]); assert.equal(await todo(y.id), false)
    await q(`UPDATE check_disputes SET replied_at=now()-interval '73 hours' WHERE booking_id=$1`, [y.id]); assert.equal(await todo(y.id), true)
    assert.equal((await say(y, true)).status, 200) // 늦게라도 고객이 끝낼 수 있다
    // 전문가가 답하지 않을 때
    const z = await published(); await dispute(z); assert.equal(await todo(z.id), false)
    await q(`UPDATE check_disputes SET created_at=now()-interval '73 hours' WHERE booking_id=$1`, [z.id]); assert.deepEqual([await step(z.id), await todo(z.id)], [['admin', false], true])
  })
  it('새 판을 내도 답한 것으로 본다', async () => {
    const x = await published(); await dispute(x)
    await e.ok('POST', at(x.id, '/revise'), { device: D }); await e.ok('POST', at(x.id, '/publish'), { ...SIGN, reason: 'Bổ sung' })
    assert.deepEqual(await step(x.id), ['customer', true]); assert.equal((await say(x, true)).status, 200)
  })
  it('분쟁 중에도 새 판을 낼 수 있고, 수정 요청으로 끝낼 수 있다', async () => {
    const x = await published(); await dispute(x)
    await e.ok('POST', at(x.id, '/revise'), { device: D })
    await e.ok('POST', at(x.id, '/publish'), { ...SIGN, reason: 'Bổ sung' })
    assert.equal((await row(x.id)).status, 'disputed')
    assert.equal((await resolve(x.id, { outcome: 'revise', note: 'Thêm ảnh phanh' })).status, 200)
    assert.deepEqual([(await row(x.id)).status, (await ins(x.id)).revise_note], ['completed', 'Thêm ảnh phanh'])
  })
  it('일부 환불하면 완료로, 전액 환불하면 취소로 끝나고 정정해도 금액이 맞는다', async () => {
    const x = await published(); await dispute(x)
    err(await resolve(x.id, { outcome: 'refund', refund: 0 }), 400, 'invalid_input')
    err(await resolve(x.id, { outcome: 'refund', refund: 1_200_001 }), 409, 'refund_exceeds')
    const plain = await admin()
    err(await plain.post(`/admin/check/bookings/${x.id}/resolve`, { outcome: 'refund', refund: 300_000, note: 'Đã xem xét' }), 403, 'elevation_required')
    assert.equal((await resolve(x.id, { outcome: 'refund', refund: 300_000 })).status, 200)
    assert.deepEqual(await pay(x.id), { status: 'completed', due: 300_000 })
    await x.c.ok('POST', `/check/bookings/${x.id}/refund-account`, { refund_account: 'VCB 001122 PHAM HOA' })
    await adm.ok('POST', `/admin/check/bookings/${x.id}/refund`, { amount: 250_000, bank_ref: 'R-' + x.id })
    const l = (await one(`SELECT id FROM check_ledger WHERE booking_id=$1 AND kind='refund'`, [x.id]))!.id
    await adm.ok('POST', `/admin/check/bookings/${x.id}/reverse`, { ledger_id: l, note: 'Nhập nhầm', amount: 200_000 })
    assert.equal((await pay(x.id)).due, 100_000)
    await adm.ok('POST', `/admin/check/bookings/${x.id}/refund`, { amount: 100_000, bank_ref: 'R2-' + x.id })
    assert.equal((await pay(x.id)).due, 0)
    const y = await published(); await dispute(y)
    await resolve(y.id, { outcome: 'refund', refund: 1_200_000 })
    assert.deepEqual(await pay(y.id), { status: 'cancelled', due: 1_200_000 })
    assert.equal((await y.c.get(`/check/bookings/${y.id}/report`)).status, 200)
  })
  it('고치는 중에 전액 환불로 끝나면 고치기도 끝난다', async () => {
    const x = await published(); await dispute(x)
    await e.ok('POST', at(x.id, '/revise'), { device: D })
    await adm.ok('POST', `/admin/check/bookings/${x.id}/request-revision`, { note: 'Thêm ảnh' })
    assert.equal((await resolve(x.id, { outcome: 'refund', refund: 1_200_000 })).status, 200)
    const i = await ins(x.id)
    assert.deepEqual([(await row(x.id)).status, i.revising_at, i.revise_requested_at], ['cancelled', null, null])
  })
  it('문제 제기와 관리자 처리가 겹쳐도 상태는 하나다', async () => {
    const x = await published(); await dispute(x)
    const rs = await Promise.all([resolve(x.id, { outcome: 'refund', refund: 100_000 }), resolve(x.id, { outcome: 'keep' })])
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409])
    const y = await published()
    const ds = await Promise.all([dispute(y), dispute(y)])
    assert.deepEqual(ds.map((r) => r.status).sort(), [200, 409])
  })
})
describe('후기와 추천', () => {
  const review = (x: { c: Client; id: string }, over = {}) => x.c.post(`/check/bookings/${x.id}/review`, { rating: 4, keywords: ['thorough'], body: 'Rất kỹ', share_result: false, ...over })
  it('완료 하루 뒤 후기를 쓰지 않은 고객에게 한 번만 부탁한다', async () => {
    const x = await published(), y = await published(), old = await published(), open = await published()
    const asked = async (b: { id: string }) => (await q(`SELECT link,params->>'code' AS code FROM notifications WHERE type='check_review_ask' AND link LIKE $1`, [`/bookings/${b.id}%`]))
    const done = (b: { id: string }, ago: string) => q(`UPDATE check_booking_events SET at=now()-$2::interval WHERE booking_id=$1 AND to_status='completed'`, [b.id, ago])
    await done(x, '23 hours'); await done(y, '25 hours'); await done(old, '15 days'); await done(open, '25 hours')
    assert.equal((await review(y)).status, 200)
    assert.equal((await open.c.post(`/check/bookings/${open.id}/dispute`, { reason: 'Lốp khác báo cáo', photos: [] })).status, 200)
    await runCheckJobs()
    assert.deepEqual([await asked(x), await asked(y), await asked(old), await asked(open)].map((n) => n.length), [0, 0, 0, 0])
    await done(x, '25 hours'); await Promise.all([runCheckJobs(), runCheckJobs()]); await runCheckJobs()
    assert.deepEqual(await asked(x), [{ link: `/bookings/${x.id}#review`, code: (await row(x.id)).code }])
    // 다음 시험의 평점에 섞이지 않게 지운다
    await q('DELETE FROM check_reviews WHERE booking_id=$1', [y.id])
  })
  it('사진을 붙여 쓰고 고친다. 뺀 사진은 지워지고 숨기면 사진도 닫힌다', async () => {
    const x = await published(), guest = new Client(), up = async (c: Client) => (await c.upload('check_review', await png())).json.id as string
    const [a, b, d] = [await up(x.c), await up(x.c), await up(x.c)], other = await up(e)
    assert.equal((await guest.get('/files/' + a)).status, 404)
    err(await review(x, { photos: [other] }), 400, 'invalid_file'); err(await review(x, { photos: [a, b, a, b, a, b] }), 400, 'invalid_input')
    assert.equal(await one('SELECT 1 FROM check_reviews WHERE booking_id=$1', [x.id]), undefined)
    assert.equal((await review(x, { photos: [a, b] })).status, 200); assert.equal((await guest.get('/files/' + a)).status, 200)
    const put = (c: Client, over = {}) => c.put(`/check/bookings/${x.id}/review`, { rating: 2, keywords: [], body: 'Sửa lại', share_result: true, photos: [b, d], ...over })
    err(await put(e), 404, 'not_found'); assert.equal((await put(x.c)).status, 200)
    const mine = (await x.c.get(`/check/bookings/${x.id}`)).json.review; assert.deepEqual([mine.rating, mine.body, !!mine.edited_at], [2, 'Sửa lại', true]); assert.deepEqual(new Set(mine.photos.map((p: any) => p.id)), new Set([b, d]))
    assert.equal((await guest.get('/files/' + a)).status, 404); assert.equal(await one('SELECT 1 FROM files WHERE id=$1', [a]), undefined)
    const seen = (await guest.get('/check/experts/' + e.expertId)).json.reviews.find((r: any) => r.id === mine.id); assert.deepEqual([seen.edited, seen.by_mobiro, seen.photos.length], [true, false, 2])
    await adm.ok('POST', `/admin/check/reviews/${mine.id}`, { hidden: true, reason: 'x' }); assert.equal((await guest.get('/files/' + b)).status, 404); assert.equal((await x.c.get('/files/' + b)).status, 200); err(await put(x.c), 409, 'invalid_transition')
    await q('DELETE FROM check_reviews WHERE booking_id=$1', [x.id])
  })
  it('관리자가 앱 밖에서 받은 후기를 올린다. 표시가 붙고 평균 별점에는 들어가지 않는다', async () => {
    const guest = new Client(), pic = (await adm.upload('check_review', await png())).json.id, card = async () => (await guest.get('/check/experts/' + e.expertId)).json, was = (await card()).expert.stats
    const v = { name: 'Nguyễn Văn An', make: 'Mazda', model: 'CX-5', year: 2020, expert_id: e.expertId, rating: 5, keywords: ['kind'], body: 'Rất hài lòng', photos: [pic], source: 'zalo', date: '2026-01-05', confirmed: true }
    err(await guest.post('/admin/check/reviews', v), 401, 'login_required'); assert.equal((await e.post('/admin/check/reviews', v)).status, 403)
    err(await adm.post('/admin/check/reviews', { ...v, confirmed: false }), 400, 'invalid_input'); err(await adm.post('/admin/check/reviews', { ...v, date: '2099-01-01' }), 400, 'review_future')
    const { id } = await adm.ok('POST', '/admin/check/reviews', v), find = async (s = '') => (await guest.get('/check/reviews' + s)).json
    const got = (await find('?make=Mazda')).reviews; assert.equal(got.length, 1); assert.deepEqual([got[0].author, got[0].model, got[0].year, got[0].by_mobiro, got[0].photos], ['N**', 'Mazda CX-5', 2020, true, [pic]]); assert.ok((await find()).makes.includes('Mazda')); assert.ok(!JSON.stringify(got).includes('Văn An'))
    assert.equal((await guest.get('/files/' + pic)).status, 200); const now = await card(); assert.deepEqual(now.expert.stats, was); assert.ok(now.reviews.some((r: any) => r.id === id))
    await adm.ok('PUT', `/admin/check/reviews/${id}`, { ...v, expert_id: null, rating: 4, photos: [] }); assert.equal((await find('?make=Mazda')).reviews[0].rating, 4); assert.ok(!(await card()).reviews.some((r: any) => r.id === id))
    const own = await published(); await review(own); const rid = (await one('SELECT id FROM check_reviews WHERE booking_id=$1', [own.id]))!.id; err(await adm.put(`/admin/check/reviews/${rid}`, v), 404, 'not_found'); await q('DELETE FROM check_reviews WHERE id=$1', [rid])
    const l = (await adm.get('/admin/check/reviews')).json.find((r: any) => r.id === id); assert.deepEqual([l.customer, l.code, l.manual.source], ['Nguyễn Văn An', null, 'zalo'])
    assert.equal((await one(`SELECT count(*)::int AS n FROM audit_logs WHERE target=$1 AND action IN ('check_review.add','check_review.edit')`, [id]))!.n, 2)
    await adm.ok('POST', `/admin/check/reviews/${id}`, { hidden: true, reason: 'x' }); assert.equal((await find('?make=Mazda')).reviews.length, 0); await q('DELETE FROM check_reviews WHERE id=$1', [id])
  })
  it('완료된 예약에 한 번 쓰고 이름과 등급 공개를 지킨다', async () => {
    const r = await ready()
    err(await review(r), 409, 'invalid_transition')
    const x = await published(), y = await published()
    assert.equal((await review(x)).status, 200)
    err(await review(x), 409, 'duplicate')
    err(await review(y, { keywords: ['nope'] }), 400, 'invalid_input')
    assert.equal((await review(y, { rating: 5, share_result: true })).status, 200)
    const pub = (await new Client().get(`/check/experts/${e.expertId}`)).json
    assert.deepEqual([pub.expert.stats.rating, pub.expert.stats.reviews], [4.5, 2])
    assert.ok(pub.expert.stats.completed >= 2)
    assert.deepEqual(pub.reviews.map((v: any) => [v.author, v.model, v.grade]), [['P**', 'Toyota Vios', 'A'], ['P**', 'Toyota Vios', null]])
    assert.ok(!JSON.stringify(pub.reviews).includes('Phạm Hoa') && !('user_id' in pub.reviews[0]) && !('booking_id' in pub.reviews[0]))
    // 홈의 후기: 실제 예약에 쓴 글만, 최신순으로, 이름은 가리고
    const seen = async () => (await new Client().ok('GET', '/check/reviews')).reviews
    const all = await seen()
    assert.deepEqual(all.slice(0, 2).map((v: any) => [v.author, v.make, v.model, v.year, v.rating, v.body, v.grade]), [['P**', 'Toyota', 'Toyota Vios', 2022, 5, 'Rất kỹ', 'A'], ['P**', 'Toyota', 'Toyota Vios', 2022, 4, 'Rất kỹ', null]])
    assert.ok(!JSON.stringify(all).includes('Phạm Hoa') && !('user_id' in all[0]) && !('booking_id' in all[0]))
    const back = async (sql: string) => { await q(sql, [x.id]); const n = (await seen()).length; return n }
    assert.equal(await back(`UPDATE check_bookings SET is_test=true WHERE id=$1`), all.length - 1)
    assert.equal(await back(`UPDATE check_bookings SET is_test=false WHERE id=$1`), all.length)
    assert.equal(await back(`UPDATE check_reviews SET body='  ' WHERE booking_id=$1`), all.length - 1)
    assert.equal(await back(`UPDATE check_reviews SET body='Rất kỹ', status='hidden' WHERE booking_id=$1`), all.length - 1)
    assert.equal(await back(`UPDATE check_reviews SET status='visible' WHERE booking_id=$1`), all.length)
    const id = pub.reviews[1].id, other = await expert(adm)
    err(await other.post(`/check/pro/reviews/${id}/reply`, { reply: 'Cảm ơn' }), 404, 'not_found')
    await e.ok('POST', `/check/pro/reviews/${id}/reply`, { reply: 'Cảm ơn anh' })
    err(await e.post(`/check/pro/reviews/${id}/reply`, { reply: 'Lần hai' }), 409, 'invalid_transition')
    await e.ok('POST', `/check/pro/reviews/${id}/report`, { reason: 'Sai sự thật' })
    assert.equal((await adm.ok('GET', '/admin/check/todo')).reviews, 1)
    err(await adm.post(`/admin/check/reviews/${id}`, { hidden: true, reason: '' }), 400, 'reason_required')
    await adm.ok('POST', `/admin/check/reviews/${id}`, { hidden: true, reason: 'Thông tin cá nhân' })
    const after = (await new Client().get('/check/experts')).json.experts.find((z: any) => z.id === e.expertId)
    assert.deepEqual([after.stats.rating, after.stats.reviews], [5, 1])
    assert.equal((await adm.ok('GET', '/admin/check/todo')).reviews, 0)
  })
  it('추천은 주력 제조사, 평점, 최근 검수 순이다', async () => {
    const mk = async (rating: number | null, brands = ['Toyota']) => {
      const p = await expert(adm, { brands })
      if (rating) {
        const { id } = await checkBooking(p)
        await q(`INSERT INTO check_reviews (booking_id,expert_id,user_id,rating) SELECT id,expert_id,user_id,$2 FROM check_bookings WHERE id=$1`, [id, rating])
      }
      return p.expertId
    }
    const none = await mk(null), low = await mk(2), top = await mk(5), kia = await mk(5, ['Kia'])
    const ids = (await new Client().get(`/check/experts?model=${await model('Vios')}&region=5`)).json.experts.map((z: any) => z.id).filter((z: string) => [none, low, top, kia].includes(z))
    assert.deepEqual(ids, [top, low, none, kia])
  })
})
describe('쇼룸: 발행한 리포트로 연다', () => {
  it('발행하면 고객이 쇼룸 알림을 받고, 본인만 열 수 있다', async () => {
    const x = await ready(); await start(x.id); await fill(x.id)
    assert.equal((await info(x.id, { rev: 5, color: 'red', gear: 'auto' })).status, 200)
    err(await info(x.id, { rev: 6, color: 'pink' }), 400, 'invalid_input')
    const url = `/check/bookings/${x.id}/showroom`
    err(await x.c.get(url), 404, 'not_found') // 발행 전
    await e.ok('POST', at(x.id, '/finish'), { device: D }); err(await x.c.get(url), 404, 'not_found')
    // 색과 변속기를 모르는 예전 앱이 다시 보내도 적어 둔 것은 남는다
    assert.equal((await info(x.id, { rev: 7 })).status, 200)
    await e.ok('POST', at(x.id, '/publish'), SIGN)
    const r = (await x.c.get(url)).json
    assert.deepEqual([r.showroom.color, r.showroom.gear, r.booking.expert_id, r.booking.reviewed, r.report.edition], ['red', 'auto', e.expertId, false, 1])
    assert.ok(r.report.content.base_photos.length > 5 && r.showroom.region_ko)
    assert.ok(!('private' in r.report) && !JSON.stringify(r).includes('RLA1234567') && !JSON.stringify(r).includes('51K-123.45'), '번호판과 차대번호가 섞임')
    err(await new Client().get(url), 401, 'login_required'); err(await e.get(url), 404, 'not_found')
    const n = (await q(`SELECT type FROM notifications WHERE link LIKE $1`, [`/bookings/${x.id}%`])).map((k) => k.type)
    assert.ok(n.includes('check_showroom_ready') && !n.includes('check_booking_completed'), n.join())
    const mine = (await x.c.get('/check/bookings')).json.find((b: any) => b.id === x.id); assert.equal(mine.reviewed, false)
    assert.ok(await one(`SELECT 1 FROM events WHERE name='check_showroom_viewed' AND ref_id=$1`, [x.id]))
  })
})
describe('촬영 가이드', () => {
  const old = ['cover', 'front', 'rear', 'left', 'right', 'seat_front', 'seat_rear', 'engine', 'dash', 'vin']
  it('8방향까지 다 찍거나 이유를 적어야 끝난다', async () => {
    const x = await ready(); await start(x.id); await fill(x.id)
    const gone = (await q(`SELECT id,item FROM check_photos WHERE booking_id=$1 AND item IN ('base:rear_left','base:trunk')`, [x.id]))
    for (const p of gone) await e.ok('DELETE', at(x.id, `/photos/${p.id}?device=${D}`))
    err(await e.post(at(x.id, '/finish'), { device: D }), 409, 'inspection_incomplete')
    err(await info(x.id, { rev: 5, skips: { trunk: 'because' } }), 400, 'invalid_input'); err(await info(x.id, { rev: 5, skips: { nope: 'locked' } }), 400, 'invalid_input')
    assert.equal((await info(x.id, { rev: 5, skips: { trunk: 'locked' } })).status, 200); err(await e.post(at(x.id, '/finish'), { device: D }), 409, 'inspection_incomplete')
    // 사진이 있는 곳의 이유는 리포트에 싣지 않는다
    assert.equal((await info(x.id, { rev: 6, skips: { trunk: 'locked', rear_left: 'no_access', front: 'too_dark' } })).status, 200); assert.equal((await info(x.id, { rev: 7 })).status, 200) // 예전 앱이 보내도 이유가 남는다
    assert.equal((await photo(x.id, 'base:under')).status, 200)
    err(await e.get(at(x.id, '/preview')), 409, 'invalid_transition')
    await e.ok('POST', at(x.id, '/finish'), { device: D })
    const pre = (await e.get(at(x.id, '/preview'))).json; assert.equal(pre.preview, true); assert.equal(pre.report.signature, undefined)
    err(await x.c.get(at(x.id, '/preview')), 404, 'no_expert'); assert.equal((await one('SELECT count(*) n FROM check_reports WHERE booking_id=$1', [x.id]))!.n, 0)
    await e.ok('POST', at(x.id, '/publish'), SIGN)
    const c = (await x.c.get(`/check/bookings/${x.id}/report`)).json.report.content
    assert.deepEqual(c.skipped, [{ item: 'rear_left', reason: 'no_access' }, { item: 'trunk', reason: 'locked' }]); assert.deepEqual(c, pre.report.content)
    assert.ok(c.base_photos.some((p: any) => p.item === 'under'))
  })
  it('예전 앱으로 시작한 검수는 처음의 10장으로 끝난다', async () => {
    const x = await ready(); await e.ok('POST', at(x.id, '/start'), { device: D, version, at: new Date().toISOString(), lang: 'vi' })
    const all = itemsFor(list, 'gasoline').map((i) => A(i.code)); for (let i = 0; i < all.length; i += 25) await answer(x.id, all.slice(i, i + 25))
    for (const p of old) assert.equal((await photo(x.id, 'base:' + p)).status, 200)
    await info(x.id); await e.ok('POST', at(x.id, '/finish'), { device: D }); await e.ok('POST', at(x.id, '/publish'), SIGN)
    assert.deepEqual((await x.c.get(`/check/bookings/${x.id}/report`)).json.report.content.base_photos.map((p: any) => p.item).sort(), [...old].sort())
  })
  it('결함의 자리와 측정값이 리포트와 쇼룸에 이어진다', async () => {
    const x = await ready(); await start(x.id); await fill(x.id)
    err(await answer(x.id, [A('brake6', 'defect', { rev: 2, spots: ['wing'] })]), 400, 'invalid_input')
    await answer(x.id, [A('brake6', 'defect', { rev: 2, note: 'Mòn', spots: ['tire_fr'], measure: '1.8 mm', recheck: true }), A('brake7', 'ok', { rev: 2, spots: ['tire_rl'], measure: '9' })]); await photo(x.id, 'brake6')
    await answer(x.id, [A('brake6', 'defect', { rev: 3, note: 'Mòn' })]) // 칸을 모르는 예전 앱
    await e.ok('POST', at(x.id, '/finish'), { device: D }); await e.ok('POST', at(x.id, '/publish'), SIGN)
    const r = (await x.c.get(`/check/bookings/${x.id}/showroom`)).json, item = (k: string) => r.report.content.sections.flatMap((s: any) => s.items).find((i: any) => i.code === k)
    assert.deepEqual(r.showroom.spots, { brake6: ['tire_fr'] }); assert.deepEqual([item('brake6').measure, item('brake6').recheck], ['1.8 mm', true]); assert.ok(!('measure' in item('brake7')) && !('spots' in item('brake7')))
  })
})
describe('체크리스트 관리', () => {
  it('초안을 적용하면 새 판이 되고 시작한 검수는 이전 판을 쓴다', async () => {
    const x = await ready(); await start(x.id)
    const guest = await customer()
    assert.equal((await guest.post('/admin/check/checklists', {})).status, 403)
    const d = await adm.ok('POST', '/admin/check/checklists')
    assert.equal((await adm.ok('POST', '/admin/check/checklists')).version, d.version)
    const c = structuredClone(list); c.sections[0].items.pop()
    assert.equal((await adm.put(`/admin/check/checklists/${version}`, { content: c, reviewed_by: '', reviewed_on: null })).status, 409)
    const dup = structuredClone(c); dup.sections[0].items.push(dup.sections[0].items[0])
    err(await adm.put(`/admin/check/checklists/${d.version}`, { content: dup, reviewed_by: '', reviewed_on: null }), 400, 'checklist_invalid')
    await adm.ok('PUT', `/admin/check/checklists/${d.version}`, { content: c, reviewed_by: 'Trần Kỹ', reviewed_on: '2027-01-02' })
    await adm.ok('POST', `/admin/check/checklists/${d.version}/apply`)
    err(await adm.put(`/admin/check/checklists/${d.version}`, { content: c, reviewed_by: '', reviewed_on: null }), 409, 'invalid_transition')
    const y = await ready()
    const len = async (id: string) => itemsFor((await e.get(at(id))).json.checklist.content, 'gasoline').length
    assert.deepEqual([await len(x.id), await len(y.id)], [120, 119])
    // 준비해 둔 이전 판으로도 시작할 수 있다
    assert.equal((await start(y.id)).status, 200)
    assert.equal(await len(y.id), 120)
    const all = await adm.ok('GET', '/admin/check/checklists')
    assert.deepEqual(all.map((v: any) => [v.version, v.status, v.reviewed_by]), [[d.version, 'active', 'Trần Kỹ'], [version, 'retired', '']])
    const ex = (await new Client().get('/check/example')).json
    // 대표가 정한 예시: 90.8점 B등급
    assert.deepEqual([ex.report.content.result.grade, ex.report.content.result.score, ex.report.content.result.caps], ['B', 90.8, ['safety_unknown']])
    const levels = Object.fromEntries(showroomOf(ex.report.content.sections, ex.showroom.spots).map((x) => [x.part, x.level]))
    assert.deepEqual(['engine', 'transmission', 'hood', 'aircon', 'door_fl', 'door_rr', 'door_rl', 'front_bumper', 'tire_fl', 'tire_fr', 'underbody'].map((x) => levels[x]), ['ok', 'ok', 'ok', 'ok', 'caution', 'caution', 'ok', 'caution', 'repair', 'repair', 'unknown'])
    assert.ok(ex.example)
  })
  it('관리자는 저장 공간을 본다', async () => {
    const s = await adm.ok('GET', '/admin/check/storage')
    assert.ok(s.photos > 0 && s.bytes > 0 && s.free > 0)
  })
})
