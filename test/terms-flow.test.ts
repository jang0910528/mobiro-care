import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { admin, app, cfg, checkOrder, Client, customer, elevate, expert, openCheck, expertProfile, one, png, pool, q } from './helpers.ts'
import { PRO_DOCS } from '../shared/check.ts'
after(async () => { await app.close(); await pool.end() })
const boss = await admin(), staff = await admin('admin'), L = '/admin/check/terms', host = new URL(cfg.checkOrigin).host
const docs = async (c = boss) => Object.fromEntries((await c.ok('GET', L)).map((d: any) => [d.doc, d]))
const texts = (n: string) => Object.fromEntries(['vi', 'ko', 'en'].map((l) => [l, { agree: `${l} 동의 ${n}`, body: `1. ${l} ${n}\n내용입니다. 스무 글자가 넘는 본문입니다.\n\n2. 둘째\n둘째 내용` }]))
const put = (c: any, doc: string, from: string, over: any = {}) => c.put(`${L}/${doc}`, { from, texts: texts('A'), ...over })
const boot = async (service = 'check') => (await new Client().get('/bootstrap' + (service === 'check' ? '?service=check' : ''))).json
const over = async (key: string, lang: string) => (await boot()).translations.filter((x: any) => x.key === key && x.lang === lang).at(-1)?.value
let n = 0
const join = async (h: string, marketing = true, as?: string, pledge: boolean | undefined = as ? true : undefined) => {
  const c = new Client(), r = await c.call('POST', '/auth/email/signup', { name: 'Lan', lang: 'vi', terms: true, privacy: true, marketing, email: `lan${++n}@that.vn`, password: 'mat-khau-dai-12', phone: '0901234567', as, pledge }, { host: h })
  assert.equal(r.status, 200, r.text); const id = (await one('SELECT id FROM users WHERE email=$1', [`lan${n}@that.vn`]))!.id
  return { c, versions: Object.fromEntries((await q('SELECT type,version FROM consents WHERE user_id=$1', [id])).map((x) => [x.type, x.version])) }
}

describe('약관과 동의 문구 고치기', () => {
  it('처음에는 기본 문구가 세 언어로 나온다. 운영자는 보기만 한다', async () => {
    const d = await docs(staff); assert.deepEqual(Object.keys(d), ['terms', 'privacy', 'booking', 'pro_terms', 'pro_privacy', 'pro_pledge', 'marketing'])
    assert.notEqual(d.terms.texts.ko.body, d.pro_terms.texts.ko.body); assert.notEqual(d.privacy.texts.vi.body, d.pro_privacy.texts.vi.body)
    assert.deepEqual(Object.fromEntries(Object.values(d).map((x: any) => [x.doc, x.version])), { terms: 'check-4', privacy: 'check-4', booking: '2027-01-01', pro_terms: 'check-3', pro_privacy: 'check-4', pro_pledge: 'check-2', marketing: 'check-2' })
    for (const x of Object.values(d) as any[]) { assert.ok(!('draft' in x)); for (const l of ['vi', 'ko', 'en']) assert.ok(x.texts[l].body.length > 80 && x.texts[l].agree) }
    for (const l of ['vi', 'ko', 'en']) for (const k of ['privacy', 'pro_privacy']) assert.ok(d[k].texts[l].body.includes('jhs1982@mobiro.co'), k + l)
    for (const l of ['vi', 'ko', 'en']) for (const k of ['terms', 'privacy', 'pro_terms', 'pro_privacy']) assert.match(d[k].texts[l].body, /^(?=[\s\S]*0318874786)(?=[\s\S]*Phường Tân Thuận)[\s\S]*2027/, k + l)
    // 합쳐서 없앤 글도 그대로 남아, 앞서 동의한 사람이 본 글을 찾을 수 있다
    assert.deepEqual((await q(`SELECT doc FROM check_terms WHERE version='2027-01-01-draft' ORDER BY doc`)).map((x) => x.doc), ['booking_refund', 'booking_scope', 'booking_share', 'booking_travel', 'pro_payout', 'pro_profile', 'pro_share'])
    assert.match(d.booking.texts.ko.body, /취소 수수료를 빼고 환불[\s\S]*현장에서 전문가에게 출장비를 직접 내지 않습니다[\s\S]*보증하는 서비스가 아닙니다[\s\S]*제공받는 자/); assert.match(d.pro_privacy.texts.ko.body, /프로필 공개: [\s\S]*예약 고객에게 제공: [\s\S]*정산: /)
    // 앱에 든 글과 저장된 글이 같아 첫 화면에 겹쳐 보내지 않고, 바꾸기 전 글도 볼 수 있다
    assert.ok(!(await boot()).translations.some((x: any) => /legal_|consent\.s_/.test(x.key))); assert.match((await staff.ok('GET', `${L}/terms/${cfg.termsVersion}`)).ko.body, /^1\. 목적과 서비스/); assert.match(d.terms.texts.ko.body, /^제1조 \(목적\)/)
    // 출장비는 회사 계좌로만 받는다. 앞의 글은 그대로 볼 수 있다
    for (const l of ['ko', 'vi', 'en']) assert.match(d.terms.texts[l].body, { ko: /직접 지급하지 않습니다/, vi: /không trả phí đi lại trực tiếp/, en: /do not pay the travel fee directly/ }[l]!)
    assert.match((await staff.ok('GET', `${L}/terms/check-2`)).ko.body, /전문가에게 직접 지급할 수 있습니다/)
    // 전문가용: 출장비는 회사가 전액 지급하고, 정산은 조건이 충족된 날부터 7일 이내. 빈칸으로 남은 [입력]은 없다
    for (const l of ['ko', 'vi', 'en']) { assert.match(d.pro_terms.texts[l].body, { ko: /모두 충족된 날부터 7일 이내/, vi: /trong vòng 7 ngày kể từ ngày đáp ứng tất cả/, en: /within 7 days of the day all the conditions/ }[l]!); assert.match(d.pro_terms.texts[l].body, { ko: /출장비를 직접 수령하지 않습니다/, vi: /không nhận phí đi lại trực tiếp/, en: /do not receive the travel fee directly/ }[l]!); assert.ok(!/\[입력\]|\[input\]/i.test(JSON.stringify(d.pro_terms.texts[l]) + JSON.stringify(d.pro_privacy.texts[l]))) }
    assert.match((await staff.ok('GET', `${L}/pro_terms/2026-12-31-draft`)).ko.body, /^1\. 목적과 적용/)
    await elevate(staff); assert.equal((await put(staff, 'terms', cfg.termsVersion)).status, 403)
    assert.equal((await new Client().get(L)).status, 401)
    assert.equal((await put(boss, 'terms', cfg.termsVersion)).json.error, 'elevation_required'); await elevate(boss)
  })
  it('저장하면 고객 화면에 바로 나오고, 고치기 전 글도 남는다', async () => {
    const was = (await docs()).terms, r = await put(boss, 'terms', was.version); assert.equal(r.status, 200, r.text)
    const now = (await docs()).terms; assert.notEqual(now.version, was.version); assert.deepEqual(now.texts, texts('A')); assert.ok(!('final' in (await boot()).check))
    assert.equal(await over('ck.legal_terms_body', 'ko'), texts('A').ko.body); assert.equal(await over('consent.s_terms', 'vi'), 'vi 동의 A')
    assert.equal(now.history.length, 5); assert.deepEqual(await boss.ok('GET', `${L}/terms/${was.version}`), was.texts)
    assert.equal((await boss.get(`${L}/terms/check-99`)).status, 404)
    // Care 화면에는 섞이지 않는다
    assert.ok(!(await boot('care')).translations.some((x: any) => x.key === 'ck.legal_terms_body'))
    assert.equal((await one(`SELECT count(*) n FROM audit_logs WHERE action='terms.update'`))!.n, 1)
  })
  it('빈 언어, 너무 짧은 본문은 받지 않고, 바뀐 것이 없으면 새 버전을 만들지 않는다', async () => {
    const v = (await docs()).terms.version, t: any = texts('A')
    assert.equal((await put(boss, 'terms', v, { texts: { vi: t.vi, ko: t.ko } })).status, 400)
    assert.equal((await put(boss, 'terms', v, { texts: { ...t, en: { agree: 'x', body: ' ' } } })).status, 400)
    assert.equal((await put(boss, 'other', v)).status, 400)
    await boss.ok('PUT', `${L}/terms`, { from: v, texts: { ...t, ko: { ...t.ko, body: t.ko.body.replaceAll('\n', '\r\n') + '\n\n\n' } } }); assert.equal((await docs()).terms.version, v)
  })
  it('다른 사람이 먼저 고쳤으면 덮어쓰지 않는다. 동시에 저장해도 하나만 된다', async () => {
    const v = (await docs()).terms.version, r = await Promise.all([put(boss, 'terms', v, { texts: texts('B') }), put(boss, 'terms', v, { texts: texts('C') })])
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]); assert.equal(r.find((x) => x.status === 409)!.json.error, 'terms_changed'); assert.equal((await docs()).terms.history.length, 6)
  })
  it('가입한 사람의 동의에는 그때의 버전이 남고, 버전마다 동의한 사람을 센다', async () => {
    const v = (await docs()).terms.version, a = await join(host); assert.deepEqual(a.versions, { terms: v, privacy: 'check-4', marketing: 'check-2' })
    await customer(); assert.equal((await one(`SELECT version FROM consents WHERE type='terms' ORDER BY id DESC LIMIT 1`))!.version, cfg.termsVersion) // Care 가입
    assert.equal((await docs()).terms.history[0].agreed, 1)
    await put(boss, 'terms', v, { texts: texts('D') }); await put(boss, 'marketing', 'check-2'); const d = await docs(); assert.equal(d.terms.history[0].agreed, 0); assert.equal(d.terms.history[1].agreed, 1)
    await a.c.call('PATCH', '/me', { marketing: false }, { host })
    const last = await one(`SELECT version,granted FROM consents WHERE type='marketing' ORDER BY id DESC LIMIT 1`); assert.deepEqual(last, { version: d.marketing.version, granted: false }); assert.equal((await docs()).marketing.history[0].agreed, 0)
  })
  it('고객용과 전문가용은 따로 고치고, 가입한 앱의 글에 동의한 것으로 남는다', async () => {
    const d = await docs(), t = texts('전문가'), r = await put(boss, 'pro_terms', d.pro_terms.version, { texts: t }); assert.equal(r.status, 200, r.text)
    assert.equal(await over('ck.legal_pro_terms_body', 'ko'), t.ko.body); assert.equal(await over('consent.s_pro_terms', 'vi'), t.vi.agree); assert.equal((await docs()).terms.version, d.terms.version); assert.notEqual(await over('ck.legal_terms_body', 'ko'), t.ko.body)
    const e = await join(host, true, 'expert'); assert.deepEqual(Object.keys(e.versions).sort(), ['marketing', 'pro_pledge', 'pro_privacy', 'pro_terms']); const v = (await docs()).pro_terms; assert.equal(e.versions.pro_terms, v.version); assert.equal(v.history[0].agreed, 1)
    assert.deepEqual(Object.keys((await join(host)).versions).sort(), ['marketing', 'privacy', 'terms'])
    assert.deepEqual(await e.c.ok('GET', '/check/pro/agreed'), { need: [] }) // 신청할 때 다시 묻지 않는다
  })
  it('활동 서약서는 전문가 가입에서 꼭 받고, 회원 ID와 일시와 버전이 명단에 남는다', async () => {
    const send = (pledge?: boolean) => new Client().call('POST', '/auth/email/signup', { name: 'Thợ', lang: 'vi', terms: true, privacy: true, marketing: false, email: 'khong-cam-ket@that.vn', password: 'mat-khau-dai-12', phone: '0901234567', as: 'expert', pledge }, { host })
    const r = await send(); assert.equal(r.status, 400); assert.equal(r.json.error, 'pro_agree_required'); assert.equal((await send(false)).status, 400); assert.equal(await one(`SELECT 1 FROM users WHERE email='khong-cam-ket@that.vn'`), undefined) // 서약하지 않으면 계정도 만들지 않는다
    // 제2조: 출장비도 회사가 받는다. 앞의 글은 기록에 남는다
    const now = (await docs()).pro_pledge.texts; for (const [l, w] of [['ko', /출장비를 포함한 어떤 비용도/], ['vi', /kể cả phí đi lại/], ['en', /including travel fees/]] as const) assert.match(now[l].body, w)
    assert.match((await staff.ok('GET', `${L}/pro_pledge/2027-01-02`)).ko.body, /별도로 허용한 출장비를 제외하고/)
    const list = async (c = staff) => c.ok('GET', '/admin/check/pledges') as Promise<any[]>, e = await join(host, false, 'expert'), id = (await one('SELECT id FROM users WHERE email=$1', [`lan${n}@that.vn`]))!.id, mine = (await list()).find((x) => x.user_id === id)
    assert.deepEqual([mine.version, mine.status, mine.expert_id], ['check-2', 'unfinished', null]); assert.ok(Date.now() - +new Date(mine.at) < 60_000); assert.equal(e.versions.pro_pledge, 'check-2')
    await put(boss, 'pro_pledge', 'check-2'); assert.equal((await join(host, false, 'expert')).versions.pro_pledge, 'check-3'); assert.equal((await list()).find((x) => x.user_id === id).version, 'check-2'); assert.deepEqual(await e.c.ok('GET', '/check/pro/agreed'), { need: [] }) // 글을 고쳐도 한 번만 받고, 그때 본 버전이 남는다
    assert.equal((await e.c.get('/admin/check/pledges')).status, 403)
    // 서약서가 생기기 전에 승인된 전문가는 서약 전으로 맨 위에 나온다
    const old = await expert(boss); await q(`DELETE FROM consents WHERE type='pro_pledge' AND user_id=(SELECT user_id FROM check_experts WHERE id=$1)`, [old.expertId]); const top = (await list())[0]; assert.deepEqual([top.expert_id, top.at, top.status], [old.expertId, null, 'approved'])
    // 그 전문가가 앱을 열어 서약하면 한 번만 남고 서약함으로 바뀐다
    const pledged = async () => (await old.ok('GET', '/me')).expert.pledged, listed = async (v: string) => (await staff.ok('GET', `/admin/check/experts?all=1&pledge=${v}`)).some((x: any) => x.id === old.expertId)
    assert.equal(await pledged(), false); assert.deepEqual([await listed('0'), await listed('1')], [true, false]); assert.equal((await old.post('/check/pro/pledge', { agree: false })).status, 400)
    const d = await staff.ok('GET', `/admin/check/experts/${old.expertId}`); assert.ok(!d.agreed.some((x: any) => x.type === 'pro_pledge'))
    await Promise.all([1, 2].map(() => old.ok('POST', '/check/pro/pledge', { agree: true }))); assert.equal(await pledged(), true); assert.deepEqual([await listed('0'), await listed('1')], [false, true])
    assert.equal(Number((await one(`SELECT count(*) n FROM consents WHERE type='pro_pledge' AND user_id=(SELECT user_id FROM check_experts WHERE id=$1)`, [old.expertId]))!.n), 1); assert.equal((await list()).find((x) => x.expert_id === old.expertId).version, 'check-3')
    assert.notEqual((await (await customer()).post('/check/pro/pledge', { agree: true })).status, 200) // 전문가가 아니면 할 수 없다
  })
  it('고객으로 가입한 사람은 전문가를 신청할 때 전문가용에 동의해야 한다', async () => {
    const c = await customer(), cert = (await c.upload('expert_cert', await png())).json.id, body = { ...expertProfile, certs: [cert], agree: undefined }
    assert.deepEqual(await c.ok('GET', '/check/pro/agreed'), { need: [...PRO_DOCS] })
    for (const agree of [undefined, true, PRO_DOCS.slice(0, 1)]) { const r = await c.post('/check/pro/apply', { ...body, agree }); assert.equal(r.status, 400); assert.equal(r.json.error, 'pro_agree_required') }
    await c.ok('POST', '/check/pro/apply', { ...body, agree: PRO_DOCS }); assert.deepEqual(await c.ok('GET', '/check/pro/agreed'), { need: [] })
    const mine = await q(`SELECT type,version FROM consents WHERE type LIKE 'pro%' AND user_id=(SELECT user_id FROM check_experts ORDER BY created_at DESC LIMIT 1) ORDER BY id`), d = await docs(); assert.deepEqual(mine, PRO_DOCS.map((type) => ({ type, version: d[type].version })))
  })
  it('예약하려면 예약 조건에 동의해야 하고, 예약마다 그때의 글이 남는다', async () => {
    await openCheck(); const e = await expert(boss), c = await customer(), order = await checkOrder(e.expertId), r = await c.post('/check/bookings', { ...order, agree: undefined })
    assert.equal(r.status, 400); assert.equal(r.json.error, 'booking_agree_required'); assert.equal((await c.post('/check/bookings', { ...order, agree: false })).status, 400)
    const { id } = await c.ok('POST', '/check/bookings', order), of = (b: string) => q('SELECT type,version,granted FROM consents WHERE booking_id=$1 ORDER BY id', [b])
    assert.deepEqual(await of(id), [{ type: 'booking', version: '2027-01-01', granted: true }])
    await c.ok('POST', '/check/bookings', order); assert.equal((await of(id)).length, 1) // 같은 신청을 다시 보내도 한 번만 남는다
    await put(boss, 'booking', '2027-01-01'); const next = await c.ok('POST', '/check/bookings', await checkOrder(e.expertId, { time: '14:00' }))
    assert.deepEqual((await of(next.id)).map((x) => x.version), ['check-2']); assert.equal((await of(id))[0].version, '2027-01-01')
    assert.equal((await boss.ok('GET', `/admin/check/bookings/${id}`)).agreed.n, 1)
  })
  it('번역 화면으로는 약관을 고칠 수 없다', async () => {
    assert.equal((await boss.put('/admin/translations', { key: 'ck.legal_terms_body', lang: 'ko', value: '몰래' })).status, 400); assert.equal((await boss.put('/admin/translations', { key: 'consent.s_privacy', lang: 'ko', value: '몰래' })).status, 400)
  })
})
