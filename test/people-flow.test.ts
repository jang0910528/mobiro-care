import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { admin, app, Client, customer, pool, q } from './helpers.ts'

after(async () => { await app.close(); await pool.end() })
const adm = await admin(), get = (s = '') => adm.ok('GET', '/admin/check/people' + s), today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }), idOf = async (c: Client) => (await c.ok('GET', '/me')).user.id as string
const expert = (id: string, status: string, at: string) => q(`INSERT INTO check_experts (user_id,status,intro,career_years,career,created_at) VALUES ($1,$2,'x',5,'x',$3)`, [id, status, at])
const row = (d: any, at: string) => d.rows.find((r: any) => r.at === at)

it('지금 회원과 활동 중인 전문가만 세고, 가입한 날·달·해로 나눈다', async () => {
  const a = await customer('Khách A'), ids = await Promise.all([a, await customer('Khách B'), await customer('Khách C'), await customer('Khách D')].map(idOf))
  // 베트남 시각으로는 2025년 1월 1일이다
  await q(`UPDATE users SET created_at='2024-12-31T17:30:00Z' WHERE id=$1`, [ids[1]]); await q(`UPDATE users SET created_at='2025-02-10T05:00:00Z' WHERE id=$1`, [ids[2]])
  await expert(ids[1]!, 'approved', '2025-02-11T05:00:00Z'); await expert(ids[2]!, 'reviewing', '2025-02-11T05:00:00Z'); await expert(ids[3]!, 'suspended', '2025-02-11T05:00:00Z')
  const m = await get(); assert.deepEqual([m.now.customers, m.now.experts, m.now.both, m.now.waiting, m.now.today], [4, 1, 1, 1, { customers: 2, experts: 0 }]); assert.equal(m.rows.length, 12); assert.equal(m.rows.at(-1).at, today.slice(0, 7)); assert.equal(m.rows.at(-1).customers_all, 4)
  assert.equal(m.now.customers, (await adm.ok('GET', '/admin/check/members')).counts.customer, '회원 목록의 수와 같다')
  const y = await get('?unit=year'); assert.deepEqual(y.rows[0], { at: '2025', customers: 2, experts: 1, customers_all: 2, experts_all: 1 }); assert.deepEqual(y.total, { customers: 4, experts: 1 })
  const y25 = await get('?unit=month&at=2025'); assert.equal(y25.rows.length, 12); assert.deepEqual(row(y25, '2025-02'), { at: '2025-02', customers: 1, experts: 1, customers_all: 2, experts_all: 1 }); assert.deepEqual(y25.total, { customers: 2, experts: 1 }); assert.equal(y25.choices.at(-1), '2025')
  const f = await get('?unit=day&at=2025-02'); assert.equal(f.rows.length, 28); assert.equal(row(f, '2025-02-10').customers, 1); assert.equal(f.choices.at(-1), '2025-01')
  const days = await get('?unit=day'); assert.equal(days.rows.length, 30); assert.equal(row(days, today).customers, 2); assert.equal((await get('?unit=day&at=' + today.slice(0, 7))).rows.at(-1).at, today, '앞으로 올 날은 나오지 않는다')
  // 탈퇴하면 지금 수와 가입한 날의 수에서 모두 빠진다
  await a.ok('DELETE', '/me'); const left = await get('?unit=day'); assert.deepEqual([left.now.customers, row(left, today).customers, row(left, today).customers_all], [3, 1, 3])
})
it('테스트 회원은 수와 목록에서 빠지고, 되돌리면 다시 센다', async () => {
  const c = await customer('Khách T'), id = await idOf(c); await expert(id, 'approved', '2026-01-05T05:00:00Z')
  const a = await get('?unit=year'), list = (s = '') => adm.ok('GET', '/admin/check/members' + s), was = await list(), put = (test: boolean) => adm.ok('PUT', `/admin/check/members/${id}/test`, { test })
  await put(true); await put(true); const b = await get('?unit=year'), now = await list(), only = await list('?test=1')
  assert.deepEqual([a.now.customers - b.now.customers, a.now.experts - b.now.experts, a.now.both - b.now.both, b.now.tests - a.now.tests], [1, 1, 1, 1]); assert.equal(row(a, '2026').experts - row(b, '2026').experts, 1)
  assert.equal(was.counts.customer - now.counts.customer, 1); assert.ok(!now.rows.some((r: any) => r.id === id)); assert.deepEqual([now.counts.tests, only.rows.map((r: any) => [r.id, r.is_test, r.marked])], [1, [[id, true, true]]])
  // 앱은 그대로 쓰고, 데모 정리 때 지워지는 표시는 붙지 않는다
  assert.equal((await c.get('/me')).status, 200); assert.equal((await q('SELECT is_test FROM users WHERE id=$1', [id]))[0].is_test, false)
  await put(false); assert.deepEqual((await get('?unit=year')).now, a.now)
  assert.equal((await c.call('PUT', `/admin/check/members/${id}/test`, { test: true })).status, 403); assert.equal((await adm.call('PUT', `/admin/check/members/${crypto.randomUUID()}/test`, { test: true })).status, 404)
})
it('관리자만 보고, 맞지 않는 조건은 받지 않는다', async () => {
  assert.equal((await new Client().get('/admin/check/people')).status, 401); assert.equal((await (await customer()).get('/admin/check/people')).status, 403)
  for (const s of ['unit=week', 'unit=day&at=2025', 'unit=month&at=2025-02', 'unit=day&at=2025-13', 'unit=year&at=2025']) assert.equal((await adm.get('/admin/check/people?' + s)).status, 400, s)
})
