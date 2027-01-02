// 전문가 실적: 기간을 골라 전문가마다 건수와 매출, 지급, 평점을 본다
import assert from 'node:assert/strict'
import { after, before, it } from 'node:test'
import { admin, app, checkBooking, Client, elevate, expert, key, one, openCheck, pool, published, q } from './helpers.ts'
after(async () => { await app.close(); await pool.end() })
const T = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
let adm: Client, a: Awaited<ReturnType<typeof expert>>, b: Awaited<ReturnType<typeof expert>>
const list = (more = '', from = T, to = T) => adm.ok('GET', `/admin/check/summary/experts?from=${from}&to=${to}${more}`), of = async (e: { expertId: string }) => (await list()).rows.find((r: any) => r.id === e.expertId)
before(async () => { adm = await admin(); await elevate(adm); await openCheck(); a = await expert(adm); b = await expert(adm) })

it('전문가마다 신청, 완료, 취소와 매출을 세고, 실적이 없는 전문가도 0으로 나온다', async () => {
  const { id } = await published(adm, a); await q(`INSERT INTO check_reviews (booking_id,expert_id,user_id,rating,body) SELECT id,expert_id,user_id,4,'Tốt' FROM check_bookings WHERE id=$1`, [id])
  const no = await checkBooking(a, 'requested', { date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10) }); await a.ok('POST', `/check/pro/bookings/${no.id}/decline`, { reason: 'Bận' })
  const x = await of(a), y = await of(b), t = (await list()).total
  assert.deepEqual([x.requested, x.completed, x.cancelled, x.cancelled_expert, x.jobs, x.cost, x.reviews, x.rating], [2, 1, 1, 1, 1, 1_200_000, 1, 4]); assert.equal(x.cost - x.pay, x.sales); assert.equal(x.unpaid, x.pay)
  assert.deepEqual([y.requested, y.completed, y.cost, y.rating], [0, 0, 0, null])
  for (const k of ['requested', 'completed', 'jobs', 'cost', 'pay', 'sales', 'unpaid']) assert.equal((await list()).rows.reduce((n: number, r: any) => n + r[k], 0), t[k], k)
})
it('기간 밖의 일은 세지 않고, 한 전문가의 날짜별 현황은 그 사람 것만 센다', async () => {
  const x = (await list('', '2020-01-01', '2020-01-31')).rows.find((r: any) => r.id === a.expertId); assert.deepEqual([x.requested, x.cost, x.reviews], [0, 0, 0])
  const c = await checkBooking(b, 'accepted'); await adm.ok('POST', `/admin/check/bookings/${c.id}/payment`, { amount: 1_200_000, bank_ref: key() })
  const one_ = async (e: any) => (await adm.ok('GET', `/admin/check/summary?from=${T}&to=${T}&expert=${e.expertId}`)).total; assert.deepEqual([(await one_(a)).requested, (await one_(b)).requested, (await one_(b)).paid, (await one_(b)).cost], [2, 1, 1_200_000, 0])
})
it('숨긴 후기는 평점에 넣지 않고, 관리자만 보고 내려받는다', async () => {
  await q(`UPDATE check_reviews SET status='hidden' WHERE booking_id IN (SELECT id FROM check_bookings WHERE expert_id=$1)`, [a.expertId]); assert.equal((await of(a)).rating, null)
  const u = `/admin/check/summary/experts`, s = `?from=${T}&to=${T}`; for (const p of [u, u + '.csv']) assert.equal((await a.get(p + s)).status, 403)
  const r = await app.inject({ url: `/api${u}.csv${s}`, headers: { cookie: adm.cookie } }); assert.equal(r.statusCode, 200); assert.match(r.body, /mobiro_sales/)
})
