import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { existsSync } from 'node:fs'
import { admin, app, car, cfg, checkBooking, checkOrder, Client, customer, elevate, expert, expertProfile, key, model, one, openCheck, png, pool, q, tomorrow } from './helpers.ts'

after(async () => { await app.close(); await pool.end() })

describe('CHECK 데이터', () => {
  it('하노이 지역은 CHECK 전용이고 가격은 비어 있다', async () => {
    assert.equal((await one(`SELECT count(*) n FROM regions WHERE city='HN' AND services='{check}'`))!.n, 12)
    assert.equal((await one(`SELECT count(*) n FROM check_classes WHERE price IS NULL`))!.n, 5)
    assert.ok((await one('SELECT count(*) n FROM check_models'))!.n >= 40)
  })
  it('장부는 고치거나 지울 수 없다', async () => {
    const u = (await one(`INSERT INTO users (name,phone) VALUES ('L','+84900000001') RETURNING id`))!.id
    const e = (await one(`INSERT INTO check_experts (user_id,intro,career_years,career,not_dealer) VALUES ($1,'x',5,'x',true) RETURNING id`, [u]))!.id
    const b = (await one(`INSERT INTO check_bookings (code,user_id,expert_id,vehicle,region_id,address,lat,lng,mode,contract,slot_start,slot_end,status,price_inspection,price_contract,travel_fee,total,commission_rate,accept_by,idempotency_key)
      VALUES ('K-LEDGER',$1,$2,'{}',5,'x',10,106,'proxy',false,now(),now()+interval '2 hours','cancelled',1,0,0,1,25,now(),'k') RETURNING id`, [u, e]))!.id
    await q(`INSERT INTO check_ledger (booking_id,kind,amount,bank_ref) VALUES ($1,'payment',100,'R1')`, [b])
    await assert.rejects(q('UPDATE check_ledger SET amount=1'), /append-only/)
    await assert.rejects(q('DELETE FROM check_ledger'), /append-only/)
  })
})
const { checkSlots, quote } = await import('../server/check/bookings.ts') // 시험 DB 설정 뒤에 불러온다
const { localToUtc } = await import('../server/core.ts')

const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])

describe('두 주소', () => {
  it('지역은 서비스별로 나뉜다', async () => {
    const c = new Client()
    const care = (await c.get('/bootstrap')).json, check = (await c.get('/bootstrap?service=check')).json
    assert.ok(!care.regions.some((r: any) => /Hà Nội/.test(r.name_vi)))
    assert.equal(check.regions.filter((r: any) => /Hà Nội/.test(r.name_vi)).length, 12)
    assert.deepEqual(check.check, { url: cfg.checkOrigin, open: false })
  })
  it('두 주소의 변경 요청만 받는다', async () => {
    const c = await customer()
    assert.equal((await c.call('PATCH', '/me', { name: 'A' }, { origin: cfg.checkOrigin })).status, 200)
    err(await c.call('PATCH', '/me', { name: 'A' }, { origin: 'https://evil.example' }), 403, 'bad_origin')
  })
  it('CHECK 전용 지역은 Care 신청에 쓸 수 없다', async () => {
    const hn = (await one(`SELECT id FROM regions WHERE city='HN' LIMIT 1`))!.id
    const c = await customer()
    const v = await c.ok('POST', '/vehicles', car)
    err(await c.post('/quote-requests', { key: key(), vehicle_id: v.id, region_id: hn, category_id: 7, items: 'Sửa phanh' }), 400, 'invalid_input')
    err(await c.post('/partner/apply', { name: 'Gara HN', biz_no: '0312345678', representative: 'B', contact_name: 'B', phone: '0901234567', address: '12 Hoàn Kiếm, Hà Nội', region_id: hn, lat: 21, lng: 105.8 }), 400, 'invalid_input')
  })
  it('주소에 맞는 화면을 준다', { skip: !existsSync('dist') }, async () => {
    const page = async (host: string, url: string) => { const r = await app.inject({ url, headers: { host } }); return r.statusCode === 200 ? /<title>(.*?)<\/title>/.exec(r.body)?.[1] : r.statusCode }
    const h = new URL(cfg.checkOrigin).host
    assert.equal(await page(h, '/'), 'MOBIRO CHECK')
    assert.equal(await page(h, '/experts'), 'MOBIRO CHECK')
    assert.equal(await page(h, '/pro/x'), 'MOBIRO CHECK Pro')
    assert.equal(await page(h, '/admin'), 404)
    assert.equal(await page('localhost:4000', '/'), 'MOBIRO Care')
    assert.equal(await page('localhost:4000', '/admin'), 'MOBIRO Care Admin')
  })
})

describe('전문가 가입과 심사', () => {
  it('자격을 확인하고 심사 상태를 관리한다', async () => {
    const adm = await admin()
    const c = await customer('Lê Minh')
    err(await c.get('/check/pro/profile'), 404, 'no_expert')
    const doc = (await c.upload('expert_doc', await png())).json.id
    err(await c.post('/check/pro/apply', { ...expertProfile, docs: [] }), 400, 'docs_required')
    err(await c.post('/check/pro/apply', { ...expertProfile, docs: [doc], career_years: 4 }), 400, 'invalid_input')
    err(await c.post('/check/pro/apply', { ...expertProfile, docs: [doc], not_dealer: false }), 400, 'invalid_input')
    const { id } = await c.ok('POST', '/check/pro/apply', { ...expertProfile, docs: [doc] })
    assert.deepEqual((await c.get('/me')).json.expert, { id, status: 'applied' })
    err(await c.post('/check/pro/apply', { ...expertProfile, docs: [] }), 409, 'already_applied')
    for (const status of ['needs_info', 'rejected', 'suspended']) err(await adm.post(`/admin/check/experts/${id}`, { status }), 400, 'reason_required')
    await adm.ok('POST', `/admin/check/experts/${id}`, { status: 'needs_info', note: 'Ảnh mờ' })
    assert.equal((await c.get('/check/pro/profile')).json.expert.review_note, 'Ảnh mờ')
    const onCheck = await c.call('GET', '/notifications', undefined, { host: new URL(cfg.checkOrigin).host })
    assert.equal(onCheck.json[0].type, 'check_expert_needs_info')
    assert.deepEqual((await c.get('/notifications')).json, []) // Care 화면에는 섞이지 않는다
    await c.ok('POST', '/check/pro/apply', { ...expertProfile, docs: [] }) // 먼저 낸 증빙은 유지된다
    assert.equal((await c.get('/me')).json.expert.status, 'applied')
  })
  it('증빙은 본인과 관리자만 보고 열람을 기록한다', async () => {
    const adm = await admin()
    const e = await expert(adm)
    err(await (await customer()).get(`/files/${e.doc}`), 404, 'not_found')
    assert.equal((await e.get(`/files/${e.doc}`)).status, 200)
    assert.equal((await adm.get(`/files/${e.doc}`)).status, 200)
    assert.equal((await one(`SELECT count(*) n FROM audit_logs WHERE action='pii.read_document' AND target=$1`, [e.doc]))!.n, 1)
  })
  it('경력을 바꾸면 다시 심사하고 소개나 일정은 그대로 승인을 유지한다', async () => {
    const adm = await admin()
    const e = await expert(adm)
    const status = async () => (await e.get('/me')).json.expert.status
    await e.ok('PUT', '/check/pro/profile', { ...expertProfile, intro: 'Xin chào, tôi là kỹ sư.', equipment: ['scanner'] })
    assert.equal(await status(), 'approved')
    await e.ok('PUT', '/check/pro/profile', { ...expertProfile, career_years: 12 })
    assert.equal(await status(), 'reviewing')
    const hours = { 1: ['09:00', '17:00'] }
    err(await e.put('/check/pro/schedule', { hours, closed_dates: [], regions: [{ region_id: 99999, travel_fee: 0 }] }), 400, 'invalid_input')
    err(await e.put('/check/pro/schedule', { hours: { 1: ['17:00', '09:00'] }, closed_dates: [], regions: [{ region_id: 5, travel_fee: 0 }] }), 400, 'invalid_input')
    err(await (await customer()).get('/admin/check/experts'), 403, 'forbidden')
    const row = (await adm.get('/admin/check/experts?status=reviewing')).json.find((r: any) => r.id === e.expertId)
    assert.equal(row.name.startsWith('Chuyên gia'), true)
    assert.equal((await adm.get(`/admin/check/experts/${e.expertId}`)).json.docs.length, 1)
  })
})

/** 전문가 일정에 직접 예약을 넣는다 */
const block = async (expertId: string, date: string, from: string, to: string, status = 'confirmed') => {
  const u = (await one(`SELECT user_id FROM check_experts WHERE id=$1`, [expertId]))!.user_id
  await q(`INSERT INTO check_bookings (code,user_id,expert_id,vehicle,region_id,address,lat,lng,mode,contract,slot_start,slot_end,status,price_inspection,price_contract,travel_fee,total,commission_rate,accept_by,idempotency_key)
    VALUES ($1,$2,$3,'{}',5,'x',10,106,'proxy',false,$4,$5,$6,1,0,0,1,25,now(),$1)`, ['K-' + key().slice(0, 8), u, expertId, localToUtc(date, from, 'Asia/Ho_Chi_Minh'), localToUtc(date, to, 'Asia/Ho_Chi_Minh'), status])
}

describe('가격과 전문가 찾기', () => {
  it('가격이 없으면 예약 금액을 낼 수 없고, 있으면 세 항목을 더한다', async () => {
    const adm = await admin()
    const e = await expert(adm)
    const p = { modelId: await model('Vios'), regionId: 5, expertId: e.expertId, contract: true }
    await assert.rejects(quote(pool, p), /price_not_set/)
    err(await adm.put('/admin/check/classes/small', { price: 900_000 }), 403, 'elevation_required')
    await openCheck()
    assert.deepEqual(await quote(pool, p), { class: 'small', inspection: 900_000, contract: 200_000, travel: 100_000, total: 1_200_000 })
    await elevate(adm)
    await adm.ok('PUT', '/admin/check/classes/small', { price: 950_000 })
    assert.equal((await quote(pool, { ...p, contract: false })).total, 1_050_000)
    await adm.ok('PUT', '/admin/check/classes/small', { price: 900_000 })
    const m = await adm.ok('POST', '/admin/check/models', { make: 'Toyota', model: 'Avanza', class: 'mid', ev: false, active: true })
    await adm.ok('PUT', `/admin/check/models/${m.id}`, { make: 'Toyota', model: 'Avanza', class: 'large', ev: false, active: false })
    const cat = (await new Client().get('/check/catalog')).json
    assert.equal(cat.classes.find((c: any) => c.code === 'small').price, 900_000)
    assert.ok(!cat.models.some((x: any) => x.model === 'Avanza'))
  })
  it('조건에 맞는 승인된 전문가만 찾는다', async () => {
    const adm = await admin()
    const [vios, vf8] = [await model('Vios'), await model('VF 8')]
    const honda = await expert(adm, { brands: ['Honda'], career_years: 30 })
    const toyota = await expert(adm, { brands: ['Toyota'], career_years: 6, ev: true })
    const picky = await expert(adm, { excluded_classes: ['small'] })
    const hn = (await one(`SELECT id FROM regions WHERE city='HN' LIMIT 1`))!.id
    const north = await expert(adm, {}, { regions: [{ region_id: hn, travel_fee: 0 }] })
    const paused = await expert(adm)
    await adm.ok('POST', `/admin/check/experts/${paused.expertId}`, { status: 'suspended', note: 'x' })
    const find = async (s: string) => (await new Client().get('/check/experts?' + s)).json.experts.map((x: any) => x.id)
    const near = await find(`model=${vios}&region=5`)
    assert.ok(near.indexOf(toyota.expertId) >= 0 && near.indexOf(toyota.expertId) < near.indexOf(honda.expertId))
    for (const x of [picky, north, paused]) assert.ok(!near.includes(x.expertId))
    assert.deepEqual(await find(`region=${hn}`), [north.expertId])
    const ev = await find(`model=${vf8}&region=5`)
    assert.ok(ev.includes(toyota.expertId) && !ev.includes(honda.expertId))
    const d = tomorrow(3)
    await toyota.ok('PUT', '/check/pro/schedule', { hours: { 0: ['08:00', '18:00'] }, closed_dates: [d], regions: [{ region_id: 5, travel_fee: 0 }] })
    assert.ok(!(await find(`region=5&date=${d}`)).includes(toyota.expertId))
    const r = await new Client().get(`/check/experts/${honda.expertId}`)
    assert.equal(r.json.expert.career_years, 30)
    for (const secret of ['bank_info', 'phone', 'email', 'review_note', '+849']) assert.ok(!r.text.includes(secret), secret)
    err(await new Client().get(`/check/experts/${paused.expertId}`), 404, 'not_found')
  })
  it('앞뒤 이동 시간을 두고 시간을 연다', async () => {
    const adm = await admin()
    const e = await expert(adm, {}, { hours: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ['07:00', '18:00']])) })
    const d = tomorrow(2)
    await block(e.expertId, d, '10:00', '12:00')
    await block(e.expertId, d, '15:00', '17:00', 'cancelled')
    const slots = (await new Client().get(`/check/experts/${e.expertId}/slots?date=${d}`)).json.slots
    assert.deepEqual(slots.filter((s: any) => s.free).map((s: any) => s.time), ['07:00', '13:00', '14:00', '15:00', '16:00'])
    assert.equal(slots.at(-1).time, '16:00')
    assert.deepEqual((await new Client().get(`/check/experts/${e.expertId}/slots?date=${tomorrow(61)}`)).json.slots, [])
    const row = await one('SELECT * FROM check_experts WHERE id=$1', [e.expertId])
    const now = localToUtc(d, '10:30', 'Asia/Ho_Chi_Minh')
    assert.deepEqual((await checkSlots(pool, row!, d, now)).filter((s) => s.free).map((s) => s.time), ['14:00', '15:00', '16:00'])
    assert.deepEqual((await checkSlots(pool, row!, d, localToUtc(d, '07:30', 'Asia/Ho_Chi_Minh'))).filter((s) => s.free), [])
  })
})

describe('예약 신청과 수락', () => {
  it('열기 전이거나 계좌가 없으면 신청받지 않는다', async () => {
    const adm = await admin()
    const e = await expert(adm)
    const c = await customer()
    await openCheck()
    for (const [k, v] of [['check_open', 'false'], ['check_bank', 'null']]) {
      await q('UPDATE settings SET value=$2 WHERE key=$1', [k, v])
      err(await c.post('/check/bookings', await checkOrder(e.expertId)), 409, 'check_not_open')
      await openCheck()
    }
    assert.equal((await c.post('/check/bookings', await checkOrder(e.expertId))).status, 200)
  })
  it('같은 시간은 한 명만, 같은 요청은 한 번만 예약된다', async () => {
    const e = await expert(await admin())
    const all = await Promise.all(Array.from({ length: 5 }, () => customer()))
    const order = await checkOrder(e.expertId)
    const rs = await Promise.all(all.map((c) => c.post('/check/bookings', { ...order, key: key() })))
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409, 409, 409, 409])
    assert.ok(rs.filter((r) => r.status === 409).every((r) => r.json.error === 'slot_unavailable'))
    const c = await customer()
    const again = await checkOrder(e.expertId, { time: '14:00' })
    const [a, b] = await Promise.all([c.post('/check/bookings', again), c.post('/check/bookings', again)])
    assert.deepEqual([a.status, b.status, a.json.id], [200, 200, b.json.id])
  })
  it('잘못된 신청을 거부한다', async () => {
    const e = await expert(await admin())
    const c = await customer()
    const send = async (over: any) => c.post('/check/bookings', await checkOrder(e.expertId, over))
    err(await send({ seller_agreed: false }), 400, 'invalid_input')
    err(await send({ listing_url: 'javascript:alert(1)' }), 400, 'invalid_input')
    err(await send({ expected_total: 1 }), 409, 'price_changed')
    err(await send({ region_id: 1 }), 404, 'region_not_served')
    err(await send({ time: '10:30' }), 409, 'slot_unavailable')
    err(await e.post('/check/bookings', await checkOrder(e.expertId)), 400, 'own_booking')
    await q(`UPDATE settings SET value='null' WHERE key='check_contract_price'`)
    err(await send({}), 400, 'contract_unavailable')
    await openCheck()
  })
  it('확정 전에는 주소와 연락처를 숨긴다', async () => {
    const e = await expert(await admin())
    const { c, id } = await checkBooking(e, 'requested')
    const secrets = ['99 Nguyễn', '0907654321', 'Anh Tuấn', 'chotot', 'Gọi trước', '10.738', '+849']
    for (const url of [`/check/pro/bookings/${id}`, '/check/pro/bookings']) { const r = await e.get(url); assert.equal(r.status, 200); for (const x of secrets) assert.ok(!r.text.includes(x), `${url} ${x}`) }
    const mine = await c.get(`/check/bookings/${id}`)
    assert.ok(mine.text.includes('99 Nguyễn') && !mine.text.includes(e.phone.slice(1)) && !mine.text.includes('commission_rate'))
    await q(`UPDATE check_bookings SET status='confirmed' WHERE id=$1`, [id])
    const open = (await e.get(`/check/pro/bookings/${id}`)).text
    assert.ok(open.includes('99 Nguyễn') && open.includes('0907654321') && open.includes(c.phone.slice(1)))
    assert.ok((await c.get(`/check/bookings/${id}`)).text.includes(e.phone.slice(1)))
    await q(`UPDATE check_bookings SET status='cancelled' WHERE id=$1`, [id])
    assert.ok(!(await e.get(`/check/pro/bookings/${id}`)).text.includes('0907654321'))
  })
  it('담당 전문가만 기한 안에 수락하고, 거절하면 시간이 다시 열린다', async () => {
    const adm = await admin()
    const [e, other] = [await expert(adm), await expert(adm)]
    const { c, id } = await checkBooking(e, 'requested')
    err(await other.post(`/check/pro/bookings/${id}/accept`), 404, 'not_found')
    err(await c.post(`/check/pro/bookings/${id}/accept`), 404, 'no_expert')
    err(await (await customer()).get(`/check/bookings/${id}`), 404, 'not_found')
    await e.ok('POST', `/check/pro/bookings/${id}/decline`, { reason: 'Bận việc' })
    const b = (await c.get(`/check/bookings/${id}`)).json
    assert.equal(b.booking.status, 'cancelled')
    assert.deepEqual(b.retry, { model: await model('Vios'), region: 5, date: tomorrow(3) })
    const second = await checkBooking(e, 'requested') // 같은 시간을 다시 예약할 수 있다
    await q(`UPDATE check_bookings SET accept_by=now()-interval '1 second' WHERE id=$1`, [second.id])
    err(await e.post(`/check/pro/bookings/${second.id}/accept`), 409, 'invalid_transition')
  })
  it('신청 뒤에 가격과 수수료율이 바뀌어도 예약은 그대로다', async () => {
    const e = await expert(await admin())
    const { id } = await checkBooking(e, 'requested')
    await q('UPDATE check_classes SET price=5000000'); await q(`UPDATE settings SET value='40' WHERE key='check_commission_rate'`)
    await e.ok('POST', `/check/pro/bookings/${id}/accept`)
    const b = await one('SELECT total,commission_rate,status FROM check_bookings WHERE id=$1', [id])
    assert.deepEqual(b, { total: 1_200_000, commission_rate: 25, status: 'accepted' })
    assert.equal((await e.get(`/check/pro/bookings/${id}`)).json.booking.share, 925_000)
    await openCheck(); await q(`UPDATE settings SET value='25' WHERE key='check_commission_rate'`)
  })
  it('정지된 전문가는 새 예약을 받지 못하지만 진행 중인 예약은 열린다', async () => {
    const adm = await admin()
    const e = await expert(adm)
    const { id } = await checkBooking(e, 'accepted')
    const waiting = await checkBooking(e, 'requested', { time: '14:00' })
    await adm.ok('POST', `/admin/check/experts/${e.expertId}`, { status: 'suspended', note: 'Khiếu nại' })
    err(await (await customer()).post('/check/bookings', await checkOrder(e.expertId, { date: tomorrow(4) })), 404, 'expert_unavailable')
    err(await e.post(`/check/pro/bookings/${waiting.id}/accept`), 409, 'expert_inactive')
    assert.equal((await e.get(`/check/pro/bookings/${id}`)).status, 200)
    const row = (await adm.get('/admin/check/bookings?status=accepted')).json.find((r: any) => r.id === id)
    assert.equal(row.expert_status, 'suspended')
    assert.equal((await adm.get(`/admin/check/bookings/${id}`)).json.booking.seller_phone, '0907654321')
  })
  it('진행 중인 예약이 있으면 탈퇴할 수 없고, 탈퇴하면 개인정보를 지운다', async () => {
    const e = await expert(await admin())
    const { c, id } = await checkBooking(e, 'requested')
    err(await c.del('/me'), 409, 'active_bookings')
    err(await e.del('/me'), 409, 'partner_cannot_leave')
    assert.equal((await c.get('/me/export')).json.checkBookings.length, 1)
    const code = (await c.get('/check/bookings')).json[0].code
    assert.equal((await c.post('/inquiries', { ref_code: code, body: 'Xin hỏi lịch' })).status, 200)
    await e.ok('POST', `/check/pro/bookings/${id}/decline`, { reason: 'Bận' })
    await c.ok('DELETE', '/me')
    const b = await one('SELECT address,seller_phone,seller_name,notes,listing_url,refund_account FROM check_bookings WHERE id=$1', [id])
    assert.deepEqual(b, { address: '—', seller_phone: '', seller_name: '', notes: '', listing_url: null, refund_account: '' })
  })
})
