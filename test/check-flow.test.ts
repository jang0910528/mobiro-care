import { inEnglish } from '../shared/lang.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, describe, it } from 'node:test'
import { existsSync } from 'node:fs'
import { admin, app, car, cfg, checkBooking, checkOrder, Client, customer, elevate, expert, expertProfile, key, model, oil, one, openCheck, png, pool, q, shop, tomorrow } from './helpers.ts'
import { sha } from '../server/core.ts'

after(async () => { await app.close(); await pool.end() })

describe('CHECK 데이터', () => {
  it('하노이 지역은 CHECK 전용이고, 차급마다 가격과 차종이 정해져 있다', async () => {
    assert.equal((await one(`SELECT count(*) n FROM regions WHERE city='HN' AND services='{check}'`))!.n, 12)
    const rows = await q(`SELECT c.code,c.price::int AS price,count(m.*)::int AS n FROM check_classes c JOIN check_models m ON m.class=c.code AND m.active GROUP BY c.code ORDER BY c.sort`)
    assert.deepEqual(rows.map((r) => [r.code, r.price, r.n]), [['small', 790_000, 30], ['mid', 990_000, 52], ['large', 1_290_000, 67], ['premium', 1_890_000, 62], ['sport', null, 31]])
    const of = async (make: string, model: string) => { const m = (await one('SELECT class,ev FROM check_models WHERE make=$1 AND model=$2', [make, model]))!; return [m.class, m.ev] }
    assert.deepEqual([await of('VinFast', 'VF 5'), await of('Mazda', 'Mazda3'), await of('Hyundai', 'Tucson'), await of('BYD', 'Seal'), await of('Ford', 'Ranger Raptor')], [['mid', true], ['mid', false], ['large', false], ['large', true], ['sport', false]])
    assert.equal((await one(`SELECT count(*)::int n FROM check_models WHERE ev`))!.n, 12)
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
const { runCheckJobs } = await import('../server/check/jobs.ts')
const { localDate, localToUtc } = await import('../server/core.ts')

const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])

describe('두 주소', () => {
  it('지역은 서비스별로 나뉜다', async () => {
    const c = new Client()
    const care = (await c.get('/bootstrap')).json, check = (await c.get('/bootstrap?service=check')).json
    assert.ok(!care.regions.some((r: any) => /Hà Nội/.test(r.name_vi)))
    assert.equal(check.regions.filter((r: any) => /Hà Nội/.test(r.name_vi)).length, 12)
    for (const r of [...check.regions, ...(await new Client().get('/check/catalog')).json.classes]) assert.ok(inEnglish(r.name_vi), r.name_vi)
    assert.deepEqual(check.check, { url: cfg.checkOrigin, open: false, banner3d: null })
  })
  it('두 주소의 변경 요청만 받는다', async () => {
    const c = await customer()
    assert.equal((await c.call('PATCH', '/me', { name: 'A' }, { origin: cfg.checkOrigin })).status, 200)
    err(await c.call('PATCH', '/me', { name: 'A' }, { origin: 'https://evil.example' }), 403, 'bad_origin')
  })
  it('영어를 고를 수 있고 예시 리포트도 영어로 옮겨 있다', async () => {
    const c = await customer(); assert.equal((await c.call('PATCH', '/me', { lang: 'en' })).status, 200); assert.equal((await c.get('/me')).json.user.lang, 'en'); err(await c.call('PATCH', '/me', { lang: 'fr' }), 400, 'invalid_input')
    const x = (await new Client().get('/check/example')).json, t = x.translations.find((y: any) => y.lang === 'en').texts, notes = x.report.content.sections.flatMap((s: any) => s.items).filter((i: any) => i.note)
    assert.match(t.summary, /front tires/); assert.deepEqual(notes.filter((i: any) => !t.notes[i.code]), []); assert.equal(x.translation.lang, 'ko')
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
    assert.equal(await page(h, '/expert/x'), 'MOBIRO CHECK Partners')
    assert.equal(await page(h, '/admin'), 'MOBIRO Admin')
    assert.equal(await page('localhost:4000', '/'), 'MOBIRO Care')
    assert.equal(await page('localhost:4000', '/admin'), 'MOBIRO Admin')
  })
})

describe('전문가 가입과 심사', () => {
  it('자격을 확인하고 심사 상태를 관리한다', async () => {
    const adm = await admin()
    const c = await customer('Lê Minh')
    err(await c.get('/check/pro/profile'), 404, 'no_expert')
    const doc = (await c.upload('expert_cert', await png())).json.id
    // 정비 자격증이나 경력증명서가 없으면 다른 서류가 있어도 신청할 수 없고, 다른 서류를 자격증으로 낼 수도 없다
    const other = (await c.upload('expert_doc', await png())).json.id
    err(await c.post('/check/pro/apply', { ...expertProfile, docs: [other] }), 400, 'cert_required')
    err(await c.post('/check/pro/apply', { ...expertProfile, certs: [other] }), 400, 'invalid_file')
    err(await c.post('/check/pro/apply', { ...expertProfile, certs: [doc], career_years: 2 }), 400, 'invalid_input')
    // 지역·시간·계좌를 함께 내고, 하나라도 틀리면 신청 전체가 저장되지 않는다
    const plan = { hours: { 2: ['09:00', '17:00'] }, closed_dates: [], regions: [{ region_id: 5, travel_fee: 50_000 }] }, bank = { bin: '970436', account: '00112233', holder: 'LE MINH' }
    err(await c.post('/check/pro/apply', { ...expertProfile, certs: [doc], schedule: { ...plan, regions: [{ region_id: 99999, travel_fee: 0 }] }, bank }), 400, 'invalid_input')
    err(await c.post('/check/pro/apply', { ...expertProfile, certs: [doc], schedule: plan, bank: { ...bank, bin: '1' } }), 400, 'invalid_input')
    err(await c.get('/check/pro/profile'), 404, 'no_expert')
    const accounts = (await adm.ok('GET', '/admin/check/todo')).accounts
    const { id } = await c.ok('POST', '/check/pro/apply', { ...expertProfile, career_years: 3, certs: [doc], schedule: plan, bank })
    const mine = await c.ok('GET', '/check/pro/profile')
    assert.deepEqual([mine.expert.hours, mine.regions.map((r: any) => [r.region_id, r.travel_fee]), mine.expert.bank_account, mine.expert.bank_confirmed_at], [plan.hours, [[5, 50_000]], '00112233', null])
    assert.equal((await adm.ok('GET', '/admin/check/todo')).accounts, accounts) // 승인하기 전에는 계좌 확인 일감이 아니다
    assert.deepEqual((await c.get('/me')).json.expert, { id, status: 'applied', pledged: true })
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
    const seen = (await adm.get(`/admin/check/experts/${e.expertId}`)).json
    assert.deepEqual([seen.certs.length, seen.docs.length], [1, 0])
    // 자격증은 본인과 관리자만 연다
    assert.deepEqual([(await e.get('/files/' + e.doc)).status, (await adm.get('/files/' + e.doc)).status, (await (await customer()).get('/files/' + e.doc)).status], [200, 200, 404])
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
    await assert.rejects(quote(pool, { ...p, modelId: await model('911'), contract: false }), /price_not_set/)
    err(await adm.put('/admin/check/classes/small', { price: 900_000 }), 403, 'elevation_required')
    await openCheck()
    assert.deepEqual(await quote(pool, p), { class: 'small', regular: 990_000, inspection: 900_000, contract: 200_000, travel: 100_000, total: 1_200_000 })
    await elevate(adm)
    await adm.ok('PUT', '/admin/check/classes/small', { price: 950_000 })
    assert.equal((await quote(pool, { ...p, contract: false })).total, 1_050_000)
    await adm.ok('PUT', '/admin/check/classes/small', { price: 900_000 })
    const m = await adm.ok('POST', '/admin/check/models', { make: 'Toyota', model: 'Rush', class: 'mid', ev: false, active: true })
    await adm.ok('PUT', `/admin/check/models/${m.id}`, { make: 'Toyota', model: 'Rush', class: 'large', ev: false, active: false })
    const cat = (await new Client().get('/check/catalog')).json
    assert.equal(cat.classes.find((c: any) => c.code === 'small').price, 900_000)
    assert.ok(!cat.models.some((x: any) => x.model === 'Rush'))
  })
  it('경력증명서만 있는 사람은 자격증 이름 없이 신청한다', async () => {
    const adm = await admin(), e = await expert(adm, { certificates: '' })
    assert.equal((await new Client().get(`/check/experts/${e.expertId}`)).json.expert.certificates, '')
  })
  it('승인 알림은 활동 지역과 시간이 없으면 예약 탭의 입력 양식으로 보낸다', async () => {
    const adm = await admin(), approve = async (over: any) => {
      const c = await customer('Chuyên gia mới'), doc = (await c.upload('expert_cert', await png())).json.id
      const { id } = await c.ok('POST', '/check/pro/apply', { ...expertProfile, certs: [doc], ...over })
      await adm.ok('POST', `/admin/check/experts/${id}`, { status: 'approved' })
      return (await one(`SELECT n.type,n.link FROM notifications n JOIN check_experts e ON e.user_id=n.user_id WHERE e.id=$1 AND n.type LIKE 'check_expert_approved%'`, [id]))
    }
    assert.deepEqual({ ...await approve({}) }, { type: 'check_expert_approved_setup', link: '/pro/bookings' })
    assert.deepEqual({ ...await approve({ schedule: { hours: { 2: ['09:00', '17:00'] }, closed_dates: [], regions: [{ region_id: 5, travel_fee: 0 }] } }) }, { type: 'check_expert_approved', link: '/pro' })
  })
  it('출장비는 한도까지만 받는다. 한도를 내리면 이미 적은 금액도 새 예약에서는 한도까지만 붙는다', async () => {
    const adm = await admin(), e = await expert(adm, {}, { regions: [{ region_id: 5, travel_fee: 200_000 }] }), vios = await model('Vios')
    const put = (travel_fee: number) => e.put('/check/pro/schedule', { hours: { 2: ['09:00', '17:00'] }, closed_dates: [], regions: [{ region_id: 5, travel_fee }] })
    err(await put(200_001), 400, 'travel_fee_high')
    assert.equal((await new Client().get('/check/catalog')).json.travelMax, 200_000)
    await elevate(adm); await adm.ok('PUT', '/admin/settings', { check_travel_max: 120_000 })
    try {
      const seen = (await new Client().get(`/check/experts?model=${vios}&region=5`)).json.experts.find((x: any) => x.id === e.expertId)
      assert.deepEqual([seen.travel_fee, seen.price, seen.regions[0].travel_fee], [120_000, 1_020_000, 120_000])
      assert.equal((await e.ok('GET', '/check/pro/profile')).regions[0].travel_fee, 120_000)
      assert.equal((await quote(pool, { modelId: vios, regionId: 5, expertId: e.expertId, contract: false })).travel, 120_000)
      err(await put(150_000), 400, 'travel_fee_high')
    } finally { await adm.ok('PUT', '/admin/settings', { check_travel_max: 200_000 }) }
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
    // 제조사는 그 차를 주로 본다고 적은 전문가만 남긴다. 띄어쓰기와 기호는 따지지 않는다
    const benz = await expert(adm, { brands: ['mercedes benz'] })
    assert.deepEqual(await find('make=Mercedes-Benz'), [benz.expertId])
    // 전 브랜드를 고른 전문가는 어떤 제조사로 찾아도 나온다. 그 제조사를 직접 고른 전문가가 앞이다
    const every = await expert(adm, { brands: ['Kia', '*', 'Honda'], career_years: 40 })
    assert.deepEqual((await new Client().get(`/check/experts/${every.expertId}`)).json.expert.brands, ['*'])
    assert.deepEqual(await find('make=Mercedes-Benz'), [every.expertId, benz.expertId].sort((a) => a === every.expertId ? -1 : 1))
    const some = await find(`model=${vios}&region=5`)
    assert.ok(some.indexOf(toyota.expertId) < some.indexOf(every.expertId) && some.indexOf(every.expertId) < some.indexOf(honda.expertId))
    const hondas = await find('make=Honda&region=5')
    assert.ok(hondas.includes(honda.expertId) && !hondas.includes(toyota.expertId))
    assert.deepEqual((await new Client().get(`/check/experts?region=${hn}`)).json.experts[0].regions.map((x: any) => x.city), ['HN'])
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
  it('맞는 전문가가 없으면 날짜, 지역 순서로 풀어 이유와 함께 보여 준다', async () => {
    const adm = await admin(), all = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, ['08:00', '18:00']]))
    const others = (await q("UPDATE check_experts SET status='suspended' WHERE status='approved' RETURNING id")).map((x: any) => x.id)
    const e = await expert(adm, {}, { hours: all, closed_dates: [tomorrow(3)], regions: [{ region_id: 5, travel_fee: 0 }] })
    const find = async (s: string) => (await new Client().get('/check/experts?' + s)).json, ids = (r: any) => r.experts.map((x: any) => x.id)
    const other = (await one('SELECT id FROM regions WHERE active AND id<>5 ORDER BY id LIMIT 1'))!.id
    let r = await find(`region=5&date=${tomorrow(4)}`); assert.deepEqual([ids(r), r.eased], [[e.expertId], []]); assert.equal(r.experts[0].first_day, undefined)
    r = await find(`region=5&date=${tomorrow(3)}`); assert.deepEqual([ids(r), r.eased, r.experts[0].first_day], [[e.expertId], ['date'], tomorrow(4)])
    r = await find(`region=${other}&date=${tomorrow(4)}`); assert.deepEqual([ids(r), r.eased], [[e.expertId], ['region']])
    r = await find(`region=${other}&date=${tomorrow(3)}`); assert.deepEqual([ids(r), r.eased, r.experts[0].first_day], [[e.expertId], ['region', 'date'], tomorrow(4)])
    // 볼 수 없는 차는 조건을 풀어도 나오지 않는다
    r = await find(`make=Khongco&date=${tomorrow(3)}`); assert.deepEqual([ids(r), r.eased], [[], []])
    await q("UPDATE check_experts SET status='approved' WHERE id=ANY($1)", [others])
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
    // 달력의 날과 날짜별 빈 시간이 같다: 쉬는 날과 꽉 찬 날은 빠진다
    const days = (await new Client().get(`/check/experts/${e.expertId}/days`)).json.days
    assert.ok(days.includes(d)); for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 60]) assert.equal(days.includes(tomorrow(n)), (await new Client().get(`/check/experts/${e.expertId}/slots?date=${tomorrow(n)}`)).json.slots.some((x: any) => x.free), tomorrow(n))
    await q('UPDATE check_experts SET closed_dates=$2 WHERE id=$1', [e.expertId, [d]]); assert.ok(!(await new Client().get(`/check/experts/${e.expertId}/days`)).json.days.includes(d)); await q(`UPDATE check_experts SET closed_dates='{}' WHERE id=$1`, [e.expertId])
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
  it('예약번호는 신청한 날짜와 그날의 순번이고, 한꺼번에 들어와도 겹치거나 건너뛰지 않는다', async () => {
    const es = await Promise.all([1, 2, 3].map(async () => expert(await admin()))), c = await Promise.all(es.map(() => customer())), day = localDate(new Date(), 'Asia/Ho_Chi_Minh').replaceAll('-', '')
    const last = async () => Number((await one(`SELECT coalesce(max(split_part(code,'-',2)::int),0) n FROM check_bookings WHERE code ~ $1`, [`^${day}-[0-9]+$`]))!.n), was = await last()
    const ids = await Promise.all(es.map(async (e, i) => (await c[i]!.ok('POST', '/check/bookings', await checkOrder(e.expertId))).id)), no = (n: number) => `${day}-${String(n).padStart(3, '0')}`
    const codes = (await q('SELECT code FROM check_bookings WHERE id=ANY($1) ORDER BY code', [ids])).map((r) => r.code); assert.deepEqual(codes, [1, 2, 3].map((i) => no(was + i)))
    // 거절된 신청은 번호를 쓰지 않고, 천 건째부터는 네 자리가 된다
    err(await c[0]!.post('/check/bookings', await checkOrder(es[0]!.expertId)), 409, 'slot_unavailable'); await q('UPDATE check_bookings SET code=$2 WHERE id=$1', [ids[0], `${day}-999`])
    const more = (await c[0]!.ok('POST', '/check/bookings', await checkOrder(es[0]!.expertId, { time: '14:00' }))).id, b = (await c[0]!.ok('GET', `/check/bookings/${more}`)).booking; assert.equal(b.code, `${day}-1000`)
    await q('UPDATE check_bookings SET code=$2 WHERE id=ANY($1)', [[ids[0]], 'K-MOVED1']); await q('UPDATE check_bookings SET code=$2 WHERE id=$1', [more, 'K-MOVED2'])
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
    assert.deepEqual(b.retry, { same: false, model: await model('Vios'), region: 5, date: tomorrow(3) })
    const second = await checkBooking(e, 'requested') // 같은 시간을 다시 예약할 수 있다
    await q(`UPDATE check_bookings SET accept_by=now()-interval '1 second' WHERE id=$1`, [second.id])
    err(await e.post(`/check/pro/bookings/${second.id}/accept`), 409, 'invalid_transition')
  })
  it('신청 뒤에 가격과 모비로 이용료율이 바뀌어도 예약은 그대로다', async () => {
    const e = await expert(await admin())
    const { id } = await checkBooking(e, 'requested')
    await q('UPDATE check_classes SET price=5000000'); await q(`UPDATE settings SET value='25' WHERE key='check_commission_rate'`)
    await e.ok('POST', `/check/pro/bookings/${id}/accept`)
    const b = await one('SELECT total,commission_rate,status FROM check_bookings WHERE id=$1', [id])
    assert.deepEqual(b, { total: 1_200_000, commission_rate: 50, status: 'accepted' })
    assert.equal((await e.get(`/check/pro/bookings/${id}`)).json.booking.share, 650_000) // 1.100.000의 50%와 출장비 100.000
    await openCheck(); await q(`UPDATE settings SET value='50' WHERE key='check_commission_rate'`)
  })
  it('이용료 40% 변경은 실제 예약과 관리자가 정한 요율을 건드리지 않는다', async () => {
    const e = await expert(await admin()), sql = readFileSync(new URL('../db/migrations/012_mobiro_fee.sql', import.meta.url), 'utf8')
    const real = (await checkBooking(e, 'requested')).id, demo = (await checkBooking(e, 'requested', { date: tomorrow(4) })).id
    const rate = async (id: string) => (await one('SELECT commission_rate r FROM check_bookings WHERE id=$1', [id]))!.r, set = async () => (await one(`SELECT value FROM settings WHERE key='check_commission_rate'`))!.value
    await q('UPDATE check_bookings SET commission_rate=25, is_test=(id=$2) WHERE id=ANY($1)', [[real, demo], demo])
    await q(`UPDATE settings SET value='30' WHERE key='check_commission_rate'`); await pool.query(sql); assert.equal(await set(), 30)
    await q(`UPDATE settings SET value='25' WHERE key='check_commission_rate'`); await pool.query(sql); assert.equal(await set(), 40)
    assert.deepEqual([await rate(real), await rate(demo)], [25, 40])
    // 50% 변경: 새 예약부터 적용하고 받은 예약은 그대로 둔다
    await pool.query(readFileSync(new URL('../db/migrations/031_mobiro_fee_half.sql', import.meta.url), 'utf8')); assert.equal(await set(), 50)
    assert.deepEqual([await rate(real), await rate(demo)], [25, 40]); assert.equal(await rate((await checkBooking(e, 'requested', { date: tomorrow(5) })).id), 50)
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

describe('선입금·취소·환불', () => {
  let adm: Client, e: Awaited<ReturnType<typeof expert>>
  const ref = () => 'FT' + key().slice(0, 10)
  const row = async (id: string) => (await one('SELECT * FROM check_bookings WHERE id=$1', [id]))!
  const net = async (id: string) => (await one(`SELECT COALESCE(sum(CASE kind WHEN 'payment' THEN amount ELSE -amount END),0)::bigint n FROM check_ledger WHERE booking_id=$1`, [id]))!.n
  const pay = (id: string, amount = 1_200_000, bank_ref = ref()) => adm.post(`/admin/check/bookings/${id}/payment`, { amount, bank_ref, note: '' })
  const paid = async (over = {}) => { const x = await checkBooking(e, 'accepted', over); assert.equal((await pay(x.id)).status, 200); return x }
  const fresh = async () => { adm = await admin(); await elevate(adm); e = await expert(adm); await openCheck() }

  it('입금을 확인하면 확정되고 같은 은행 거래는 한 번만 등록된다', async () => {
    await fresh()
    const { c, id } = await checkBooking(e, 'accepted')
    const p = (await c.get(`/check/bookings/${id}`)).json.payment
    assert.deepEqual([p.account, p.amount, p.memo], ['0123456789', 1_200_000, (await row(id)).code.replace('-', '')])
    assert.ok(p.qr.includes(p.memo) && p.qr.includes('54071200000'))
    const seen = async () => [(await c.get(`/check/bookings/${id}`)).json.pay, (await c.get('/check/bookings')).json.find((b: any) => b.id === id).pay]
    assert.deepEqual(await seen(), ['before', 'before'])
    await c.ok('POST', `/check/bookings/${id}/transfer-reported`); assert.deepEqual(await seen(), ['checking', 'checking'])
    assert.ok((await adm.get(`/admin/check/bookings?q=${p.memo}`)).json[0].transfer_reported_at)
    assert.equal((await pay(id, 1_200_000, 'FT-SAME')).status, 200); assert.deepEqual(await seen(), ['done', 'done'])
    assert.equal((await row(id)).status, 'confirmed')
    assert.equal((await c.get(`/check/bookings/${id}`)).json.payment, null)
    err(await pay(id, 1_200_000, 'FT-SAME'), 409, 'duplicate')
    assert.equal((await adm.get(`/admin/check/bookings/${id}`)).json.ledger.length, 1)
    assert.equal((await row(id)).refund_due, 0)
    err(await c.post(`/admin/check/bookings/${id}/payment`, { amount: 1, bank_ref: 'x', note: '' }), 403, 'forbidden')
  })
  it('부족하면 기다리고 넘치면 초과분만 환불한다', async () => {
    await fresh()
    const a = await checkBooking(e, 'accepted')
    await pay(a.id, 1_000_000)
    assert.equal((await row(a.id)).status, 'accepted')
    await q(`UPDATE check_bookings SET pay_by=now()-interval '1 minute' WHERE id=$1`, [a.id])
    await runCheckJobs() // 일부라도 받은 예약은 시간 초과로 취소하지 않는다
    assert.equal((await a.c.get(`/check/bookings/${a.id}`)).json.payment.amount, 200_000)
    await pay(a.id, 200_000)
    assert.equal((await row(a.id)).status, 'confirmed')
    const b = await checkBooking(e, 'accepted', { time: '14:00' })
    await pay(b.id, 1_500_000)
    assert.deepEqual([(await row(b.id)).status, (await row(b.id)).refund_due], ['confirmed', 300_000])
    const v = (await b.c.get(`/check/bookings/${b.id}/cancel-preview`)).json
    assert.deepEqual(v, { refund: 1_500_000, fee: 0 })
  })
  it('기한이 지나면 취소하되 입금을 신고한 예약은 남긴다', async () => {
    await fresh()
    const late = await checkBooking(e, 'accepted'), told = await checkBooking(e, 'accepted', { time: '14:00' }), silent = await checkBooking(e, 'requested', { date: tomorrow(4) })
    await told.c.ok('POST', `/check/bookings/${told.id}/transfer-reported`)
    await q(`UPDATE check_bookings SET pay_by=now()-interval '1 minute' WHERE id=ANY($1)`, [[late.id, told.id]])
    await q(`UPDATE check_bookings SET accept_by=now()-interval '1 minute' WHERE id=$1`, [silent.id])
    await runCheckJobs()
    assert.deepEqual([(await row(late.id)).status, (await row(told.id)).status, (await row(silent.id)).status], ['cancelled', 'accepted', 'cancelled'])
    // 입금하지 않아 끝났으면 같은 전문가에게, 전문가가 답하지 않았으면 다른 전문가를 찾게 한다
    const again = async (x: { c: any; id: string }) => { const one = (await x.c.get(`/check/bookings/${x.id}`)).json.retry, list = (await x.c.get('/check/bookings')).json.find((r: any) => r.id === x.id).retry; assert.deepEqual(one, list); return one && one.same }
    assert.deepEqual([await again(late), await again(silent), await again(told)], [true, false, null])
    await q(`UPDATE check_experts SET status='suspended' WHERE id=$1`, [e.expertId]); assert.equal(await again(late), false)
  })
  it('입금 신고와 시간 초과가 겹쳐도 결과가 엇갈리지 않는다', async () => {
    await fresh()
    for (let i = 0; i < 6; i++) {
      const { c, id } = await checkBooking(e, 'accepted', { date: tomorrow(3 + i) })
      await q(`UPDATE check_bookings SET pay_by=now()-interval '1 minute' WHERE id=$1`, [id])
      const [r] = await Promise.all([c.post(`/check/bookings/${id}/transfer-reported`), runCheckJobs()])
      assert.equal((await row(id)).status, r.status === 200 ? 'accepted' : 'cancelled')
    }
  })
  it('늦게 들어온 돈은 기록하고 전액 환불 대상으로 올린다', async () => {
    await fresh()
    const a = await checkBooking(e, 'accepted')
    await a.c.ok('POST', `/check/bookings/${a.id}/cancel`, { reason: '', expected_refund: 0 })
    assert.equal((await pay(a.id)).status, 200)
    assert.deepEqual([(await row(a.id)).status, (await row(a.id)).refund_due], ['cancelled', 1_200_000])
    await a.c.ok('POST', `/check/bookings/${a.id}/refund-account`, { refund_account: 'VCB 123 PHAM HOA' })
    assert.equal((await a.c.ok('GET', `/check/bookings/${a.id}`)).last_account, 'VCB 123 PHAM HOA')
    const b = await checkBooking(e, 'accepted')
    await q(`UPDATE check_bookings SET slot_start=now()-interval '1 hour', slot_end=now()+interval '1 hour' WHERE id=$1`, [b.id])
    await pay(b.id)
    assert.deepEqual([(await row(b.id)).status, (await row(b.id)).refund_due], ['cancelled', 1_200_000])
  })
  it('고객 취소는 시점에 따라 환불하고 미리 본 금액과 다르면 멈춘다', async () => {
    await fresh()
    const a = await paid()
    err(await a.c.post(`/check/bookings/${a.id}/cancel`, { reason: '', expected_refund: 1_200_000 }), 400, 'refund_account_required')
    await a.c.ok('POST', `/check/bookings/${a.id}/cancel`, { reason: 'Đổi ý', expected_refund: 1_200_000, refund_account: 'VCB 1 HOA' })
    assert.equal((await row(a.id)).refund_due, 1_200_000)
    const b = await paid()
    // 입금 2시간 뒤, 검수 5시간 전: 수수료 차감 구간
    await q(`UPDATE check_bookings SET confirmed_at=now()-interval '2 hours', slot_start=now()+interval '5 hours', slot_end=now()+interval '7 hours' WHERE id=$1`, [b.id])
    const near = new Date(Date.now() + 5 * 3600e3), eve = new Date(localToUtc(near.toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }), '18:00', 'Asia/Ho_Chi_Minh').getTime() - 864e5)
    const want = Date.now() < eve.getTime() ? 1_200_000 : 1_000_000
    assert.equal((await b.c.get(`/check/bookings/${b.id}/cancel-preview`)).json.refund, want)
    err(await b.c.post(`/check/bookings/${b.id}/cancel`, { reason: '', expected_refund: 5, refund_account: 'x 123' }), 409, 'refund_changed')
    await q(`UPDATE check_bookings SET slot_start=now()-interval '1 minute' WHERE id=$1`, [b.id])
    await b.c.ok('POST', `/check/bookings/${b.id}/cancel`, { reason: '', expected_refund: 0 })
    assert.equal((await row(b.id)).refund_due, 0)
    err(await adm.post(`/admin/check/bookings/${b.id}/cancel`, { reason: 'Hỗ trợ khách', refund: 1_200_001 }), 409, 'refund_exceeds')
    await adm.ok('POST', `/admin/check/bookings/${b.id}/cancel`, { reason: 'Hỗ trợ khách', refund: 500_000 })
    assert.equal((await row(b.id)).refund_due, 500_000)
  })
  it('전문가 취소와 노쇼는 전액 환불한다', async () => {
    await fresh()
    const a = await paid()
    await q(`UPDATE check_bookings SET confirmed_at=now()-interval '2 hours', slot_start=now()+interval '1 minute' WHERE id=$1`, [a.id])
    err(await adm.post(`/admin/check/bookings/${a.id}/no-show`, { note: 'x' }), 409, 'too_early')
    await e.ok('POST', `/check/pro/bookings/${a.id}/cancel`, { reason: 'Xe hỏng' })
    assert.equal((await row(a.id)).refund_due, 1_200_000)
    const b = await paid()
    await q(`UPDATE check_bookings SET slot_start=now()-interval '1 hour' WHERE id=$1`, [b.id])
    await adm.ok('POST', `/admin/check/bookings/${b.id}/no-show`, { note: 'Không đến' })
    assert.deepEqual([(await row(b.id)).status, (await row(b.id)).refund_due], ['no_show', 1_200_000])
  })
  it('환불은 재확인이 필요하고 동시에 눌러도 한도를 넘지 않는다', async () => {
    await fresh()
    const a = await paid()
    await e.ok('POST', `/check/pro/bookings/${a.id}/cancel`, { reason: 'Xe hỏng' })
    const refund = (c: Client, amount: number) => c.post(`/admin/check/bookings/${a.id}/refund`, { amount, bank_ref: ref(), note: '' })
    err(await refund(await admin(), 1_200_000), 403, 'elevation_required')
    err(await refund(adm, 1_200_001), 409, 'refund_exceeds')
    const rs = await Promise.all([refund(adm, 1_200_000), refund(adm, 1_200_000)])
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409])
    assert.deepEqual([(await row(a.id)).refund_due, await net(a.id)], [0, 0])
    assert.deepEqual((await a.c.get(`/check/bookings/${a.id}`)).json.money, { paid: 1_200_000, refunded: 1_200_000 })
  })
  it('잘못 등록한 기록은 반대 기록으로 정정한다', async () => {
    await fresh()
    const wrong = await checkBooking(e, 'accepted'), right = await checkBooking(e, 'accepted', { time: '14:00' })
    await pay(wrong.id, 1_200_000, 'FT-MOVE')
    const l = (await adm.get(`/admin/check/bookings/${wrong.id}`)).json.ledger[0]
    const reverse = () => adm.post(`/admin/check/bookings/${wrong.id}/reverse`, { ledger_id: l.id, note: 'Nhầm' })
    err(await reverse(), 409, 'cancel_first')
    await adm.ok('POST', `/admin/check/bookings/${wrong.id}/cancel`, { reason: 'Nhầm lịch', refund: 0 })
    assert.equal((await reverse()).status, 200)
    err(await reverse(), 409, 'duplicate')
    assert.deepEqual([await net(wrong.id), (await row(wrong.id)).refund_due], [0, 0])
    assert.equal((await pay(right.id, 1_200_000, 'FT-MOVE')).status, 200) // 올바른 예약에 다시 등록
    assert.equal((await row(right.id)).status, 'confirmed')
    await e.ok('POST', `/check/pro/bookings/${right.id}/cancel`, { reason: 'Bận' })
    await adm.ok('POST', `/admin/check/bookings/${right.id}/refund`, { amount: 1_200_000, bank_ref: ref(), note: '' })
    const r = (await adm.get(`/admin/check/bookings/${right.id}`)).json.ledger.find((x: any) => x.kind === 'refund')
    await adm.ok('POST', `/admin/check/bookings/${right.id}/reverse`, { ledger_id: r.id, note: 'Chuyển lỗi' })
    assert.equal((await row(right.id)).refund_due, 1_200_000)
  })
  it('기한 알림은 한 번만 보낸다', async () => {
    await fresh()
    const a = await checkBooking(e, 'accepted')
    await q(`UPDATE check_bookings SET pay_by=now()+interval '20 minutes' WHERE id=$1`, [a.id])
    await runCheckJobs(); await runCheckJobs()
    assert.equal((await one(`SELECT count(*) n FROM notifications WHERE type='check_booking_pay_soon' AND link=$1`, [`/bookings/${a.id}`]))!.n, 1)
  })
})

describe('관리자 할 일과 출시 전환', () => {
  it('할 일 건수와 목록이 맞는다', async () => {
    const adm = await admin()
    const before = await adm.ok('GET', '/admin/check/todo')
    const n = async (todo: string) => (await adm.ok('GET', `/admin/check/bookings?todo=${todo}`)).length
    const listed = { payments: await n('payments'), refunds: await n('refunds'), overdue: await n('overdue'), suspended_with_bookings: await n('suspended_with_bookings'), report_late: await n('report_late'), disputes: await n('disputes') }
    await openCheck()
    const e = await expert(adm)
    const a = await checkBooking(e, 'accepted'), b = await checkBooking(e, 'accepted', { time: '14:00' })
    await a.c.ok('POST', `/check/bookings/${a.id}/transfer-reported`)
    await adm.ok('POST', `/admin/check/bookings/${b.id}/payment`, { amount: 1_200_000, bank_ref: 'TODO-1' })
    await q(`UPDATE check_bookings SET slot_start=now()-interval '5 hours', slot_end=now()-interval '3 hours', refund_due=1 WHERE id=$1`, [b.id])
    await adm.ok('POST', `/admin/check/experts/${e.expertId}`, { status: 'suspended', note: 'Kiểm tra' })
    const c = await customer(); const doc = (await c.upload('expert_cert', await png())).json.id
    await c.ok('POST', '/check/pro/apply', { ...expertProfile, certs: [doc] })
    const after: Record<string, number> = await adm.ok('GET', '/admin/check/todo')
    assert.deepEqual(after, { ...before, experts: before.experts + 1, payments: before.payments + 1, refunds: before.refunds + 1, overdue: before.overdue + 1, suspended_with_bookings: before.suspended_with_bookings + 2, report_late: before.report_late, disputes: before.disputes, reviews: before.reviews, payouts: before.payouts, accounts: before.accounts })
    for (const [k, v] of Object.entries(listed)) { assert.equal(await n(k), (after as any)[k], k); assert.equal(before[k], v, k) }
    assert.equal((await c.get('/admin/check/todo')).status, 403)
    // 취소로 끝난 시험 예약은 세지 않고, 실제 예약은 정리할 때까지 남는다
    const left = async () => { const t = await adm.ok('GET', '/admin/check/todo'); assert.deepEqual([t.payments, t.refunds], [await n('payments'), await n('refunds')]); return [t.payments - before.payments, t.refunds - before.refunds] }
    await q(`UPDATE check_bookings SET status='cancelled', refund_due=1 WHERE id=ANY($1)`, [[a.id, b.id]]); assert.deepEqual(await left(), [1, 2])
    await q('UPDATE check_bookings SET is_test=true WHERE id=ANY($1)', [[a.id, b.id]]); assert.deepEqual(await left(), [0, 0])
    await q('UPDATE check_bookings SET is_test=false WHERE id=ANY($1)', [[a.id, b.id]]); await elevate(adm)
    await adm.ok('POST', `/admin/check/bookings/${a.id}/not-arrived`); await adm.ok('POST', `/admin/check/bookings/${b.id}/cancel`, { refund: 0, reason: 'Đã xử lý' }); await q('UPDATE check_bookings SET refund_due=0 WHERE id=$1', [a.id]); assert.deepEqual(await left(), [0, 0])
  })
  it('계좌나 가격이 없으면 열 수 없고, 열린 동안 계좌를 지울 수 없다', async () => {
    const adm = await admin(); await elevate(adm)
    const bank = { bin: '970436', bank: 'Vietcombank', account: '0123456789', name: 'MOBIRO' }
    const put = (b: any) => adm.put('/admin/settings', b)
    assert.equal((await put({ check_open: false, check_bank: null })).status, 200)
    err(await put({ check_open: true }), 409, 'check_not_ready')
    await q('UPDATE check_classes SET price=NULL')
    err(await put({ check_open: true, check_bank: bank }), 409, 'check_not_ready')
    assert.equal((await one(`SELECT value FROM settings WHERE key='check_bank'`))!.value, null)
    await q(`UPDATE check_classes SET price=900000 WHERE code='small'`)
    assert.equal((await put({ check_open: true, check_bank: bank, check_commission_rate: 20, check_cancel_fee: 100_000, check_contract_price: null })).status, 200)
    err(await put({ check_bank: null }), 409, 'check_not_ready')
    err(await put({ check_bank: { ...bank, bin: 'VCB' } }), 400, 'invalid_input')
    err(await adm.put('/admin/check/classes/small', { price: null }), 409, 'check_not_ready')
  })
  it('CHECK가 열리면 Care의 구매 전 점검은 새로 받지 않고 기존 예약은 끝까지 간다', async () => {
    const adm = await admin()
    await q(`UPDATE settings SET value='false' WHERE key='check_open'`)
    const cat = (await one(`SELECT id FROM categories WHERE slug='inspection'`))!.id
    const s = await shop(adm)
    const p = await s.ok('POST', '/partner/products', { ...oil, category_id: cat }), other = await s.ok('POST', '/partner/products', oil)
    const c = await customer(); const v = await c.ok('POST', '/vehicles', car)
    const book = (product_id: string, time: string) => c.post('/bookings', { key: key(), product_id, vehicle_id: v.id, options: [], date: tomorrow(2), time, expected_total: 1_000_000 })
    const old = await book(p.id, '09:00'); assert.equal(old.status, 200)
    await openCheck()
    err(await book(p.id, '10:00'), 409, 'moved_to_check')
    err(await c.post('/quote-requests', { key: key(), vehicle_id: v.id, region_id: 5, category_id: cat, items: 'Kiểm tra xe' }), 409, 'moved_to_check')
    assert.equal((await book(other.id, '11:00')).status, 200)
    await s.ok('POST', `/partner/bookings/${old.json.id}/move`, { to: 'confirmed' })
  })
})

describe('최종 검토에서 나온 문제', () => {
  let adm: Client, e: Awaited<ReturnType<typeof expert>>
  const row = async (id: string) => (await one('SELECT * FROM check_bookings WHERE id=$1', [id]))!
  const pay = (id: string, amount: number, bank_ref: string = key()) => adm.post(`/admin/check/bookings/${id}/payment`, { amount, bank_ref })
  const queue = async (id: string) => (await adm.ok('GET', '/admin/check/bookings?todo=payments')).some((b: any) => b.id === id)
  const inbox = async (c: Client) => (await q(`SELECT n.type FROM notifications n JOIN sessions s USING (user_id) WHERE s.revoked_at IS NULL AND user_id=$1 ORDER BY n.id`, [(await c.get('/me')).json.user.id])).map((x: any) => x.type)
  const start = async () => { await openCheck(); adm = await admin(); await elevate(adm); e = await expert(adm) }

  it('입금했다고 알린 뒤 취소해도 확인할 때까지 관리자 목록에 남는다', async () => {
    await start()
    const { c, id } = await checkBooking(e)
    await c.ok('POST', `/check/bookings/${id}/transfer-reported`)
    await c.ok('POST', `/check/bookings/${id}/cancel`, { expected_refund: 0 })
    assert.ok(await queue(id))
    err(await c.del('/me'), 409, 'active_bookings')
    // 입금이 확인되기 전에는 환불 계좌를 받지 않고, 확인되면 알리고 받는다
    err(await c.post(`/check/bookings/${id}/refund-account`, { refund_account: 'VCB 123 PHAM HOA' }), 409, 'invalid_transition')
    assert.equal((await pay(id, 1_200_000)).status, 200); assert.ok((await inbox(c)).includes('check_booking_refund_due'))
    await c.ok('POST', `/check/bookings/${id}/refund-account`, { refund_account: 'VCB 123 PHAM HOA' })
    assert.ok(!(await queue(id)))
    assert.deepEqual([(await row(id)).refund_due, (await row(id)).refund_account], [1_200_000, 'VCB 123 PHAM HOA'])
    assert.equal((await inbox(c)).at(-1), 'check_booking_refund_due')
  })
  it('들어온 돈이 없으면 관리자가 신고를 정리하고 고객은 다시 입금할 수 있다', async () => {
    await start()
    const a = await checkBooking(e), b = await checkBooking(e, 'accepted', { time: '14:00' })
    for (const x of [a, b]) await x.c.ok('POST', `/check/bookings/${x.id}/transfer-reported`)
    await q(`UPDATE check_bookings SET pay_by=now()-interval '1 hour' WHERE id=$1`, [a.id])
    await b.c.ok('POST', `/check/bookings/${b.id}/cancel`, { expected_refund: 0 })
    for (const x of [a, b]) { await adm.ok('POST', `/admin/check/bookings/${x.id}/not-arrived`); assert.ok(!(await queue(x.id))); assert.equal((await inbox(x.c)).at(-1), 'check_booking_not_arrived') }
    await runCheckJobs()
    assert.equal((await row(a.id)).status, 'accepted')
    assert.ok((await row(a.id)).pay_by > new Date())
    err(await adm.post(`/admin/check/bookings/${a.id}/not-arrived`), 409, 'invalid_transition')
    assert.equal((await b.c.del('/me')).status, 200)
  })
  it('잘못 적은 입금액을 예약을 취소하지 않고 고친다', async () => {
    await start()
    const { id } = await checkBooking(e)
    const fix = async (x: any) => { const l = (await adm.ok('GET', `/admin/check/bookings/${id}`)).ledger.findLast((y: any) => !y.reversed && !y.reverses_id); return adm.post(`/admin/check/bookings/${id}/reverse`, { ledger_id: l.id, note: 'Nhập sai', ...x }) }
    await pay(id, 12_000_000, 'FIX-1')
    assert.equal((await row(id)).refund_due, 10_800_000)
    err(await fix({}), 409, 'cancel_first')
    err(await fix({ amount: 1_000_000 }), 409, 'cancel_first')
    assert.equal((await fix({ amount: 1_200_000 })).status, 200)
    assert.deepEqual([(await row(id)).status, (await row(id)).refund_due], ['confirmed', 0])
    const d = await adm.ok('GET', `/admin/check/bookings/${id}`)
    assert.deepEqual([d.money, d.ledger.length, d.ledger.at(-1).bank_ref], [{ paid: 1_200_000, refunded: 0 }, 3, 'FIX-1'])
    // 입금 대기 예약은 고친 금액이 전액이면 확정된다
    const b = await checkBooking(e, 'accepted', { time: '14:00' })
    await pay(b.id, 120_000, 'FIX-2')
    const l = (await adm.ok('GET', `/admin/check/bookings/${b.id}`)).ledger[0]
    await adm.ok('POST', `/admin/check/bookings/${b.id}/reverse`, { ledger_id: l.id, note: 'Nhập sai', amount: 1_200_000 })
    assert.equal((await row(b.id)).status, 'confirmed')
    // 환불 금액을 잘못 적은 경우
    await b.c.ok('POST', `/check/bookings/${b.id}/cancel`, { expected_refund: 1_200_000, refund_account: 'VCB 123' })
    await adm.ok('POST', `/admin/check/bookings/${b.id}/refund`, { amount: 120_000, bank_ref: 'FIX-3' })
    const r = (await adm.ok('GET', `/admin/check/bookings/${b.id}`)).ledger.at(-1)
    err(await adm.post(`/admin/check/bookings/${b.id}/reverse`, { ledger_id: r.id, note: 'Nhập sai', amount: 1_300_000 }), 409, 'refund_exceeds')
    await adm.ok('POST', `/admin/check/bookings/${b.id}/reverse`, { ledger_id: r.id, note: 'Nhập sai', amount: 1_200_000 })
    assert.equal((await row(b.id)).refund_due, 0)
  })
  it('입금이 모자라면 신고 상태를 풀고 다시 입금할 시간을 준다', async () => {
    await start()
    const { c, id } = await checkBooking(e)
    await c.ok('POST', `/check/bookings/${id}/transfer-reported`)
    await q(`UPDATE check_bookings SET pay_by=now()-interval '1 hour' WHERE id=$1`, [id])
    await pay(id, 1_000_000)
    const d = (await c.get(`/check/bookings/${id}`)).json
    assert.deepEqual([d.booking.transfer_reported_at, d.payment.amount, d.money.paid], [null, 200_000, 1_000_000])
    assert.ok(new Date(d.payment.pay_by) > new Date())
    await c.ok('POST', `/check/bookings/${id}/transfer-reported`)
    assert.ok(await queue(id))
  })
  it('지역이 중지돼도 전문가는 일정을 저장한다', async () => {
    await start()
    const g = (await one(`INSERT INTO regions (country,city,name_ko,name_vi,lat,lng,sort,services) VALUES ('VN','HCM','임시','Tạm',10,106,99,'{check}') RETURNING id`))!.id
    const put = (ids: number[]) => e.put('/check/pro/schedule', { hours: { 1: ['08:00', '18:00'] }, closed_dates: [], regions: ids.map((region_id) => ({ region_id, travel_fee: 0 })) })
    assert.equal((await put([5, g])).status, 200)
    await q('UPDATE regions SET active=false WHERE id=$1', [g])
    assert.equal((await put([5, g])).status, 200)
    assert.equal((await put([5])).status, 200)
    err(await put([5, g]), 400, 'invalid_input')
  })
  it('문의 답변은 CHECK 주소에서도 알린다', async () => {
    const c = await customer(), a = await admin(), host = new URL(cfg.checkOrigin).host
    const { id } = await c.ok('POST', '/inquiries', { body: 'Xin hỏi' })
    await a.ok('POST', `/admin/inquiries/${id}`, { reply: 'Chào bạn' })
    for (const h of [host, 'localhost:4000']) {
      assert.equal((await c.call('GET', '/me', undefined, { host: h })).json.unread, 1)
      assert.equal((await c.call('GET', '/notifications', undefined, { host: h })).json.length, 1)
    }
  })
  it('취소 수수료는 신청할 때의 금액으로 고정된다', async () => {
    await start()
    const { c, id } = await checkBooking(e)
    await pay(id, 1_200_000)
    await q(`UPDATE check_bookings SET confirmed_at=now()-interval '2 hours', slot_start=now()+interval '2 hours', slot_end=now()+interval '4 hours' WHERE id=$1`, [id])
    await q(`UPDATE settings SET value='900000' WHERE key='check_cancel_fee'`)
    assert.deepEqual((await c.get(`/check/bookings/${id}/cancel-preview`)).json, { refund: 1_000_000, fee: 200_000 })
  })
})

describe('전문가 진행 이력', () => {
  it('자기 예약만 달과 검색어로 찾고 상태가 바뀐 기록을 함께 받는다', async () => {
    const adm = await admin(); await openCheck()
    const e = await expert(adm), other = await expert(adm), a = await checkBooking(e, 'accepted')
    const find = async (x: string, who = e) => (await who.ok('GET', '/check/pro/history?' + x)).rows as any[]
    const [r] = await find('')
    assert.equal(r.id, a.id)
    assert.deepEqual(r.events.map((v: any) => v.to_status), ['requested', 'accepted'])
    assert.equal(r.pay, null)
    // 확정 전에는 이력에서도 주소와 연락처가 보이지 않는다
    assert.deepEqual([r.address, r.user_phone, r.seller_phone], [undefined, null, undefined])
    assert.equal((await find('')).length, 1); assert.equal((await find('', other)).length, 0)
    const month = new Date(Date.parse(r.slot_start) + 7 * 3600e3).toISOString().slice(0, 7)
    assert.equal((await find('month=' + month)).length, 1); assert.equal((await find('month=2020-01')).length, 0)
    assert.equal((await find('q=' + r.code.toLowerCase())).length, 1); assert.equal((await find('q=%25')).length, 0)
    // 끝난 예약에는 상세와 같은 지급 상태와 금액이 붙고, 다른 전문가의 것은 섞이지 않는다
    await e.ok('POST', `/check/pro/bookings/${a.id}/cancel`, { reason: '차가 고장났습니다' })
    const off = (await find(''))[0], one = await e.ok('GET', `/check/pro/bookings/${a.id}`), list = await e.ok('GET', '/check/pro/bookings')
    assert.deepEqual([off.pay, off.cancelled_by, off.cancel_reason], [{ state: 'none', amount: 0 }, 'expert', '차가 고장났습니다'])
    assert.deepEqual([one.pay.state, one.pay.amount], ['none', 0]); assert.deepEqual(list[0].pay, off.pay)
    err(await e.get('/check/pro/history?month=2026-13'), 400, 'invalid_input')
    err(await (await customer()).get('/check/pro/history'), 404, 'no_expert')
  })
})

describe('로그인 유지', () => {
  const host = { host: new URL(cfg.checkOrigin).host }, days = async (c: Client) => Number((await one(`SELECT extract(epoch FROM expires_at-now())/86400 d FROM sessions s WHERE token_hash=$1`, [sha(c.cookie.split('=')[1])]))!.d)
  it('CHECK을 열면 기간이 늘어나고, Care와 관리자는 그대로다. 로그아웃하면 끝난다', async () => {
    const c = await customer()
    await c.get('/me'); assert.ok(await days(c) < 31)
    const r = await c.call('GET', '/me', undefined, host)
    assert.match(String(r.headers['set-cookie']), /care_session=.*Max-Age=15552000/); assert.ok(await days(c) > 179)
    assert.equal((await c.call('GET', '/me', undefined, host)).headers['set-cookie'], undefined, '하루에 한 번만')
    const a = await admin(); await a.call('GET', '/me', undefined, host); assert.ok(await days(a) < 1)
    const old = c.cookie; await c.ok('POST', '/auth/logout'); c.cookie = old
    assert.equal((await c.call('GET', '/me', undefined, host)).json.user, null)
  })
})
