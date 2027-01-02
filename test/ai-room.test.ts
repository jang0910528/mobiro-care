import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { fakeAi } from './fake-ai.ts'
import { admin, app, Client, customer, elevate, expert, one, openCheck, pool, publish, published, q, revise } from './helpers.ts'
const { cfg } = await import('../server/core.ts')
const { runAnalyses } = await import('../server/check/analysis.ts')

const ai = await fakeAi(), plain = ai.answer
after(async () => { await ai.close(); await app.close(); await pool.end() })
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
const set = (k: string, v: unknown) => q('UPDATE settings SET value=$2 WHERE key=$1', [k, JSON.stringify(v)])
const SECRET = ['0907', 'Tuấn', '51K', 'RLA1234567', 'Phạm Hoa', 'Lê Minh', 'Nguyễn Thị Thập', 'chotot']
const BAD = { engine9: { answer: 'defect', note: 'Anh Tuấn 0907 654 321, xe 51K-123.45, sửa khoảng 3.500.000 ₫', cost_min: 3_000_000, cost_max: 3_500_000 }, body4: { answer: 'caution', note: 'Trầy nhẹ' }, under1: { answer: 'unknown', note: 'Không có cầu nâng' } }
let adm: Client, e: Awaited<ReturnType<typeof expert>>
const make = (x: any, lang = 'ko') => x.c.post(`/check/bookings/${x.id}/analysis`, { lang })
const say = (x: any, text: string, lang = 'ko') => x.c.post(`/check/bookings/${x.id}/chat`, { q: text, lang })
const room = (x: any, lang = 'ko') => x.c.ok('GET', `/check/bookings/${x.id}/showroom?lang=${lang}`)
const row = (x: any, lang = 'ko', n = 1) => one('SELECT * FROM check_analyses WHERE booking_id=$1 AND edition=$2 AND lang=$3', [x.id, n, lang])
const now = (x: any) => q('UPDATE check_analyses SET next_at=now() WHERE booking_id=$1', [x.id])
before(async () => { adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm) })
beforeEach(async () => {
  Object.assign(cfg.ai, { key: 'test-key', model: 'test-model', url: ai.url, timeout: 2000 }); Object.assign(ai, { seen: [], delay: 0, status: 200, answer: plain })
  await set('check_ai_open', true); await set('check_ai_monthly', 100_000); await set('check_ai_questions', 20)
  await q(`UPDATE check_analyses SET status='failed' WHERE status='waiting'`)
})

describe('쇼룸의 AI 분석', () => {
  it('발행하면 고객의 언어로 만들고, 개인정보는 보내지 않는다', async () => {
    const x = await published(adm, e, { answers: BAD }), { lang } = (await one('SELECT u.lang FROM users u JOIN check_bookings b ON b.user_id=u.id WHERE b.id=$1', [x.id]))!
    assert.equal((await room(x, lang)).ai.status, 'waiting')
    await runAnalyses()
    const { ai: a } = await room(x, lang), sent = JSON.stringify(ai.seen.map((s) => s.body))
    assert.equal(a.status, 'done'); assert.ok(a.analysis.lead.length > 10)
    for (const s of [...SECRET, x.code, x.id]) assert.ok(!sent.includes(s), s)
    assert.ok(ai.seen.every((s) => s.body.store === false && s.body.text.format.strict && !('reasoning' in s.body)))
    const n = ai.seen.length; await runAnalyses(); await make(x, lang); assert.equal(ai.seen.length, n) // 한 번만 부른다
    assert.equal((await one('SELECT count(*) n FROM check_ai_uses WHERE booking_id=$1 AND kind=$2', [x.id, 'analysis']))!.n, 1)
  })
  it('다른 언어로 보면 그 언어로 바로 만든다. 부위는 기록에서 찾는다', async () => {
    const x = await published(adm, e, { answers: BAD }), r = await make(x, 'en')
    assert.deepEqual([r.status, r.json.status], [200, 'done'])
    const { bad, miss, good } = r.json.body
    assert.deepEqual(bad.map((p: any) => p.items[0]).sort(), ['body4', 'engine9'])
    assert.ok(bad.find((p: any) => p.items[0] === 'engine9').parts.includes('engine'))
    assert.ok(miss.some((p: any) => p.items[0] === 'under1' && p.parts.includes('underbody'))); assert.ok(good.length)
    assert.deepEqual((await room(x, 'en')).ai.analysis, r.json.body)
  })
  it('기록과 맞지 않는 줄은 버린다', async () => {
    const x = await published(adm, e, { answers: BAD }), ok = { text: '엔진 쪽 결함을 먼저 확인하세요', codes: ['engine9'] }
    ai.answer = () => ({ lead: '전체로 정상이지만 결함이 한 곳 있습니다.', bad: [ok, ok, { text: '수리비가 9.900.000 ₫ 듭니다', codes: ['engine9'] }, { text: '정상 항목을 결함이라고 함', codes: ['engine1'] }, { text: '없는 항목', codes: ['engine99'] }, { text: '근거 없음', codes: [] }, { text: '이 차는 A등급입니다', codes: ['engine9'] }],
      good: [{ text: '결함을 장점이라고 함', codes: ['engine9'] }, { text: '확인하지 못한 곳을 좋다고 함', codes: ['under1'] }, { text: '엔진은 정상입니다', codes: ['engine1'] }], safe: [], before: [{ text: 'Hỏi người bán', codes: ['engine9'] }, { text: 'engine9 확인', codes: ['engine9'] }], after: [{ text: '수리비는 3.000.000 ~ 3.500.000 ₫입니다', codes: ['engine9'] }], deal: [], miss: [] })
    const { body } = (await make(x)).json
    assert.deepEqual([body.bad.map((p: any) => p.text), body.good.map((p: any) => p.text), body.before, body.after.length], [[ok.text], ['엔진은 정상입니다'], [], 1])
  })
  it('쓸 수 없는 분석은 보이지 않고, 세 번 뒤 관리자가 다시 만든다', async () => {
    const x = await published(adm, e, { answers: BAD }), none = { good: [], bad: [], safe: [], before: [], after: [], deal: [], miss: [] }
    ai.answer = () => ({ lead: '모두 정상이니 안심하고 사셔도 됩니다.', ...none }) // 결함을 말하지 않음
    for (let n = 1; n <= 3; n++) { assert.equal((await make(x)).json.body, null); await now(x) }
    assert.deepEqual([(await row(x))!.status, (await row(x))!.tries], ['failed', 3])
    assert.equal((await make(x)).json.status, 'failed')
    const s = await adm.ok('GET', '/admin/check/ai'); assert.ok(s.unmade.some((f: any) => f.booking_id === x.id)); assert.ok((await adm.ok('GET', '/admin/check/todo')).analyses >= 1)
    ai.answer = plain; const at = `/admin/check/bookings/${x.id}/analysis`
    err(await e.post(at, { edition: 1, lang: 'ko', action: 'retry' }), 403, 'forbidden')
    await adm.ok('POST', at, { edition: 1, lang: 'ko', action: 'retry' }); assert.ok((await room(x)).ai.analysis)
    await adm.ok('POST', at, { edition: 1, lang: 'ko', action: 'hide' }); assert.equal((await room(x)).ai.analysis, null)
    await adm.ok('POST', at, { edition: 1, lang: 'ko', action: 'show' }); assert.ok((await room(x)).ai.analysis)
    assert.ok((await adm.ok('GET', `/admin/check/bookings/${x.id}/report`)).analyses.some((a: any) => a.lang === 'ko' && a.status === 'done'))
    assert.ok((await adm.ok('GET', `/admin/check/showrooms/${x.id}?lang=ko`)).ai.analysis)
  })
  it('새 판이 나오면 그 판으로 다시 분석한다', async () => {
    const x = await published(adm, e, { answers: BAD }); await make(x); await revise(e, x.id)
    assert.equal((await publish(e, x.id, { reason: 'Bổ sung' })).status, 200)
    assert.equal((await room(x)).ai.analysis, null); await make(x); assert.equal((await row(x, 'ko', 2))!.status, 'done')
  })
  it('꺼져 있거나 한도에 닿거나 남의 예약이면 만들지 않는다', async () => {
    await set('check_ai_open', false); const x = await published(adm, e)
    assert.equal(await row(x, 'vi'), undefined); assert.deepEqual((await make(x)).json, { status: 'none', body: null }); assert.equal((await room(x)).ai.open, false); err(await say(x, '괜찮은 차인가요?'), 409, 'chat_off')
    await set('check_ai_open', true); await set('check_ai_monthly', 0)
    assert.equal((await make(x)).json.status, 'waiting'); assert.equal((await row(x))!.tries, 0); err(await say(x, '괜찮은 차인가요?'), 409, 'chat_limit')
    const other = { ...x, c: await customer() }; assert.equal((await make(other)).status, 404); assert.equal((await say(other, '괜찮은 차인가요?')).status, 404)
    assert.equal(ai.seen.length, 0)
  })
})

describe('AI 차량 상담', () => {
  it('그 차의 기록으로 답하고, 남은 횟수와 대화를 남긴다', async () => {
    const x = await published(adm, e, { answers: BAD }), r = await say(x, '가장 문제가 되는 부분은? 제 번호는 0987 654 321입니다')
    assert.equal(r.status, 200); assert.equal(r.json.left, 19); assert.ok(r.json.parts.includes('engine')); assert.ok(r.json.q.includes('[***]'))
    const sent = JSON.stringify(ai.seen.map((s) => s.body)); for (const s of [...SECRET, '0987']) assert.ok(!sent.includes(s), s)
    await say(x, '그럼 먼저 고칠 곳은?'); assert.equal(ai.seen.at(-1)!.input.earlier.length, 1)
    const { chat } = (await room(x)).ai; assert.deepEqual([chat.left, chat.talk.length, chat.talk[0].a], [18, 2, r.json.a])
    assert.deepEqual((await say(x, '내일 날씨는?')).json.parts, [])
    assert.ok(!JSON.stringify(await adm.ok('GET', `/admin/check/bookings/${x.id}/report`)).includes(r.json.a)) // 관리자에게 대화를 보이지 않는다
  })
  it('공유 링크에는 상담도 대화도 없다', async () => {
    const x = await published(adm, e, { answers: BAD }), r = await say(x, '가장 문제가 되는 부분은?')
    const s = await x.c.ok('POST', `/check/bookings/${x.id}/shares`, { days: 7, photos: [] }), seen = await new Client().get(`/check/shared/${s.token}`)
    assert.equal(seen.status, 200); assert.ok(!JSON.stringify(seen.json).includes(r.json.a)); assert.equal(seen.json.ai, undefined)
    assert.equal((await new Client().post(`/check/bookings/${x.id}/chat`, { q: '질문입니다', lang: 'ko' })).status, 401)
  })
  it('기록에 없는 값이나 다른 등급을 말하면 보이지 않고, 횟수도 줄지 않는다', async () => {
    const x = await published(adm, e, { answers: BAD })
    for (const answer of ['수리비는 9.900.000 ₫ 정도입니다.', '이 차는 A등급이라 좋습니다.', 'Xe này rất tốt.', '']) { ai.seen.length = 0; ai.answer = () => ({ answer, codes: ['engine9'], not_about_car: false }); err(await say(x, '얼마나 드나요?'), 502, 'chat_failed'); assert.equal(ai.seen.length, 2) }
    ai.status = 500; err(await say(x, '얼마나 드나요?'), 502, 'chat_failed'); ai.status = 200
    assert.equal((await room(x)).ai.chat.left, 20)
    ai.answer = () => ({ answer: '기록에는 200만 동 이야기가 없습니다. 적힌 수리비는 3.000.000 ~ 3.500.000 ₫입니다.', codes: ['engine9', 'nothing'], not_about_car: false })
    assert.equal((await say(x, '200만 동 깎을 수 있나요?')).status, 200) // 고객이 말한 숫자는 되풀이할 수 있다
  })
  it('횟수를 넘거나 답을 기다리는 동안에는 더 묻지 못한다', async () => {
    await set('check_ai_questions', 2); const x = await published(adm, e); ai.delay = 200
    const rs = await Promise.all([say(x, '첫 질문입니다'), say(x, '같은 때 온 질문')]); assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]); ai.delay = 0
    assert.equal((await say(x, '두 번째 질문')).json.left, 0); err(await say(x, '세 번째 질문'), 409, 'chat_full')
    await set('check_ai_questions', 20); ai.answer = () => ({ answer: '', codes: [], not_about_car: false })
    await q(`INSERT INTO check_ai_uses (booking_id,edition,kind,result) SELECT $1,1,'chat','bad' FROM generate_series(1,60)`, [x.id]); err(await say(x, '끝없이 묻기'), 409, 'chat_full')
  })
  it('탈퇴하면 대화를 지우고 더 보내지 않는다', async () => {
    const x = await published(adm, e); await say(x, '괜찮은 차인가요?'); await x.c.ok('DELETE', '/me'); ai.seen.length = 0
    await runAnalyses(); assert.equal(ai.seen.length, 0); assert.equal((await one('SELECT count(*) n FROM check_ai_chats WHERE booking_id=$1', [x.id]))!.n, 0)
    err(await adm.post(`/admin/check/bookings/${x.id}/analysis`, { edition: 1, lang: 'ko', action: 'retry' }), 409, 'customer_left')
  })
})

describe('사용량과 안내', () => {
  it('종류별 횟수와 예상 비용을 보인다. 값을 모르는 모델은 비용을 적지 않는다', async () => {
    const x = await published(adm, e); await make(x); await say(x, '괜찮은 차인가요?')
    const a = await adm.ok('GET', '/admin/check/ai'); assert.equal(a.cost, null); assert.ok(a.kinds.find((k: any) => k.kind === 'chat').today >= 1); assert.ok(a.chat.cars >= 1)
    cfg.ai.model = 'gpt-6-luna'; const b = await adm.ok('GET', '/admin/check/ai'); assert.ok(b.cost > 0 && b.cost < 1)
    await say(x, '하나 더 물을게요'); assert.deepEqual(ai.seen.at(-1)!.body.reasoning, { effort: 'low' })
  })
  it('개인정보 처리방침에 보내는 곳과 내용을 적는다', async () => {
    for (const doc of ['privacy', 'pro_privacy']) { const r = (await one('SELECT version,texts FROM check_terms WHERE doc=$1 ORDER BY id DESC LIMIT 1', [doc]))!; for (const l of ['ko', 'vi', 'en']) assert.ok(r.texts[l].body.includes('OpenAI'), doc + l) }
  })
})
