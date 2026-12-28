import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { existsSync } from 'node:fs'
import { admin, app, car, cfg, Client, customer, expert, expertProfile, key, one, png, pool, q } from './helpers.ts'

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
