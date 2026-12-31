// 관리자 현황: 예약, 수납, 환불·취소, 매출. 그리고 입금 받은 계좌
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { admin, app, checkBooking, Client, elevate, expert, key, one, openCheck, pool, published, q } from './helpers.ts'
after(async () => { await app.close(); await pool.end() })
let adm: Client, e: Awaited<ReturnType<typeof expert>>, day = 0
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
const sum = (from = TODAY, to = TODAY, more = '') => adm.ok('GET', `/admin/check/summary?from=${from}&to=${to}${more}`)
const book = (to: 'requested' | 'accepted') => checkBooking(e, to, { date: new Date(Date.now() + (3 + day++) * 864e5).toISOString().slice(0, 10), time: '14:00' })
const pay = (id: string, more: any = {}) => adm.ok('POST', `/admin/check/bookings/${id}/payment`, { amount: 1_200_000, bank_ref: key(), ...more })
const ledger = async (id: string) => (await adm.ok('GET', `/admin/check/bookings/${id}`)).ledger
before(async () => { adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm) })

describe('현황', () => {
  it('신청, 확정, 완료, 취소와 돈을 그 일이 있던 날로 센다', async () => {
    await published(adm, e)
    const c = await book('accepted'); await pay(c.id); await c.c.ok('POST', `/check/bookings/${c.id}/cancel`, { reason: '', refund_account: 'VCB 1', expected_refund: 1_200_000 })
    let t = (await sum()).total
    assert.deepEqual([t.requested, t.confirmed, t.completed, t.cancelled, t.cancelled_customer], [2, 2, 1, 1, 1])
    assert.deepEqual([t.paid_n, t.paid, t.refund_n, t.refunded, t.refund_due], [2, 2_400_000, 0, 0, 1_200_000])
    await adm.ok('POST', `/admin/check/bookings/${c.id}/refund`, { amount: 1_200_000, bank_ref: key() })
    t = (await sum()).total
    assert.deepEqual([t.refund_n, t.refunded, t.refund_due, t.sales], [1, 1_200_000, 0, t.cost - t.pay])
    assert.deepEqual([t.jobs, t.cost], [1, 1_200_000]); assert.ok(t.sales > 0 && t.pay > t.sales)
    const no = await book('requested'); await e.ok('POST', `/check/pro/bookings/${no.id}/decline`, { reason: 'Bận' }); assert.deepEqual([(await sum()).total.cancelled, (await sum()).total.cancelled_expert], [2, 1])
  })
  it('잘못 적은 입금을 고치면 맞는 금액만 센다', async () => {
    const x = await book('accepted'), was = (await sum()).total; await pay(x.id, { amount: 1_300_000 })
    const [l] = await ledger(x.id); await adm.ok('POST', `/admin/check/bookings/${x.id}/reverse`, { ledger_id: l.id, note: '금액 오타', amount: 1_200_000 })
    const t = (await sum()).total; assert.deepEqual([t.paid_n - was.paid_n, t.paid - was.paid], [1, 1_200_000])
  })
  it('날마다 또는 달마다 나누고 줄의 합은 합계와 같다', async () => {
    const d = await sum(); assert.equal(d.unit, 'day'); assert.deepEqual(d.rows.map((r: any) => r.at), [TODAY])
    const x = await book('requested'); await q(`UPDATE check_bookings SET created_at='2024-02-29T17:00:00Z' WHERE id=$1`, [x.id])
    const m = await sum('2024-01-15', '2024-04-02'); assert.equal(m.unit, 'month'); assert.deepEqual(m.rows.map((r: any) => [r.at, r.requested]), [['2024-01', 0], ['2024-02', 0], ['2024-03', 1], ['2024-04', 0]])
    assert.equal((await sum('2024-02-01', '2024-02-29')).total.requested, 0); assert.equal((await sum('2024-03-01', '2024-03-31')).rows.length, 31)
    const all = await sum('2024-01-01', TODAY); for (const k of ['requested', 'confirmed', 'completed', 'cancelled', 'paid', 'refunded', 'jobs', 'cost', 'pay', 'sales']) assert.equal(all.rows.reduce((n: number, r: any) => n + r[k], 0), all.total[k], k)
  })
  it('시험용은 따로 보고, 자기에게 한 시험 예약도 몫을 보여 준다', async () => {
    const { checkOrder } = await import('./helpers.ts'), { id } = await e.ok('POST', '/check/bookings', await checkOrder(e.expertId, { time: '08:00' }))
    await e.ok('POST', `/check/pro/bookings/${id}/accept`); const was = (await sum()).total; await pay(id); assert.equal((await sum()).total.paid, was.paid)
    await q(`UPDATE check_bookings SET status='completed' WHERE id=$1`, [id]); await q(`INSERT INTO check_booking_events (booking_id,to_status,actor_role) VALUES ($1,'completed','admin')`, [id])
    const t = (await sum(TODAY, TODAY, '&test=1')).total; assert.deepEqual([t.paid, t.completed, t.cost], [1_200_000, 1, 1_200_000]); assert.ok(t.sales > 0 && t.pay > 0)
    assert.equal((await adm.ok('GET', `/admin/check/summary/jobs?from=${TODAY}&to=${TODAY}&test=1`))[0].state, 'test')
    assert.deepEqual([(await sum()).tests, (await adm.ok('GET', `/admin/check/summary?from=${TODAY}&to=${TODAY}&test=1`)).tests], [1, 0])
  })
  it('입금 내역은 고객, 계좌, 거래번호와 함께 나오고 환불과 정정은 음수다', async () => {
    const { rows, more } = await adm.ok('GET', `/admin/check/summary/entries?from=${TODAY}&to=${TODAY}`), t = (await sum()).total
    assert.equal(more, false); assert.equal(rows.reduce((n: number, r: any) => n + r.amount, 0), t.paid - t.refunded)
    assert.ok(rows.some((r: any) => r.kind === 'refund' && r.amount < 0) && rows.some((r: any) => r.fix && r.amount < 0) && rows.every((r: any) => r.customer && r.expert && r.bank_ref && r.booking_id)); assert.ok(rows.at(-1).account)
  })
  it('전문가마다 건수, 미지급, 지급 완료와 그 근거를 보여 준다', async () => {
    await published(adm, e); const at = `from=${TODAY}&to=${TODAY}`, mine = async () => (await adm.ok('GET', `/admin/check/summary/experts?${at}`)).rows.find((x: any) => x.id === e.expertId), was = await mine()
    assert.deepEqual([was.jobs, was.paid_out, was.unpaid, was.cost - was.pay], [2, 0, was.pay, was.sales]); assert.equal(was.travel, (await one('SELECT sum(travel_fee)::bigint n FROM check_bookings WHERE expert_id=$1 AND status=$2 AND NOT is_test', [e.expertId, 'completed']))!.n); assert.ok(was.travel > 0)
    assert.equal(was.pay, (was.cost - was.travel) * (1 - (await one(`SELECT value FROM settings WHERE key='check_commission_rate'`))!.value / 100) + was.travel) // 출장비는 전액 전문가에게
     assert.equal(was.unpaid_n, 2)
    const jobs = await adm.ok('GET', `/admin/check/summary/jobs?${at}&expert=${e.expertId}`); assert.equal(jobs.length, 2); assert.ok(jobs.every((j: any) => j.customer && j.code && j.state !== 'paid')); assert.equal(jobs.reduce((n: number, j: any) => n + j.pay, 0), was.pay)
    await q(`UPDATE check_inspections SET dispute_until=now()-interval '1 hour' WHERE booking_id=$1`, [jobs[0].id])
    const { id } = (await one(`INSERT INTO check_payouts (expert_id,gross,offset_amount,deduction,bank,bank_ref,is_test) VALUES ($1,$2,0,0,'{}','FT-PAY',false) RETURNING id`, [e.expertId, jobs[0].pay]))!
    await q('INSERT INTO check_payout_items (payout_id,booking_id,amount,kept) VALUES ($1,$2,$3,$4)', [id, jobs[0].id, jobs[0].pay, jobs[0].cost])
    const now = await mine(); assert.deepEqual([now.paid_n, now.paid_out, now.unpaid_n, now.unpaid], [1, jobs[0].pay, 1, was.pay - jobs[0].pay]); const t = (await sum()).total; assert.equal(t.paid_out + t.unpaid, t.pay)
    const paid = (await adm.ok('GET', `/admin/check/summary/jobs?${at}&expert=${e.expertId}`)).find((j: any) => j.id === jobs[0].id); assert.deepEqual([paid.state, paid.bank_ref], ['paid', 'FT-PAY']); assert.ok(paid.paid_at)
    const csv = await app.inject({ url: `/api/admin/check/summary/jobs.csv?${at}`, headers: { cookie: adm.cookie } }); assert.match(csv.body, /FT-PAY/)
    for (const u of ['jobs', 'jobs.csv', 'entries', 'entries.csv']) assert.equal((await e.get(`/admin/check/summary/${u}?${at}`)).status, 403)
  })
  it('관리자만 보고 거꾸로 된 기간과 너무 긴 기간은 거부한다', async () => {
    assert.equal((await e.get('/admin/check/summary?from=2026-01-01&to=2026-01-02')).status, 403)
    for (const x of ['from=2026-02-01&to=2026-01-01', 'from=2000-01-01&to=2099-01-01']) assert.equal((await adm.get('/admin/check/summary?' + x)).status, 400)
    const r = await app.inject({ url: `/api/admin/check/summary.csv?from=${TODAY}&to=${TODAY}`, headers: { cookie: adm.cookie } }); assert.equal(r.statusCode, 200); assert.match(r.body, /requested/)
  })
})
describe('입금 받은 계좌', () => {
  it('회사 계좌를 미리 알려 주고, 적지 않으면 그 계좌로 남긴다', async () => {
    const b = (await one(`SELECT value FROM settings WHERE key='check_bank'`))!.value, text = `${b.bank} ${b.account} ${b.name}`, x = await book('accepted')
    assert.equal((await adm.ok('GET', `/admin/check/bookings/${x.id}`)).bank, text)
    await pay(x.id); assert.equal((await ledger(x.id))[0].account, text)
  })
  it('담당자가 고친 계좌로 남기고, 금액을 고쳐도 계좌는 그대로다', async () => {
    const x = await book('accepted'); await pay(x.id, { account: 'VCB 999 OTHER' }); const [l] = await ledger(x.id); assert.equal(l.account, 'VCB 999 OTHER')
    await adm.ok('POST', `/admin/check/bookings/${x.id}/reverse`, { ledger_id: l.id, note: '오타', amount: 1_200_000, bank_ref: key() }); assert.equal((await ledger(x.id)).at(-1).account, 'VCB 999 OTHER')
    const now = (await ledger(x.id)).at(-1); await adm.ok('POST', `/admin/check/bookings/${x.id}/reverse`, { ledger_id: now.id, note: '계좌 오타', amount: 1_200_000, bank_ref: key(), account: 'ACB 1' }); assert.equal((await ledger(x.id)).at(-1).account, 'ACB 1')
  })
})
