import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { app, one, pool, q } from './helpers.ts'
import { ALL_PHOTOS, shotsFor, BASE_PHOTOS, checklist, grade, itemsFor, problems, type Answer, type Weight } from '../shared/inspection.ts'

after(async () => { await app.close(); await pool.end() })
const active = async () => checklist.parse((await one(`SELECT content FROM check_checklists WHERE status='active'`))!.content)
/** 정상 n개에 지정한 답을 더한다. 예: mix(100, 'major:defect', 3) */
const mix = (ok: number, ...xs: (string | number)[]) => {
  const out: { weight: Weight; answer: Answer }[] = Array.from({ length: ok }, () => ({ weight: 'normal', answer: 'ok' }))
  for (let i = 0; i < xs.length; i += 2) { const [weight, answer] = String(xs[i]).split(':') as [Weight, Answer]; for (let j = 0; j < Number(xs[i + 1]); j++) out.push({ weight, answer }) }
  return out
}
const g = (...a: Parameters<typeof mix>) => grade(mix(...a))

describe('체크리스트', () => {
  it('차종마다 정해진 수의 항목을 쓴다', async () => {
    const c = await active()
    assert.deepEqual(['gasoline', 'diesel', 'lpg', 'ev', 'hybrid'].map((f) => itemsFor(c, f).length), [120, 120, 120, 120, 125])
    const codes = c.sections.flatMap((s) => s.items.map((i) => i.code))
    assert.equal(new Set(codes).size, codes.length)
    assert.ok(!itemsFor(c, 'ev').some((i) => i.section === 'engine' || i.section === 'drive'))
    assert.ok(c.sections.every((s) => s.items.every((i) => !(i.na && i.weight === 'safety'))))
  })
  it('부품을 바꿀 수 있는 묶음에는 교체 필요가 하나씩 있다', async () => {
    const c = await active(), n = (s: string) => c.sections.find((x) => x.code === s)!.phrases.filter((p) => p.ko === '교체 필요' && p.vi === 'Cần thay').length
    assert.deepEqual(['body', 'engine', 'drive', 'ev', 'hybrid', 'under', 'brake', 'elec', 'cabin'].map(n), Array(9).fill(1)); assert.deepEqual(['doc', 'frame', 'flood', 'road'].map(n), [0, 0, 0, 0])
  })
  it('첫 판은 정비사 검토 전으로 표시된다', async () => assert.equal((await one(`SELECT reviewed_by FROM check_checklists WHERE version=1`))!.reviewed_by, ''))
})
describe('등급', () => {
  it('점수 경계', () => {
    assert.deepEqual([g(100, 'normal:defect', 10).grade, g(100, 'normal:defect', 10, 'normal:caution', 1).grade], ['A', 'B'])
    assert.deepEqual([g(100, 'normal:defect', 10, 'normal:caution', 1).score, g(100, 'normal:defect', 25).grade, g(100, 'normal:defect', 26).grade], [89.6, 'B', 'C'])
    assert.deepEqual([g(100, 'normal:defect', 45).grade, g(100, 'normal:defect', 46).grade, g(10, 'safety:defect', 20).score], ['C', 'D', 0])
  })
  it('중요·안전 항목은 등급의 상한을 정하고 이유를 남긴다', () => {
    const c = (r: ReturnType<typeof grade>) => [r.grade, r.caps]
    assert.deepEqual(c(g(119, 'major:defect', 1)), ['B', ['major_defect']])
    assert.deepEqual(c(g(116, 'major:defect', 4)), ['B', []]) // 88점이라 상한과 무관하게 B
    assert.deepEqual(c(g(115, 'major:defect', 5)), ['C', ['major_defects']])
    assert.deepEqual(c(g(119, 'safety:unknown', 1)), ['B', ['safety_unknown']])
    assert.deepEqual(c(g(119, 'safety:defect', 1)), ['C', ['safety_defect']])
    assert.deepEqual(c(g(118, 'safety:defect', 2)), ['D', ['safety_defects']])
    assert.deepEqual(c(g(119, 'safety:caution', 1)), ['A', []])
    // 점수가 이미 상한보다 낮으면 상한을 이유로 들지 않는다
    assert.deepEqual(c(g(80, 'normal:defect', 40, 'major:defect', 1)), ['C', []])
  })
  it('미확인이 20%를 넘으면 판정하지 않는다', () => {
    assert.equal(g(96, 'normal:unknown', 24).grade, 'A')
    assert.equal(g(95, 'normal:unknown', 25).grade, null)
    assert.equal(g(96, 'normal:unknown', 24, 'normal:na', 5).grade, 'A')
    assert.equal(g(90, 'normal:unknown', 24, 'normal:na', 6).grade, null)
  })
  it('기획서의 예시는 B다', () => {
    const r = g(105, 'major:caution', 8, 'major:defect', 3, 'normal:unknown', 4)
    assert.deepEqual([r.grade, r.score, r.counts], ['B', 81.4, { ok: 105, caution: 8, defect: 3, unknown: 4, na: 0 }])
  })
})
it('답마다 필요한 근거를 확인한다', async () => {
  const c = await active(), i = itemsFor(c, 'gasoline').find((x) => x.code === 'frame1')!, roof = itemsFor(c, 'gasoline').find((x) => x.code === 'cabin8')!
  const a = (answer: Answer | null, over = {}) => ({ answer, phrases: [], note: '', cost_min: null, cost_max: null, ...over })
  assert.deepEqual(problems(i, undefined, 0), ['unanswered'])
  assert.deepEqual(problems(i, a('ok'), 0), [])
  assert.deepEqual(problems(i, a('caution'), 0), ['note'])
  assert.deepEqual(problems(i, a('caution', { phrases: ['p1'] }), 0), [])
  assert.deepEqual(problems(i, a('defect', { note: 'x' }), 0), ['photo'])
  assert.deepEqual(problems(i, a('unknown', { phrases: ['p1'] }), 0), ['reason'])
  assert.deepEqual(problems(i, a('na'), 0), ['unanswered'])
  assert.deepEqual(problems(roof, a('na'), 0), [])
  assert.deepEqual(problems(i, a('caution', { note: 'x', cost_min: 5, cost_max: 3 }), 0), ['cost'])
  assert.equal(BASE_PHOTOS.length, 19); assert.equal(shotsFor(1).length, 10); assert.equal(shotsFor(undefined).length, 10); assert.ok(BASE_PHOTOS.every((p) => ALL_PHOTOS.includes(p)))
})
it('발행한 판은 고칠 수 없고 개인정보만 비울 수 있다', async () => {
  const u = (await one(`INSERT INTO users (name,phone) VALUES ('R','+84900000009') RETURNING id`))!.id
  const e = (await one(`INSERT INTO check_experts (user_id,intro,career_years,career,not_dealer) VALUES ($1,'x',5,'x',true) RETURNING id`, [u]))!.id
  const b = (await one(`INSERT INTO check_bookings (code,user_id,expert_id,vehicle,region_id,address,lat,lng,mode,contract,slot_start,slot_end,status,price_inspection,price_contract,travel_fee,total,commission_rate,accept_by,idempotency_key)
    VALUES ('K-REPORT',$1,$2,'{}',5,'x',10,106,'proxy',false,now(),now()+interval '2 hours','completed',1,0,0,1,25,now(),'k') RETURNING id`, [u, e]))!.id
  await q(`INSERT INTO check_reports (booking_id,edition,content,private,signed_name,signature) VALUES ($1,1,'{"a":1}','{"plate":"51K"}','X','M0 0')`, [b])
  await assert.rejects(q(`UPDATE check_reports SET content='{}'`), /immutable/)
  await assert.rejects(q(`UPDATE check_reports SET private='{"plate":"52A"}'`), /immutable/)
  await assert.rejects(q(`UPDATE check_reports SET private='{}', signed_name='Y'`), /immutable/)
  await assert.rejects(q('DELETE FROM check_reports'), /immutable/)
  await q(`UPDATE check_reports SET private='{}'`)
})
