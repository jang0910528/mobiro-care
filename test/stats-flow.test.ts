import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { admin, app, checkBooking, Client, customer, elevate, expert, key, one, openCheck, pool, published, q } from './helpers.ts'

after(async () => { await app.close(); await pool.end() })
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
let adm: Client, e: Awaited<ReturnType<typeof expert>>, e2: typeof e
const get = (by: string, more = '') => adm.ok('GET', `/admin/check/stats?by=${by}&from=2020-01-01&to=2099-12-31${more}`)
const mine = (d: any, id: string) => d.rows.find((r: any) => r.id === id)
let day = 0
const paid = async (x: { id: string }, amount?: number) => adm.ok('POST', `/admin/check/bookings/${x.id}/payment`, { amount: amount ?? (await one('SELECT total FROM check_bookings WHERE id=$1', [x.id]))!.total, bank_ref: key() })
const book = (to: 'requested' | 'accepted', who = e) => checkBooking(who, to, { date: new Date(Date.now() + (3 + day++) * 864e5).toISOString().slice(0, 10), time: '14:00' })
before(async () => {
  adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm); e2 = await expert(adm, { brands: [] }, { regions: [{ region_id: 6, travel_fee: 0 }] })
  // 전문가 1: 완료 2, 고객 취소 1, 전문가 거절 1, 입금 전 1
  await published(adm, e, { answers: { body1: { answer: 'defect', note: 'Trầy' }, frame1: { answer: 'defect', note: 'Hàn' } } }); await published(adm, e)
  const c = await book('accepted'); await paid(c); await c.c.ok('POST', `/check/bookings/${c.id}/cancel`, { reason: '', refund_account: 'VCB 1', expected_refund: 1_200_000 })
  await adm.ok('POST', `/admin/check/bookings/${c.id}/refund`, { amount: 1_200_000, bank_ref: key() })
  const no = await book('requested'); await e.ok('POST', `/check/pro/bookings/${no.id}/decline`, { reason: 'Bận' })
  await book('accepted')
})

describe('통계', () => {
  it('전문가별 건수와 금액이 예약과 장부에서 센 것과 같다', async () => {
    const r = mine(await get('expert'), e.expertId)
    assert.deepEqual([r.requested, r.confirmed, r.completed, r.cancelled_customer, r.cancelled_expert, r.cancelled_other, r.no_show], [5, 3, 2, 1, 1, 0, 0])
    const l = (await one(`SELECT sum(amount) FILTER (WHERE kind='payment') p, -coalesce(sum(amount) FILTER (WHERE kind='refund'),0) r FROM check_ledger WHERE booking_id IN (SELECT id FROM check_bookings WHERE expert_id=$1)`, [e.expertId]))!
    assert.deepEqual([r.paid, r.refunded], [l.p, Math.abs(l.r)])
    const pay = await adm.ok('GET', `/admin/check/payouts/${e.expertId}`)
    assert.equal(r.expert_share, pay.jobs.reduce((n: number, j: any) => n + j.amount, 0))
    assert.equal(r.expert_share + r.mobiro_share, r.paid - r.refunded)
    assert.equal(r.completion, null) // 10건 미만
    assert.ok(r.accept_minutes >= 0 && r.report_hours >= 0)
    assert.deepEqual([r.rating, r.reviews, r.disputes], [null, 0, 0])
  })
  it('돌려줄 돈은 받은 몫에 넣지 않는다', async () => {
    const x = await book('accepted', e); await paid(x, 1_300_000)
    const r = mine(await get('expert'), e.expertId)
    assert.equal(r.paid - r.refunded - r.refund_due, r.expert_share + r.mobiro_share + r.working)
    assert.equal(r.refund_due, 100_000)
    await x.c.ok('POST', `/check/bookings/${x.id}/cancel`, { reason: '', refund_account: 'VCB 1', expected_refund: 1_300_000 })
  })
  it('차종별 등급과 자주 나온 이상 항목은 최신 판에서 센다', async () => {
    const d = await get('model'), r = d.rows.find((x: any) => x.name === 'Toyota Vios')
    assert.equal(Object.values(r.grades as Record<string, number>).reduce((a, b) => a + b, 0), 2)
    assert.equal(r.grades.C, 1)
    assert.deepEqual(r.defects.map((x: any) => [x.code, x.n]).sort(), [['body1', 1], ['frame1', 1]])
    assert.ok(r.defects[0].name_ko && r.defects[0].name_vi)
  })
  it('시험용은 빼고, 베트남 날짜로 자른다', async () => {
    const x = await book('requested', e), count = async (from: string, to: string) => mine(await adm.ok('GET', `/admin/check/stats?by=expert&from=${from}&to=${to}`), e.expertId)?.requested ?? 0
    await q(`UPDATE check_bookings SET created_at='2024-03-09T17:00:00Z' WHERE id=$1`, [x.id])
    assert.deepEqual([await count('2024-03-09', '2024-03-09'), await count('2024-03-10', '2024-03-10')], [0, 1])
    await q(`UPDATE check_bookings SET created_at='2024-03-10T16:59:59Z' WHERE id=$1`, [x.id])
    assert.deepEqual([await count('2024-03-10', '2024-03-10'), await count('2024-03-11', '2024-03-11')], [1, 0])
    await q('UPDATE check_bookings SET is_test=true WHERE id=$1', [x.id])
    assert.equal(await count('2024-03-10', '2024-03-10'), 0)
    assert.equal(mine(await adm.ok('GET', '/admin/check/stats?by=expert&from=2024-03-10&to=2024-03-10&test=1'), e.expertId).requested, 1)
  })
  it('10건부터 비율을 보여 준다', async () => {
    for (let i = 0; i < 9; i++) { const x = await checkBooking(e2, 'accepted', { region_id: 6, expected_total: 1_100_000, date: new Date(Date.now() + (3 + i) * 864e5).toISOString().slice(0, 10) }); await q(`UPDATE check_bookings SET status='completed', confirmed_at=now() WHERE id=$1`, [x.id]) }
    assert.equal(mine(await get('expert'), e2.expertId).completion, null)
    const x = await checkBooking(e2, 'accepted', { region_id: 6, expected_total: 1_100_000, date: new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10) }); await q(`UPDATE check_bookings SET status='no_show', confirmed_at=now() WHERE id=$1`, [x.id])
    const r = mine(await get('expert'), e2.expertId)
    assert.deepEqual([r.completion, r.no_show], [90, 1])
    const regions = (await get('region')).rows
    assert.equal(regions.find((g: any) => g.id === '6').requested, 10)
  })
  it('CSV로 받고, 관리자만 본다', async () => {
    const r = await adm.get('/admin/check/stats.csv?by=region&from=2020-01-01&to=2099-12-31')
    assert.match(r.headers['content-type'] as string, /text\/csv/)
    assert.equal(r.text.trim().split('\r\n').length, 1 + (await get('region')).rows.length)
    assert.ok(!r.text.includes('[object'))
    err(await e.get('/admin/check/stats?by=region'), 403, 'forbidden')
    err(await (await customer()).get('/admin/check/stats.csv?by=region'), 403, 'forbidden')
    err(await adm.get('/admin/check/stats?by=region&from=2025-02-01&to=2025-01-01'), 400, 'invalid_input')
  })
})
