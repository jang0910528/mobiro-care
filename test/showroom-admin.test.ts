import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, it } from 'node:test'
import { randomUUID } from 'node:crypto'
import { guessParts } from '../shared/showroom.ts'
import { admin, app, Client, customer, elevate, expert, one, openCheck, png, pool, published, q } from './helpers.ts'

after(async () => { await app.close(); await pool.end() })
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
let adm: Client, e: Awaited<ReturnType<typeof expert>>
before(async () => { adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm) })
/** 가장 작은 GLB: 삼각형 하나 */
const glb = (over: any = {}, pad = 0) => {
  const j = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Hood_01', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }], bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36 }], ...over }
  let t = JSON.stringify(j); while (t.length % 4) t += ' '
  const bin = Buffer.alloc(36 + pad); for (const [i, v] of [0, 0, 0, 1, 0, 0, 0, 1, 0].entries()) bin.writeFloatLE(v, i * 4)
  const h = Buffer.alloc(20), b = Buffer.alloc(8); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + t.length + bin.length, 8); h.writeUInt32LE(t.length, 12); h.writeUInt32LE(0x4e4f534a, 16); b.writeUInt32LE(bin.length, 0); b.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([h, Buffer.from(t), b, bin])
}
const send = async (c: Client, url: string, buf: Buffer, name = 'vios.glb') => {
  const m = 'x' + randomUUID(), payload = Buffer.concat([Buffer.from(`--${m}\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: model/gltf-binary\r\n\r\n`), buf, Buffer.from(`\r\n--${m}--\r\n`)])
  const r = await app.inject({ method: 'POST', url: '/api' + url, remoteAddress: c.ip, headers: { cookie: c.cookie, 'content-type': 'multipart/form-data; boundary=' + m }, payload })
  return { status: r.statusCode, json: r.json() }
}
const raw = (c: Client, url: string) => app.inject({ method: 'GET', url: '/api' + url, remoteAddress: c.ip, headers: { cookie: c.cookie } })
const BODY = { name: 'Vios 2023', generation: 'XP150', make: 'Toyota', model: 'Vios', year_from: null, year_to: null, body: 'sedan', color: 'white', image_id: null, conf: { turn: 90, length: 4.42, paint: 'body', parts: { hood: 'Hood_01' }, open: ['hood'], spots: { hood: { at: [1, 1, 0], out: [0, 1, 0] } } }, license_name: 'Royalty Free', license_url: 'https://example.com/l', license_until: null, commercial: true }
const make = async (over: any = {}) => { const r = await send(adm, '/admin/check/3d', glb()); assert.equal(r.status, 200, JSON.stringify(r.json)); await adm.ok('PUT', '/admin/check/3d/' + r.json.id, { ...BODY, ...over }); return r.json.id as string }
const on = (id: string) => adm.ok('POST', `/admin/check/3d/${id}/on`)
const all = async () => q(`UPDATE check_3d_models SET status='off'`)
const roomOf = async (x: { c: Client; id: string }) => (await x.c.ok('GET', `/check/bookings/${x.id}/showroom`)).showroom.model

describe('3D 모델', () => {
  it('GLB만 받고, 바깥 파일을 부르거나 압축한 것, 너무 큰 것은 까닭을 알려 준다', async () => {
    const up = (b: Buffer) => send(adm, '/admin/check/3d', b)
    err(await up(Buffer.from('not a model at all, sorry about that')), 400, 'glb_invalid')
    err(await up(glb({ meshes: [] })), 400, 'glb_invalid')
    err(await up(glb({ buffers: [{ byteLength: 36, uri: 'https://example.com/a.bin' }] })), 400, 'glb_external')
    err(await up(glb({ extensionsRequired: ['KHR_draco_mesh_compression'] })), 400, 'glb_packed')
    err(await up(glb({}, 4_400_000)), 413, 'glb_too_large')
    err(await send(await customer(), '/admin/check/3d', glb()), 403, 'forbidden')
    // 지금 쓰는 기본 세단도 같은 규칙을 지난다
    assert.equal((await up(readFileSync('web/src/check/showroom/sedan.glb'))).status, 200)
  })
  it('이용 허락을 적어야 켤 수 있고, 켜기 전에는 관리자만 받는다', async () => {
    const id = await make({ commercial: false }), url = `/check/3d/${id}.glb`
    err(await adm.call('POST', `/admin/check/3d/${id}/on`), 409, 'model3d_license')
    assert.equal((await raw(new Client(), url)).statusCode, 404); assert.equal((await raw(adm, url)).statusCode, 200)
    await adm.ok('PUT', '/admin/check/3d/' + id, BODY); await on(id)
    const r = await raw(new Client(), url)
    assert.deepEqual([r.statusCode, r.headers['content-type'], r.rawPayload.subarray(0, 4).toString()], [200, 'model/gltf-binary', 'glTF']); assert.match(r.headers['cache-control'] as string, /immutable/)
    await all()
  })
  it('새 쇼룸은 맞는 모델을 쓰고, 이미 만든 쇼룸은 그대로다', async () => {
    const old = await published(adm, e); assert.equal(await roomOf(old), null)
    const id = await make(); await on(id); assert.equal(await roomOf(old), null)
    const x = await published(adm, e), m = await roomOf(x)
    assert.deepEqual([m.id, m.kind, m.version, m.conf.parts.hood], [id, 'own', 1, 'Hood_01'])
    // 새 버전을 켜도 먼저 만든 쇼룸은 옛 버전을 지킨다
    const v2 = (await adm.ok('POST', `/admin/check/3d/${id}/copy`)).id; await on(v2)
    assert.deepEqual((await q('SELECT version,status FROM check_3d_models WHERE id=ANY($1) ORDER BY version', [[id, v2]])).map((r) => [r.version, r.status]), [[1, 'off'], [2, 'active']])
    assert.equal((await roomOf(x)).id, id)
    // 관리자가 보고 바꾼다. 기록이 남는다
    err(await adm.call('PUT', `/admin/check/showrooms/${x.id}/model`, { model_id: id, reason: '' }), 404, 'not_found')
    await adm.ok('PUT', `/admin/check/showrooms/${x.id}/model`, { model_id: v2, reason: '새 버전' }); assert.equal((await roomOf(x)).version, 2)
    assert.equal((await one(`SELECT detail FROM audit_logs WHERE action='check_showroom.model' AND target=$1`, [x.id]))!.detail.reason, '새 버전')
    await adm.ok('PUT', `/admin/check/showrooms/${x.id}/model`, { model_id: null, reason: '' }); assert.equal(await roomOf(x), null)
    assert.equal((await new Client().ok('GET', '/check/example')).showroom.model.id, v2)
    await all()
  })
  it('켠 모델은 이용 허락만 고치고, 기한이 지나면 쓰지 않는다', async () => {
    const id = await make(); await on(id); const x = await published(adm, e)
    await adm.ok('PUT', '/admin/check/3d/' + id, { ...BODY, name: '다른 이름', license_name: 'New' })
    assert.deepEqual(Object.values((await one('SELECT name,license_name FROM check_3d_models WHERE id=$1', [id]))!), ['Vios 2023', 'New'])
    err(await adm.del('/admin/check/3d/' + id), 409, 'model3d_locked'); err(await send(adm, `/admin/check/3d/${id}/file`, glb()), 409, 'model3d_locked')
    await adm.ok('PUT', '/admin/check/3d/' + id, { ...BODY, license_until: '2020-01-01' })
    assert.equal(await roomOf(x), null); assert.equal((await one('SELECT status FROM check_3d_models WHERE id=$1', [id]))!.status, 'off')
    assert.equal((await raw(new Client(), `/check/3d/${id}.glb`)).statusCode, 404)
  })
  it('연식이 맞는 전용 모델, 연식 없는 전용 모델, 같은 차체 순으로 고른다', async () => {
    const shared = await make({ make: '', model: '', name: '공통 세단' }); await on(shared)
    const pick = async () => (await adm.ok('GET', `/admin/check/showrooms/${x.id}`)).best?.id
    const x = await published(adm, e); assert.equal((await roomOf(x)).kind, 'body')
    const past = await make({ year_from: 2000, year_to: 2010 }); await on(past); assert.equal(await pick(), shared)
    const any = await make(); await on(any); assert.equal(await pick(), any)
    const now = await make({ year_from: 2020, year_to: 2024 }); await on(now); assert.equal(await pick(), now)
    err(await adm.call('PUT', '/admin/check/3d/' + (await make()), { ...BODY, year_from: 2024, year_to: 2020 }), 400, 'invalid_input')
    await all()
  })
  it('초안은 지우고, 다른 버전과 함께 쓰는 파일은 남긴다', async () => {
    const id = await make({ image_id: (await adm.upload('check_3d_image', await png())).json.id }); await on(id)
    const copy = (await adm.ok('POST', `/admin/check/3d/${id}/copy`)).id; assert.equal((await adm.del('/admin/check/3d/' + copy)).status, 200)
    assert.equal((await raw(adm, `/check/3d/${id}.glb`)).statusCode, 200)
    const d = await make(), f = (await one('SELECT file_id FROM check_3d_models WHERE id=$1', [d]))!.file_id
    await adm.ok('GET', '/admin/check/3d'); assert.equal((await adm.del('/admin/check/3d/' + d)).status, 200); assert.equal((await one('SELECT count(*) n FROM files WHERE id=$1', [f]))!.n, 0)
    await all()
  })
  it('모든 차종에 차체 유형이 있다', async () => { assert.deepEqual(await q('SELECT make,model FROM check_models WHERE body IS NULL'), []) })
})

describe('쇼룸 관리와 통계', () => {
  const ev = (c: Client, name: string, over: any = {}) => c.call('POST', '/check/showroom-events', { visit: randomUUID(), place: 'example', name, ...over })
  it('목록은 대기, 완료, 열기 실패를 나누고 미리보기에 부위 연결을 보인다', async () => {
    const x = await published(adm, e), state = async (s: string) => (await adm.ok('GET', `/admin/check/showrooms?state=${s}&q=${x.code}`)).length
    assert.deepEqual([await state('wait'), await state('ready'), await state('failed')], [0, 1, 0])
    assert.equal((await ev(x.c, 'failed', { place: 'own', booking: x.id })).status, 204); assert.equal(await state('failed'), 1)
    await ev(x.c, 'ready', { place: 'own', booking: x.id, ms: 900 }); assert.equal(await state('failed'), 0)
    const d = await adm.ok('GET', `/admin/check/showrooms/${x.id}`)
    assert.ok(d.preview && d.photos >= 19 && d.map.linked > 100 && d.map.paper > 0 && Array.isArray(d.map.loose)); assert.deepEqual([d.loads.failed, d.loads.ready], [1, 1])
    assert.equal(d.report.content.private, undefined); err(await x.c.get(`/admin/check/showrooms/${x.id}`), 403, 'forbidden'); err(await adm.get('/admin/check/showrooms/' + randomUUID()), 404, 'not_found')
  })
  it('남의 예약에는 기록할 수 없고, 누구인지는 남기지 않으며, 관리자는 세지 않는다', async () => {
    const x = await published(adm, e), n = async () => (await one(`SELECT count(*) n FROM events WHERE name LIKE 'sr\\_%'`))!.n
    err(await ev(await customer(), 'open', { booking: x.id }), 404, 'not_found'); err(await ev(new Client(), 'open', { booking: x.id }), 404, 'not_found')
    err(await ev(new Client(), 'hack'), 400, 'invalid_input'); err(await ev(new Client(), 'part', { part: 'wing' }), 400, 'invalid_input')
    const before = await n(); await ev(adm, 'open'); assert.equal(await n(), before)
    await ev(x.c, 'open', { place: 'own', booking: x.id }); assert.equal(await n(), before + 1)
    assert.equal((await one(`SELECT user_id FROM events WHERE name='sr_open' ORDER BY id DESC LIMIT 1`))!.user_id, null)
  })
  it('같은 방문은 한 번만 세고, 비율에 쓸 수를 낸다', async () => {
    await q(`DELETE FROM events WHERE name LIKE 'sr\\_%'`)
    const a = randomUUID(), b = randomUUID(), c = new Client()
    for (const v of [a, a, b]) await ev(c, 'home', { visit: v, place: 'home' })
    await ev(c, 'open', { visit: a }); await ev(c, 'ready', { visit: a, ms: 2000 }); await ev(c, 'failed', { visit: b }); await ev(c, 'faults', { visit: a })
    for (const p of ['engine', 'engine', 'roof']) await ev(c, 'part', { visit: a, part: p })
    await ev(c, 'leave', { visit: a, ms: 20_000 }); await ev(c, 'leave', { visit: a, ms: 10_000 }); await ev(c, 'booked', { visit: a, place: 'home' })
    const day = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10), s = await adm.ok('GET', `/admin/check/showroom-stats?from=${day}&to=${day}`)
    assert.deepEqual([s.home, s.trial, s.booked, s.faults, s.ready, s.failed, s.stay, s.load_ms], [2, 1, 1, 1, 1, 1, 30, 2000])
    assert.deepEqual(s.parts, [{ part: 'engine', n: 2 }, { part: 'roof', n: 1 }]); assert.ok(s.published > 0 && s.cars[0].model === 'Vios' && s.cars[0].own === false)
    err(await c.get(`/admin/check/showroom-stats?from=${day}&to=${day}`), 401, 'login_required')
  })
})

describe('예시 쇼룸', () => {
  const get = () => adm.ok('GET', '/admin/check/example'), pub = () => new Client().ok('GET', '/check/example')
  it('차와 결과를 바꾸면 점수도 다시 계산하고, 되돌리면 처음 예시가 나온다', async () => {
    const first = await pub(), { value, items } = await get(); assert.deepEqual([first.showroom.own, first.report.content.inspected_vehicle.model, items.length > 100], [false, 'Vios', true])
    const pic = async () => (await adm.upload('check_3d_image', await png())).json.id as string, [photo, banner, shot] = [await pic(), await pic(), await pic()]
    const x = { ...value, make: 'Hyundai', model: 'Tucson', mileage: 40_000, photo, banner, findings: [{ code: 'brake1', answer: 'defect', note_vi: 'Mòn', note_ko: '마모', cost_min: 1_000_000, cost_max: 2_000_000, spot: 'tire_fl', photo: shot }] }
    await adm.ok('PUT', '/admin/check/example', x); const y = await pub(), item = y.report.content.sections.flatMap((s: any) => s.items).find((i: any) => i.code === 'brake1')
    assert.deepEqual([y.showroom.own, y.report.content.inspected_vehicle.model, y.showroom.photo, item.answer, item.photos, y.translation.texts.notes.brake1, y.showroom.spots.brake1], [true, 'Tucson', photo, 'defect', [shot], '마모', ['tire_fl']])
    assert.notDeepEqual(y.report.content.result, first.report.content.result); assert.equal((await new Client().ok('GET', '/bootstrap')).check.banner3d, banner); assert.equal((await raw(new Client(), '/files/' + shot)).statusCode, 200)
    // 뺀 사진은 지운다
    await adm.ok('PUT', '/admin/check/example', { ...x, photo: null }); assert.equal((await raw(new Client(), '/files/' + photo)).statusCode, 404)
    await adm.del('/admin/check/example'); assert.deepEqual(await pub(), first); assert.equal((await one(`SELECT count(*) n FROM files WHERE kind='check_3d_image' AND id=ANY($1)`, [[banner, shot]]))!.n, 0)
  })
  it('없는 항목, 전기차, 금액이 뒤바뀐 것은 받지 않고 관리자만 바꾼다', async () => {
    const { value } = await get(), put = (over: any, c = adm) => c.call('PUT', '/admin/check/example', { ...value, ...over }), f = value.findings[0]
    err(await put({ findings: [{ ...f, code: 'nope' }] }), 400, 'invalid_input'); err(await put({ findings: [f, f] }), 400, 'invalid_input'); err(await put({ findings: [{ ...f, cost_min: 5, cost_max: 1 }] }), 400, 'invalid_input')
    err(await put({ make: 'VinFast', model: 'VF 8' }), 400, 'example_ev'); err(await put({ photo: randomUUID() }), 400, 'invalid_file'); err(await put({}, await customer()), 403, 'forbidden')
  })
  it('파일 속 이름으로 부위를 짐작한다', () => {
    assert.deepEqual(guessParts(['Door_FL', 'door.rear.right', 'DoorHandle_FL', 'Wheel_LF_01', 'SteeringWheel_FL', 'FrontBumper', 'Bonnet', 'Object_12', 'Rear windscreen', 'Windshield']), { door_fl: 'Door_FL', door_rr: 'door.rear.right', tire_fl: 'Wheel_LF_01', front_bumper: 'FrontBumper', hood: 'Bonnet', windshield: 'Windshield' })
  })
})
