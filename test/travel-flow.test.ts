// 취소된 예약의 출장비: 자동으로 넣지 않고 담당자가 직접 적는다
import assert from 'node:assert/strict'
import { after, before, it } from 'node:test'
import { admin, app, checkBooking, Client, elevate, expert, key, one, openCheck, pool, q } from './helpers.ts'
after(async () => { await app.close(); await pool.end() })
let adm: Client, e: Awaited<ReturnType<typeof expert>>, day = 0
before(async () => { adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm) })
/** 확정한 뒤 관리자가 취소하면서 refund만큼 돌려주기로 한 예약 */
const off = async (refund: number) => {
  const x = await checkBooking(e, 'accepted', { date: new Date(Date.now() + (3 + day++) * 864e5).toISOString().slice(0, 10) })
  await adm.ok('POST', `/admin/check/bookings/${x.id}/payment`, { amount: 1_200_000, bank_ref: key() }); await adm.ok('POST', `/admin/check/bookings/${x.id}/cancel`, { reason: 'Khách bận', refund }); return x
}
const at = async (id: string) => (await adm.ok('GET', `/admin/check/bookings/${id}`)).pay
const set = (id: string, amount: number) => adm.post(`/admin/check/bookings/${id}/travel-pay`, { amount, reason: 'Đã đến nơi' })
const base = async (id: string, kept: number) => { const b = (await one('SELECT * FROM check_bookings WHERE id=$1', [id]))!; return Math.round(((b.price_inspection + b.price_contract) * (1 - b.commission_rate / 100) * kept) / b.total) }

it('자동 금액에는 출장비가 없고, 적은 출장비는 그대로 더해진다', async () => {
  const x = await off(900_000), fee = (await one('SELECT travel_fee n FROM check_bookings WHERE id=$1', [x.id]))!.n, b = await base(x.id, 300_000); assert.ok(fee > 0)
  let p = await at(x.id); assert.deepEqual([p.amount, p.travel, p.travel_fee], [b, null, fee])
  assert.equal((await set(x.id, fee + 1)).json.error, 'travel_exceeds'); assert.equal((await set(x.id, fee)).status, 200)
  p = await at(x.id); assert.deepEqual([p.amount, p.travel, p.reason], [b + fee, fee, 'Đã đến nơi'])
  const mine = await e.ok('GET', '/check/pro/bookings/' + x.id); assert.equal(mine.pay.amount, b + fee)
  const theirs = await x.c.get('/check/bookings/' + x.id); assert.ok(!theirs.text.includes('travel_pay') && !theirs.text.includes('Đã đến nơi'))
  assert.equal((await set(x.id, 0)).status, 200); assert.equal((await at(x.id)).amount, b)
})
it('전액 환불한 예약에도 줄 수 있고, 지급하고 나면 모비로 매출에서 빠진다', async () => {
  const x = await off(1_200_000); assert.equal((await at(x.id)).amount, 0); await set(x.id, 50_000)
  const jobs = (await adm.ok('GET', `/admin/check/payouts/${e.expertId}`)).jobs; assert.equal(jobs.find((j: any) => j.id === x.id).amount, 50_000)
  const T = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }), row = (await adm.ok('GET', `/admin/check/summary/jobs?from=${T}&to=${T}`)).find((j: any) => j.id === x.id)
  assert.deepEqual([row.cost, row.pay, row.travel, row.sales], [0, 50_000, 50_000, -50_000])
  const m = (await adm.ok('GET', '/admin/check/money')).now; assert.equal(m.refunds + m.experts + m.working + m.mobiro + m.owing, m.balance)
})
it('총액을 직접 정한 예약에 출장비를 적으면 규칙대로 다시 계산한다. 취소되지 않은 예약과 다른 사람은 거부한다', async () => {
  const x = await off(900_000), b = await base(x.id, 300_000); await adm.ok('POST', `/admin/check/bookings/${x.id}/pay`, { amount: 10_000, reason: 'Thỏa thuận' }); assert.equal((await at(x.id)).amount, 10_000)
  await set(x.id, 20_000); const p = await at(x.id); assert.deepEqual([p.amount, p.custom], [b + 20_000, false])
  const y = await checkBooking(e, 'accepted', { date: new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10) }); assert.equal((await set(y.id, 1)).status, 409)
  assert.equal((await e.post(`/admin/check/bookings/${x.id}/travel-pay`, { amount: 1, reason: 'abc' })).status, 403)
})
