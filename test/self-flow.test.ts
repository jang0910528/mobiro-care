// 전문가가 같은 계정으로 고객이 되어 처음부터 끝까지 시험해 본다
import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { admin, app, checkOrder, customer, elevate, expert, key, one, openCheck, pool, q } from './helpers.ts'
after(async () => { await app.close(); await pool.end() })

it('같은 계정으로 신청, 수락, 입금 확인, 검수 시작, 후기까지 되고 실제 숫자에는 섞이지 않는다', async () => {
  const adm = await admin(); await elevate(adm); await openCheck(); const e = await expert(adm)
  const { id } = await e.ok('POST', '/check/bookings', await checkOrder(e.expertId))
  assert.equal((await one('SELECT is_test FROM check_bookings WHERE id=$1', [id]))!.is_test, true)
  assert.equal((await e.ok('GET', '/check/bookings/' + id)).payment, null)
  await e.ok('POST', `/check/pro/bookings/${id}/accept`)
  const seen = await e.ok('GET', '/check/bookings/' + id); assert.ok(seen.payment.account); assert.equal(seen.booking.status, 'accepted'); assert.equal((await e.ok('GET', '/check/pro/bookings/' + id)).booking.address, undefined)
  await e.ok('POST', `/check/bookings/${id}/transfer-reported`); assert.ok((await adm.ok('GET', '/admin/check/bookings?todo=payments')).some((b: any) => b.id === id))
  await adm.ok('POST', `/admin/check/bookings/${id}/payment`, { amount: seen.booking.total, bank_ref: key(), note: '' })
  assert.equal((await e.ok('GET', '/check/bookings/' + id)).booking.status, 'confirmed'); assert.ok((await e.ok('GET', '/check/pro/bookings/' + id)).booking.address)
  await q(`UPDATE check_bookings SET slot_start=now()+interval '30 minutes', slot_end=now()+interval '150 minutes' WHERE id=$1`, [id])
  await e.ok('POST', `/check/pro/bookings/${id}/inspection/start`, { device: 'device-aaaaaaaa', version: (await one(`SELECT max(version) v FROM check_checklists WHERE status<>'draft'`))!.v, at: new Date().toISOString(), lang: 'vi', guide: 2 }); assert.equal((await e.ok('GET', '/check/bookings/' + id)).booking.status, 'inspecting')
  await q(`UPDATE check_bookings SET status='completed' WHERE id=$1`, [id]); await e.ok('POST', `/check/bookings/${id}/review`, { rating: 1, keywords: [], body: '시험 후기', share_result: false })
  const x = await e.ok('GET', '/check/experts/' + e.expertId); assert.deepEqual(x.reviews, []); assert.deepEqual(x.expert.stats, { rating: null, reviews: 0, completed: 0 })
  assert.ok(!(await e.ok('GET', '/check/reviews')).reviews.some((r: any) => r.body === '시험 후기'))
  // 다른 고객의 예약은 그대로 실제 예약이다
  const c = await customer(), real = await c.ok('POST', '/check/bookings', await checkOrder(e.expertId, { time: '14:00' })); assert.equal((await one('SELECT is_test FROM check_bookings WHERE id=$1', [real.id]))!.is_test, false)
})
