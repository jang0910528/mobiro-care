import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { addShot, admin, app, Client, customer, elevate, expert, one, openCheck, png, pool, publish, published, q, reporting, revise } from './helpers.ts'
const { outline } = await import('../server/check/pdf.ts')
const { reportFor } = await import('../server/check/inspection.ts')
const { wordsFor } = await import('../server/check/pdf.ts')
const { default: sharp } = await import('sharp')

after(async () => { await app.close(); await pool.end() })
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
let adm: Client, e: Awaited<ReturnType<typeof expert>>
before(async () => { adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm) })
const raw = (c: Client, url: string) => app.inject({ method: 'GET', url: '/api' + url, remoteAddress: c.ip, headers: { cookie: c.cookie } })
const NOTE = 'Gọi 0907 654 321, xe 51K-123.45, sửa khoảng 3.500.000 ₫'
const BAD = { engine9: { answer: 'defect', note: NOTE, cost_min: 3_000_000, cost_max: 3_500_000 }, body1: { answer: 'caution', note: 'Trầy nhẹ' }, engine10: { answer: 'unknown', note: 'Máy nguội' } }

describe('PDF', () => {
  it('고객만 자기 리포트를 받는다', async () => {
    const x = await published(adm, e, { answers: BAD }), url = `/check/bookings/${x.id}/report.pdf`
    for (const lang of ['ko', 'vi', 'en']) {
      const r = await raw(x.c, `${url}?lang=${lang}`)
      assert.equal(r.statusCode, 200)
      assert.equal(r.headers['content-type'], 'application/pdf')
      assert.match(r.headers['content-disposition'] as string, new RegExp(`attachment; filename="mobiro-check-${x.code}.pdf"`))
      assert.match(r.headers['cache-control'] as string, /no-store/)
      assert.equal(r.rawPayload.subarray(0, 5).toString(), '%PDF-')
      assert.match(r.rawPayload.subarray(-8).toString(), /%%EOF/)
    }
    err(await (await customer()).get(url), 404, 'not_found')
    err(await new Client().get(url), 401, 'login_required')
    err(await x.c.get(url + '?edition=2'), 404, 'not_found')
    err(await x.c.get(url + '?lang=fr'), 400, 'invalid_input')
  })
  it('심각한 문제부터 적고, 번호판과 책임 범위를 넣고, 정한 언어로 쓴다', async () => {
    const x = await published(adm, e, { answers: BAD })
    const text = async (lang: 'ko' | 'vi' | 'en') => outline(await reportFor(x.id), lang, await wordsFor(lang)).map((b: any) => [b.text, b.side, b.sub, ...(b.rows ?? []).map((r: any) => `${r.name} ${r.side}`)].filter(Boolean).join(' ')).join('\n')
    const ko = await text('ko'), vi = await text('vi'), en = await text('en')
    const order = ['Toyota Vios 2022', '중요 항목 이상으로 B등급 제한', '\n예상 수리비\n', '사고·침수 흔적', '이상 및 주의 항목', '냉각수 누수', '앞 범퍼', '확인 불가 1건', '엔진 온도', '전문가 종합 의견', '구매 전 확인 사항', '정비 필요', '추가 점검', '차량 사진', '전체 검수 항목 120개', '검수 책임 범위', '검수 전문가 확인'].map((s) => ko.indexOf(s))
    assert.ok(order.every((n, i) => n >= 0 && (!i || n > order[i - 1])), order.join())
    for (const s of ['51K-123.45', 'RLA1234567ABCDEFG', '품질 보증이 아닙니다', '3.000.000', '전문가가 베트남어로 작성', 'Lê Minh']) assert.ok(ko.includes(s), s)
    for (const s of ['Rò nước làm mát', 'không phải bảo hành', 'Chuyên gia xác nhận']) assert.ok(vi.includes(s), s)
    assert.ok(!/[가-힣]/.test(vi), vi.match(/.*[가-힣].*/)?.[0])
    for (const s of ['Coolant leak', 'not a guarantee', 'written by the expert in Vietnamese']) assert.ok(en.includes(s), s)
    assert.ok(!/[가-힣]/.test(en) && !/Rò nước|không phải/.test(en))
    for (const t of [ko, vi, en]) assert.ok(!/\bcr\.|undefined|NaN|\{\w+\}/.test(t))
  })
  it('도막 두께를 적었으면 그래프가 들어간다', async () => {
    const x = await published(adm, e, { answers: { ...BAD, body4: { answer: 'caution', phrases: [], note: 'Cửa trước trái dày 230 µm, các tấm khác 110 đến 130 µm.' } } }), d = await reportFor(x.id)
    d.report!.content.sections.flatMap((s: any) => s.items).find((i: any) => i.code === 'body4').spots = ['door_fl']
    const coat = outline(d, 'ko', await wordsFor('ko')).filter((b) => b.kind === 'coat')
    assert.deepEqual(coat, [{ kind: 'coat', text: '도막 두께 비교', rows: [{ name: '왼쪽 앞문', low: 230, high: 230, own: true }, { name: '다른 패널', low: 110, high: 130, own: false }] }])
    const r = await raw(x.c, `/check/bookings/${x.id}/report.pdf?lang=ko`); assert.equal(r.statusCode, 200); if (process.env.PDF_OUT) (await import('node:fs')).writeFileSync(process.env.PDF_OUT, r.rawPayload)
  })
  it('사진이 100장이어도 10MB를 넘지 않고, 지워진 사진과 그림글자가 있어도 만든다', async () => {
    const image = () => sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } as any }).png().toBuffer()
    const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`body${i + 1}`, { answer: 'defect', note: 'Hỏng 🚗 𝒳' }]))
    const x = await published(adm, e, { answers: many, image, shots: Object.fromEntries(Object.keys(many).map((k) => [k, 6])) })
    await q('DELETE FROM files WHERE id=$1', [x.files.body1[0]])
    const r = await raw(x.c, `/check/bookings/${x.id}/report.pdf`)
    assert.equal(r.statusCode, 200)
    assert.ok(r.rawPayload.length > 200_000 && r.rawPayload.length < 10 * 1024 * 1024, String(r.rawPayload.length))
  })
})

describe('공유 링크', () => {
  const make = async (over: any = {}, body: any = {}) => {
    const x = await published(adm, e, { answers: BAD, summary: `Xe tốt. Chủ xe Anh Tuấn, ${NOTE}`, ...over })
    const pre = await x.c.ok('GET', `/check/bookings/${x.id}/share-preview`)
    const photos = pre.photos as string[]
    const s = await x.c.ok('POST', `/check/bookings/${x.id}/shares`, { days: 7, photos, ...body })
    return { ...x, photos, share: s.id as string, token: s.token as string }
  }
  const see = (token: string) => new Client().get(`/check/shared/${token}`)
  const list = async (x: any) => (await x.c.ok('GET', `/check/bookings/${x.id}/shares`)) as any[]
  it('로그인 없이 열리고 개인정보가 응답 어디에도 없다', async () => {
    const x = await make(), r = await see(x.token)
    assert.equal(r.status, 200)
    for (const s of ['51K-123.45', '51K', 'RLA1234567', '0907', 'Tuấn', 'Phạm Hoa', 'Nguyễn Thị Thập', 'chotot', x.code, x.id, 'Lê Minh', 'M1 1L20 20', x.files['base:cover'][0], x.files['base:front'][0], x.files['base:rear'][0], x.files['base:vin'][0]]) assert.ok(!r.text.includes(s), s)
    for (const s of ['3.500.000', 'Trầy nhẹ', x.files['base:left'][0], x.files.engine9[0]]) assert.ok(r.text.includes(s), s)
    assert.ok(r.json.expert.startsWith('Chuyên gia'))
    assert.match(r.headers['x-robots-tag'] as string, /noindex/)
    assert.match(r.headers['cache-control'] as string, /no-store/)
    const page = await app.inject({ method: 'GET', url: `/check/s/${x.token}`, headers: { host: 'check.localhost:4000' } })
    if (page.statusCode === 200) { assert.match(page.headers['x-robots-tag'] as string, /noindex/); assert.equal(page.headers['referrer-policy'], 'no-referrer') }
    // 만들기 전에 보는 모습도 같은 기준으로 가린다
    const pre = await x.c.get(`/check/bookings/${x.id}/share-preview`)
    assert.ok(!pre.text.includes('0907') && !pre.text.includes('RLA1234567') && !x.photos.includes(x.files['base:front'][0]))
  })
  it('고른 사진만 링크로 열리고, 다른 사진과 다른 리포트의 사진은 열리지 않는다', async () => {
    const x = await make(), y = await make()
    const left = x.files['base:left'][0], pic = (t: string, f: string) => raw(new Client(), `/check/shared/${t}/photos/${f}`).then((r) => r.statusCode)
    assert.equal(await pic(x.token, left), 200)
    assert.equal(await pic(x.token, x.files['base:vin'][0]), 404)
    assert.equal(await pic(x.token, y.files['base:left'][0]), 404)
    assert.equal((await raw(new Client(), `/files/${left}`)).statusCode, 404)
    const s = await x.c.ok('POST', `/check/bookings/${x.id}/shares`, { days: 1, photos: [x.files.engine9[0]] })
    assert.equal(await pic(s.token, left), 404)
    assert.ok(!(await see(s.token)).text.includes(left))
    err(await x.c.post(`/check/bookings/${x.id}/shares`, { days: 1, photos: [x.files['base:front'][0]] }), 400, 'invalid_file')
    err(await x.c.post(`/check/bookings/${x.id}/shares`, { days: 1, photos: [y.files['base:left'][0]] }), 400, 'invalid_file')
  })
  it('기간이 끝나거나 취소하면 글과 사진이 함께 닫힌다', async () => {
    const x = await make(), left = x.files['base:left'][0]
    const shut = async () => { err(await see(x.token), 404, 'share_closed'); assert.equal((await raw(new Client(), `/check/shared/${x.token}/photos/${left}`)).statusCode, 404) }
    assert.ok(Math.abs(Date.parse((await list(x))[0].expires_at) - Date.now() - 7 * 864e5) < 60_000)
    await q(`UPDATE check_shares SET expires_at=now()-interval '1 second' WHERE id=$1`, [x.share]); await shut()
    await q(`UPDATE check_shares SET expires_at=now()+interval '1 day' WHERE id=$1`, [x.share]); assert.equal((await see(x.token)).status, 200)
    err(await (await customer()).del(`/check/bookings/${x.id}/shares/${x.share}`), 404, 'not_found')
    await x.c.ok('DELETE', `/check/bookings/${x.id}/shares/${x.share}`); await shut()
    assert.deepEqual(await list(x), [])
    for (const t of ['x', x.token.slice(0, -1) + (x.token.endsWith('0') ? '1' : '0'), x.share]) err(await see(t), 404, 'share_closed')
  })
  it('기간은 1·7·30일, 동시에 5개까지. 같은 때 만들어도 넘지 않는다', async () => {
    const x = await make(), at = `/check/bookings/${x.id}/shares`
    err(await x.c.post(at, { days: 3, photos: [] }), 400, 'invalid_input')
    err(await (await customer()).post(at, { days: 7, photos: [] }), 404, 'not_found')
    const rs = await Promise.all(Array.from({ length: 7 }, () => x.c.post(at, { days: 30, photos: [] })))
    assert.equal(rs.filter((r) => r.status === 200).length, 4)
    err(rs.find((r) => r.status !== 200), 409, 'too_many_shares')
    await x.c.ok('DELETE', `${at}/${x.share}`)
    assert.equal((await x.c.post(at, { days: 1, photos: [] })).status, 200)
    const open = await reporting(adm, e)
    err(await open.c.post(`/check/bookings/${open.id}/shares`, { days: 7, photos: [] }), 404, 'not_found')
  })
  it('새 판이 나오면 글은 새 판을, 사진은 고객이 고른 것만 보여 준다', async () => {
    const x = await make(); await revise(e, x.id)
    const user = (await one('SELECT user_id FROM check_experts WHERE id=$1', [e.expertId]))!.user_id
    const fresh = await addShot(x.id, user, 'engine9', await png())
    await q(`UPDATE check_answers SET note='Đã thay ống mới', rev=2 WHERE booking_id=$1 AND item='engine9'`, [x.id])
    assert.equal((await publish(e, x.id, { reason: 'Sửa số 0907654321' })).status, 200)
    const r = await see(x.token)
    assert.equal(r.json.report.edition, 2)
    assert.ok(r.text.includes('Đã thay ống mới') && !r.text.includes('0907654321') && !r.text.includes(fresh))
    assert.equal((await list(x))[0].stale, true)
  })
  it('쇼룸에 필요한 값이 함께 오고, 차가 있는 지역은 오지 않는다', async () => {
    const x = await make(); await revise(e, x.id); await q(`UPDATE check_inspections SET vehicle=vehicle||'{"color":"red"}' WHERE booking_id=$1`, [x.id]); await publish(e, x.id, { reason: 'Bổ sung màu xe' })
    const r = await see(x.token); assert.deepEqual(r.json.showroom, { spots: {}, price: null, gear: null, color: 'red', model: null }); assert.ok(!/region|51K/.test(r.text)); assert.equal(r.json.booking, undefined)
  })
  it('다시 발급하면 앞의 주소는 바로 닫히고 사진과 기간은 같다', async () => {
    const x = await make({}, { days: 30 }), at = `/check/bookings/${x.id}/shares/${x.share}/renew`
    err(await (await customer()).post(at), 404, 'not_found')
    const both = await Promise.all([x.c.post(at), x.c.post(at)]); assert.deepEqual(both.map((r) => r.status).sort(), [200, 404])
    const n = both.find((r) => r.status === 200)!.json
    err(await see(x.token), 404, 'share_closed'); assert.equal((await see(n.token)).status, 200)
    const l = await list(x); assert.equal(l.length, 1); assert.equal(l[0].photos, x.photos.length); assert.ok(Math.abs(Date.parse(l[0].expires_at) - Date.now() - 30 * 864e5) < 60_000)
  })
  it('관리자는 기간의 기본값을 정하고, 링크를 닫고, 공유를 모두 멈출 수 있다', async () => {
    const x = await make(), at = `/admin/check/bookings/${x.id}`; await see(x.token); await see(x.token)
    const s = (await adm.ok('GET', at)).shares; assert.deepEqual([s.length, s[0].state, s[0].views, s[0].token], [1, 'open', 2, undefined]); assert.equal((await list(x))[0].views, 2)
    err(await adm.put('/admin/settings', { check_share_days: 3 }), 400, 'invalid_input')
    await adm.ok('PUT', '/admin/settings', { check_share_days: 1, check_share_open: false })
    try {
      const pre = await x.c.ok('GET', `/check/bookings/${x.id}/share-preview`); assert.deepEqual([pre.days, pre.open], [1, false])
      err(await see(x.token), 404, 'share_closed'); err(await x.c.post(`/check/bookings/${x.id}/shares`, { days: 7, photos: [] }), 409, 'share_off'); err(await x.c.post(`/check/bookings/${x.id}/shares/${x.share}/renew`), 409, 'share_off')
    } finally { await adm.ok('PUT', '/admin/settings', { check_share_days: 7, check_share_open: true }) }
    assert.equal((await see(x.token)).status, 200)
    err(await x.c.call('DELETE', `${at}/shares/${x.share}`, { reason: '신고' }), 403, 'forbidden'); err(await adm.call('DELETE', `${at}/shares/${x.share}`, { reason: '' }), 400, 'invalid_input')
    await adm.ok('DELETE', `${at}/shares/${x.share}`, { reason: '신고 접수' }); err(await see(x.token), 404, 'share_closed')
    assert.equal((await adm.ok('GET', at)).shares[0].state, 'closed'); assert.equal((await one(`SELECT count(*) n FROM notifications WHERE type='check_share_closed' AND params->>'code'=$1`, [x.code]))!.n, 1)
  })
  it('서버 기록에 링크 주소를 남기지 않는다', async () => {
    const { build } = await import('../server/app.ts'), x = await make(); let log = ''
    const own = await build({ logger: true, stream: { write: (l: string) => { log += l } } })
    for (const url of [`/api/check/shared/${x.token}`, `/api/check/shared/${x.token}/photos/${x.id}`, `/s/${x.token}`]) await own.inject({ method: 'GET', url })
    await own.close()
    assert.ok(log.includes('/api/check/shared/') && !log.includes(x.token), log.slice(0, 400))
  })
  it('탈퇴하면 바로 닫힌다', async () => {
    const x = await make()
    await x.c.ok('DELETE', '/me')
    err(await see(x.token), 404, 'share_closed')
  })
})
