import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { admin, app, checkBooking, type Client, elevate, expert, key, one, openCheck, pool, q } from './helpers.ts'

after(async () => { await app.close(); await pool.end() })
type Pro = Awaited<ReturnType<typeof expert>>
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
const row = async (id: string) => (await one('SELECT * FROM check_bookings WHERE id=$1', [id]))!
const BANK = { bin: '970436', account: '0011223344', holder: 'NGUYEN VAN A' }
const free = { regions: [{ region_id: 5, travel_fee: 0 }] }
let adm: Client, day = 0

/** 계좌까지 확인된 전문가. 출장비 없음 */
async function pro(bank = true): Promise<Pro> {
  const e = await expert(adm, {}, free)
  if (!bank) return e
  await e.ok('PUT', '/check/pro/bank', BANK)
  await adm.ok('POST', `/admin/check/experts/${e.expertId}/bank-check`, { ok: true, ...BANK })
  return e
}
/** 입금까지 끝난 900.000₫ 예약 */
async function paid(e: Pro) {
  const x = await checkBooking(e, 'accepted', { contract: false, expected_total: 900_000, date: new Date(Date.now() + (3 + (day++ % 50)) * 864e5).toISOString().slice(0, 10) })
  await adm.ok('POST', `/admin/check/bookings/${x.id}/payment`, { amount: 900_000, bank_ref: key() })
  return x
}
/** 리포트까지 발행한 예약. window는 문제 제기 기간이 끝나는 때 */
async function done(e: Pro, window = "now()-interval '1 second'") {
  const x = await paid(e)
  await q(`UPDATE check_bookings SET status='completed', slot_start=now()-interval '9 days', slot_end=now()-interval '9 days'+interval '2 hours' WHERE id=$1`, [x.id])
  await q(`INSERT INTO check_inspections (booking_id,checklist_version,device,vehicle,started_at,finished_at,published_at,dispute_until,call_until) VALUES ($1,1,'device-aaaaaaaa','{}',now()-interval '9 days',now()-interval '9 days',now()-interval '8 days',${window},now())`, [x.id])
  return x
}
const due = async (e: Pro) => adm.ok('GET', `/admin/check/payouts/${e.expertId}`)
/** 관리자 화면이 보내는 내용. 화면에서 본 금액을 그대로 담는다 */
async function form(e: Pro, over: any = {}, pick: (j: any) => boolean = () => true) {
  const d = await due(e)
  const items = d.jobs.filter((j: any) => j.state === 'ready' && pick(j)).map((j: any) => ({ id: j.id, amount: j.amount }))
  const gross = items.reduce((n: number, i: any) => n + i.amount, 0)
  return { items, offset: Math.min(gross, d.debit), deduction: 0, deduction_reason: '', ...BANK, bank_ref: key(), ...over }
}
const send = (e: Pro, body: any, c = adm) => c.post(`/admin/check/payouts/${e.expertId}`, body)
const pay = async (e: Pro, over: any = {}, pick?: (j: any) => boolean) => adm.ok('POST', `/admin/check/payouts/${e.expertId}`, await form(e, over, pick))
const mine = (e: Pro) => e.ok('GET', '/check/pro/payouts')
const told = async (e: Pro, type: string) => Number((await one('SELECT count(*) n FROM notifications n JOIN check_experts e ON e.user_id=n.user_id WHERE e.id=$1 AND n.type=$2', [e.expertId, type]))!.n)

before(async () => { adm = await admin(); await elevate(adm); await openCheck(); await q(`UPDATE settings SET value='100000' WHERE key='check_cancel_fee'`)
  await q(`UPDATE settings SET value='25' WHERE key='check_commission_rate'`) }) // 아래 금액은 이용료 25%로 계산한 것이다

describe('계좌', () => {
  it('전문가가 넣고 관리자가 확인한다. 바꾸면 다시 확인하고 전문가에게 알린다', async () => {
    const e = await pro(false)
    err(await e.put('/check/pro/bank', { ...BANK, bin: '123456' }), 400, 'invalid_input')
    err(await e.put('/check/pro/bank', { ...BANK, account: '12 34' }), 400, 'invalid_input')
    assert.equal((await mine(e)).bank.state, 'none')
    await e.ok('PUT', '/check/pro/bank', BANK)
    assert.deepEqual((await mine(e)).bank, { ...BANK, bank: 'Vietcombank', state: 'waiting', note: '' })
    const check = (b: any, c = adm) => c.post(`/admin/check/experts/${e.expertId}/bank-check`, b)
    err(await check({ ok: true, ...BANK, account: '99' + BANK.account }), 409, 'payout_changed')
    err(await check({ ok: true, ...BANK }, await admin()), 403, 'elevation_required')
    await adm.ok('POST', `/admin/check/experts/${e.expertId}/bank-check`, { ok: true, ...BANK })
    assert.equal((await mine(e)).bank.state, 'ok')
    assert.equal(await told(e, 'check_bank_changed'), 1)
    await e.ok('PUT', '/check/pro/bank', BANK) // 같은 값은 확인을 유지한다
    assert.equal((await mine(e)).bank.state, 'ok')
    await e.ok('PUT', '/check/pro/bank', { ...BANK, account: '5566' })
    assert.equal((await mine(e)).bank.state, 'waiting')
    assert.equal(await told(e, 'check_bank_changed'), 2)
    err(await check({ ok: false, ...BANK, account: '5566' }), 400, 'reason_required')
    assert.equal((await check({ ok: false, ...BANK, account: '5566', note: 'Sai tên' })).status, 200)
    assert.deepEqual([(await mine(e)).bank.state, (await mine(e)).bank.note], ['rejected', 'Sai tên'])
  })
  it('확인하지 않은 계좌로는 지급하지 못한다. 할 일에 나온다', async () => {
    const e = await pro(false); await done(e)
    err(await send(e, await form(e)), 409, 'bank_unconfirmed')
    const before = (await adm.ok('GET', '/admin/check/todo')).accounts
    await e.ok('PUT', '/check/pro/bank', BANK)
    assert.equal((await adm.ok('GET', '/admin/check/todo')).accounts, before + 1)
    err(await send(e, await form(e)), 409, 'bank_unconfirmed')
  })
  it('지급할 돈이 없으면 계좌를 적어도 할 일과 지급 목록에 나오지 않고, 첫 검수가 끝나면 나온다', async () => {
    const e = await pro(false), todo = async () => (await adm.ok('GET', '/admin/check/todo')).accounts, listed = async () => (await adm.ok('GET', '/admin/check/payouts')).experts.some((x: any) => x.id === e.expertId), before = await todo()
    await e.ok('PUT', '/check/pro/bank', BANK); assert.equal(await todo(), before); assert.equal(await listed(), false)
    assert.equal((await adm.ok('GET', `/admin/check/payouts/${e.expertId}`)).bank.state, 'waiting') // 미리 확인하고 싶으면 전문가 상세에서 연다
    await done(e, "now()+interval '2 days'"); assert.equal(await todo(), before + 1); assert.equal(await listed(), true)
    await adm.ok('POST', `/admin/check/experts/${e.expertId}/bank-check`, { ok: true, ...BANK }); assert.equal(await todo(), before)
  })
  it('프로필을 저장해도 예전에 글로 적은 계좌는 남고, 전문가에게 보인다', async () => {
    const e = await pro(false)
    await q(`UPDATE check_experts SET bank_info='VCB 0011 cũ' WHERE id=$1`, [e.expertId])
    const { expert: x } = await e.ok('GET', '/check/pro/profile')
    await e.ok('PUT', '/check/pro/profile', { intro: x.intro, notice: '', career_years: x.career_years, career: x.career, certificates: x.certificates, brands: [], equipment: [], excluded_classes: [], ev: false, not_dealer: true, docs: [] })
    assert.equal((await mine(e)).old_bank, 'VCB 0011 cũ')
  })
})

describe('지급할 금액과 때', () => {
  it('문제 제기 기간이 끝나야 지급한다', async () => {
    const e = await pro(), x = await done(e, "now()+interval '3 seconds'")
    const [j] = (await due(e)).jobs
    assert.deepEqual([j.state, j.amount], ['window', 675_000])
    err(await send(e, { ...(await form(e)), items: [{ id: x.id, amount: 675_000 }] }), 409, 'payout_changed')
    await q(`UPDATE check_inspections SET dispute_until=now()-interval '1 second' WHERE booking_id=$1`, [x.id])
    assert.equal((await due(e)).jobs[0].state, 'ready')
    err(await x.c.post(`/check/bookings/${x.id}/dispute`, { reason: 'Khác với báo cáo', photos: [] }), 409, 'dispute_closed')
    assert.equal((await send(e, await form(e))).status, 200)
  })
  it('문제 제기 중이면 지급하지 않고, 환불로 결정하면 남은 돈의 비율대로 지급한다', async () => {
    const e = await pro(), x = await done(e, "now()+interval '1 day'")
    await x.c.ok('POST', `/check/bookings/${x.id}/dispute`, { reason: 'Khác với báo cáo', photos: [] })
    assert.equal((await due(e)).jobs[0].state, 'disputed')
    err(await send(e, { ...(await form(e)), items: [{ id: x.id, amount: 675_000 }] }), 409, 'payout_changed')
    await adm.ok('POST', `/admin/check/bookings/${x.id}/resolve`, { outcome: 'refund', refund: 300_000, note: 'Hoàn một phần' })
    assert.deepEqual((await due(e)).jobs.map((j: any) => [j.state, j.amount]), [['ready', 450_000]])
    await adm.ok('POST', `/admin/check/bookings/${x.id}/refund`, { amount: 300_000, bank_ref: key() })
    assert.equal((await due(e)).jobs[0].amount, 450_000, '환불을 보낸 뒤에도 같다')
    assert.equal((await pay(e)).net, 450_000)
  })
  it('분쟁을 결정하면서 전문가 지급액을 따로 정할 수 있다', async () => {
    const e = await pro(), x = await done(e, "now()+interval '1 day'")
    await x.c.ok('POST', `/check/bookings/${x.id}/dispute`, { reason: 'Khác với báo cáo', photos: [] })
    const resolve = (b: any, c = adm) => c.post(`/admin/check/bookings/${x.id}/resolve`, { note: 'Lỗi của khách', ...b })
    err(await resolve({ outcome: 'refund', refund: 300_000, pay: 600_001 }), 409, 'pay_exceeds')
    err(await resolve({ outcome: 'keep', refund: 0, pay: 1 }, await admin()), 403, 'elevation_required')
    assert.equal((await resolve({ outcome: 'refund', refund: 300_000, pay: 600_000 })).status, 200)
    assert.equal((await due(e)).jobs[0].amount, 600_000)
    assert.equal((await due(e)).jobs[0].reason, 'Lỗi của khách')
  })
  it('보완 요청이 남아 있으면 새 판을 기다린다', async () => {
    const e = await pro(), x = await done(e)
    await adm.ok('POST', `/admin/check/bookings/${x.id}/request-revision`, { note: 'Bổ sung ảnh' })
    assert.equal((await due(e)).jobs[0].state, 'revising')
    await q('UPDATE check_inspections SET revise_requested_at=NULL WHERE booking_id=$1', [x.id])
    assert.equal((await due(e)).jobs[0].state, 'ready')
  })
  it('취소된 예약: 늦은 취소 75.000, 고객이 시각 뒤 취소 675.000, 전문가 취소와 불참 0', async () => {
    const e = await pro(), late = await paid(e), gone = await paid(e), off = await paid(e), absent = await paid(e)
    const cancel = async (x: typeof late, slot: string) => {
      await q(`UPDATE check_bookings SET slot_start=now()+$2::interval, slot_end=now()+$2::interval+interval '2 hours', confirmed_at=now()-interval '3 days' WHERE id=$1`, [x.id, slot])
      const v = await x.c.ok('GET', `/check/bookings/${x.id}/cancel-preview`)
      await x.c.ok('POST', `/check/bookings/${x.id}/cancel`, { refund_account: 'VCB 1 A', expected_refund: v.refund, reason: '' })
    }
    await cancel(late, '1 minute'); await cancel(gone, '-3 hours')
    await e.ok('POST', `/check/pro/bookings/${off.id}/cancel`, { reason: 'Bận' })
    await q(`UPDATE check_bookings SET slot_start=now()-interval '4 hours', slot_end=now()-interval '2 hours' WHERE id=$1`, [absent.id])
    await adm.ok('POST', `/admin/check/bookings/${absent.id}/no-show`, { note: 'Chuyên gia không đến' })
    assert.deepEqual(Object.fromEntries((await due(e)).jobs.map((j: any) => [j.id, [j.state, j.amount]])), { [late.id]: ['ready', 75_000], [gone.id]: ['ready', 675_000] })
  })
  it('관리자가 금액을 바꾸면 사유가 전문가에게 보인다', async () => {
    const e = await pro(), x = await done(e)
    const put = (b: any, c = adm) => c.post(`/admin/check/bookings/${x.id}/pay`, b)
    err(await put({ amount: 500_000, reason: 'x y z' }, await admin()), 403, 'elevation_required')
    err(await put({ amount: 500_000, reason: '' }), 400, 'invalid_input')
    err(await put({ amount: 900_001, reason: 'Quá mức' }), 409, 'pay_exceeds')
    assert.equal((await put({ amount: 500_000, reason: 'Thiếu ảnh' })).status, 200)
    const m = await mine(e)
    assert.deepEqual([m.waiting[0].amount, m.waiting[0].reason], [500_000, 'Thiếu ảnh'])
    assert.equal((await e.ok('GET', `/check/pro/bookings/${x.id}`)).pay.amount, 500_000)
    assert.equal(await told(e, 'check_pay_changed'), 1)
    await put({ amount: null, reason: 'Trở lại' })
    assert.equal((await due(e)).jobs[0].amount, 675_000)
    await put({ amount: 0, reason: 'Không trả' })
    err(await send(e, { ...(await form(e, { bank_ref: '' })), items: [{ id: x.id, amount: 0 }] }), 409, 'payout_changed')
  })
  it('시험용 고객의 예약은 실제 전문가의 지급 대상이 아니다', async () => {
    const e = await pro(), x = await done(e)
    await q('UPDATE check_bookings SET is_test=true WHERE id=$1', [x.id])
    assert.deepEqual((await due(e)).jobs, [])
    assert.deepEqual((await mine(e)).waiting, [])
  })
})

describe('지급 등록', () => {
  it('묶어서 지급하고 장부와 전문가 내역에 남는다', async () => {
    const e = await pro(), a = await done(e), b = await done(e), c = await done(e)
    err(await send(e, await form(e), await admin()), 403, 'elevation_required')
    err(await send(e, { ...(await form(e)), items: [] }), 400, 'invalid_input')
    err(await send(e, await form(e, { bank_ref: '' })), 400, 'invalid_input')
    const ref = 'FT-' + key()
    const r = await pay(e, { bank_ref: ref, deduction: 135_000, deduction_reason: 'Thuế TNCN' }, (j) => j.id !== c.id)
    assert.deepEqual([r.gross, r.deduction, r.net], [1_350_000, 135_000, 1_215_000])
    assert.deepEqual((await q(`SELECT booking_id, amount, bank_ref FROM check_ledger WHERE kind='payout' AND bank_ref=$1`, [ref])).map((l) => l.amount), [675_000, 675_000])
    const m = await mine(e)
    assert.deepEqual([m.history[0].gross, m.history[0].deduction, m.history[0].deduction_reason, m.history[0].net, m.history[0].bank_ref, m.history[0].items.length], [1_350_000, 135_000, 'Thuế TNCN', 1_215_000, ref, 2])
    assert.deepEqual(m.waiting.map((j: any) => j.id), [c.id])
    assert.equal(await told(e, 'check_payout_paid'), 1)
    err(await send(e, await form(e, { bank_ref: ref })), 409, 'duplicate')
    const csv = await e.get(`/check/pro/payouts.csv?month=${new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)}`)
    assert.equal(csv.text.trim().split('\n').slice(1).reduce((n, l) => n + Number(l.split(',')[3]), 0), 1_215_000)
    assert.ok(csv.text.includes((await row(a.id)).code) && csv.text.includes((await row(b.id)).code))
  })
  it('공제는 이유가 있어야 하고 지급액을 넘지 못한다', async () => {
    const e = await pro(); await done(e)
    err(await send(e, await form(e, { deduction: 10_000 })), 400, 'reason_required')
    err(await send(e, await form(e, { deduction: 675_001, deduction_reason: 'Thuế' })), 409, 'deduction_exceeds')
  })
  it('두 관리자가 동시에 지급해도 한 번만 나간다', async () => {
    const e = await pro(); await done(e); await done(e)
    const other = await admin(); await elevate(other)
    const f = await form(e)
    const r = await Promise.all([send(e, f), send(e, { ...f, bank_ref: key() }, other), send(e, { ...f, bank_ref: key() }), send(e, { ...f, bank_ref: key() }, other)])
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409, 409])
    assert.equal((await one(`SELECT count(*) n FROM check_payouts WHERE expert_id=$1`, [e.expertId]))!.n, 1)
  })
  it('화면을 연 뒤 금액, 차감, 계좌가 바뀌면 등록하지 않는다', async () => {
    const e = await pro(), x = await done(e)
    const f = await form(e)
    await adm.ok('POST', `/admin/check/bookings/${x.id}/pay`, { amount: 600_000, reason: 'Thay đổi' })
    err(await send(e, f), 409, 'payout_changed')
    const g = await form(e)
    await adm.ok('POST', `/admin/check/experts/${e.expertId}/debit`, { amount: 100_000, reason: 'Trả thừa', sent: false })
    err(await send(e, g), 409, 'payout_changed')
    const h = await form(e)
    await e.ok('PUT', '/check/pro/bank', { ...BANK, account: '777777' })
    await adm.ok('POST', `/admin/check/experts/${e.expertId}/bank-check`, { ok: true, ...BANK, account: '777777' })
    err(await send(e, h), 409, 'payout_changed')
    assert.equal((await send(e, { ...h, account: '777777' })).status, 200)
  })
  it('지급이 끝난 예약의 돈은 지급을 되돌린 뒤에만 바꾼다', async () => {
    const e = await pro(), x = await paid(e)
    await q(`UPDATE check_bookings SET slot_start=now()-interval '1 hour', slot_end=now()+interval '1 hour' WHERE id=$1`, [x.id])
    await adm.ok('POST', `/admin/check/bookings/${x.id}/cancel`, { refund: 600_000, reason: 'Khách hủy' })
    const { id } = await pay(e)
    assert.equal((await due(e)).payouts[0].net, 225_000)
    const at = `/admin/check/bookings/${x.id}`
    err(await adm.post(`${at}/cancel`, { refund: 900_000, reason: 'Hoàn hết' }), 409, 'payout_locked')
    err(await adm.post(`${at}/pay`, { amount: 1, reason: 'Đổi lại' }), 409, 'payout_locked')
    const { ledger } = await adm.ok('GET', at)
    err(await adm.post(`${at}/reverse`, { ledger_id: ledger.find((l: any) => l.kind === 'payment').id, note: 'Sai số', amount: 200_000 }), 409, 'payout_locked')
    err(await adm.post(`${at}/reverse`, { ledger_id: ledger.find((l: any) => l.kind === 'payout').id, note: 'Sai số' }), 409, 'payout_reverse_only')
    await adm.ok('POST', `${at}/refund`, { amount: 600_000, bank_ref: key() }) // 이미 정한 환불은 그대로 보낼 수 있다
    await adm.ok('POST', `/admin/check/payouts/${id}/reverse`, { reason: 'Đổi hoàn tiền', returned: true })
    const r = await adm.post(`${at}/pay`, { amount: 100_000, reason: 'Đổi lại' })
    assert.equal(r.status, 200)
    assert.equal((await due(e)).jobs[0].amount, 100_000)
  })
})

describe('되돌리기와 차감', () => {
  it('되돌리면 다시 지급 대기가 되고, 같은 거래번호를 다시 쓸 수 있다', async () => {
    const e = await pro(), x = await done(e), ref = key()
    const { id } = await pay(e, { bank_ref: ref })
    const undo = (b: any, c = adm) => c.post(`/admin/check/payouts/${id}/reverse`, b)
    err(await undo({ reason: 'Bị trả lại', returned: true }, await admin()), 403, 'elevation_required')
    err(await undo({ reason: '', returned: true }), 400, 'invalid_input')
    const r = await Promise.all([undo({ reason: 'Bị trả lại', returned: true }), undo({ reason: 'Bị trả lại', returned: true })])
    assert.deepEqual(r.map((v) => v.status).sort(), [200, 409])
    assert.equal((await one(`SELECT sum(amount)::int n FROM check_ledger WHERE booking_id=$1 AND kind='payout'`, [x.id]))!.n, 0)
    assert.equal((await due(e)).jobs[0].state, 'ready')
    assert.equal((await mine(e)).history[0].reverse_reason, 'Bị trả lại')
    assert.equal(await told(e, 'check_payout_reversed'), 1)
    assert.equal((await pay(e, { bank_ref: ref })).net, 675_000)
  })
  it('차감이 지급액보다 크면 0원으로 등록하고 나머지는 다음으로 넘어간다', async () => {
    const e = await pro(); await done(e)
    const debit = (b: any) => adm.post(`/admin/check/experts/${e.expertId}/debit`, b)
    err(await debit({ amount: -1, reason: 'Sửa lại', sent: false }), 409, 'debit_exceeds')
    await debit({ amount: 800_000, reason: 'Trả thừa lần trước', sent: false })
    assert.equal(await told(e, 'check_debit_added'), 1)
    err(await send(e, await form(e, { bank_ref: 'X-1' })), 400, 'invalid_input') // 보내지 않은 돈에는 거래번호가 없다
    const { id, net } = await pay(e, { bank_ref: '' })
    assert.equal(net, 0)
    assert.equal((await mine(e)).debit, 125_000)
    await debit({ amount: -25_000, reason: 'Giảm bớt', sent: false })
    await done(e)
    assert.equal((await pay(e)).net, 575_000)
    assert.equal((await mine(e)).debit, 0)
    await adm.ok('POST', `/admin/check/payouts/${id}/reverse`, { reason: 'Kiểm tra lại', returned: true })
    assert.equal((await mine(e)).debit, 675_000, '되돌린 묶음의 차감도 돌아온다')
  })
  it('지급 기록은 데이터베이스에서도 고치거나 지울 수 없고 두 번 넣을 수 없다', async () => {
    const e = await pro(), x = await done(e), { id } = await pay(e)
    await assert.rejects(q('UPDATE check_payouts SET gross=1 WHERE id=$1', [id]), /immutable/)
    await assert.rejects(q('DELETE FROM check_payouts WHERE id=$1', [id]), /immutable/)
    await assert.rejects(q('UPDATE check_payout_items SET amount=1 WHERE payout_id=$1', [id]), /immutable/)
    await assert.rejects(q('INSERT INTO check_payout_items (payout_id,booking_id,amount,kept) VALUES ($1,$2,1,1)', [id, x.id]), /duplicate|unique/)
    await adm.ok('POST', `/admin/check/experts/${e.expertId}/debit`, { amount: 1000, reason: 'Trả thừa', sent: false })
    await assert.rejects(q('UPDATE check_debits SET amount=1'), /immutable/)
  })
})

describe('볼 수 있는 사람', () => {
  it('고객과 다른 전문가는 지급 내역을 보지 못한다', async () => {
    const e = await pro(), other = await pro(), x = await done(e)
    await adm.ok('POST', `/admin/check/bookings/${x.id}/pay`, { amount: 500_000, reason: 'Lý do riêng' })
    await pay(e)
    assert.deepEqual([(await mine(other)).history, (await mine(other)).waiting], [[], []])
    assert.ok(!(await other.get(`/check/pro/payouts.csv?month=${new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)}`)).text.includes((await row(x.id)).code))
    const r = await x.c.get(`/check/bookings/${x.id}`)
    assert.equal(r.status, 200)
    for (const s of ['Lý do riêng', 'pay_override', 'payout', BANK.account]) assert.ok(!r.text.includes(s), s)
    err(await x.c.get('/check/pro/payouts'), 404, 'no_expert')
    for (const u of ['/admin/check/payouts', `/admin/check/payouts/${e.expertId}`, '/admin/check/payouts/history', '/admin/check/money', '/admin/check/money.csv']) assert.equal((await e.get(u)).status, 403, u)
    assert.ok(!(await x.c.get(`/check/experts/${e.expertId}`)).text.includes(BANK.account))
  })
})

describe('목록과 돈 맞추기', () => {
  it('정산일이 지난 전문가가 할 일과 목록에 나온다', async () => {
    const e = await pro(), n = (await adm.ok('GET', '/admin/check/todo')).payouts
    await done(e, "now()-interval '7 days'")
    assert.equal((await adm.ok('GET', '/admin/check/todo')).payouts, n + 1)
    const r = (await adm.ok('GET', '/admin/check/payouts')).experts.find((v: any) => v.id === e.expertId)
    assert.deepEqual([r.due, r.count, r.total, r.bank], [true, 1, 675_000, 'ok'])
    await pay(e)
    assert.equal((await adm.ok('GET', '/admin/check/todo')).payouts, n)
  })
  it('전문가에게 다음 정산일과 예정 금액을 알려 준다', async () => {
    const e = await pro(); await done(e, "now()-interval '7 days'"); await done(e, "now()+interval '30 days'")
    await adm.ok('POST', `/admin/check/experts/${e.expertId}/debit`, { amount: 75_000, reason: 'Trả thừa', sent: false })
    const m = await mine(e)
    assert.equal(new Date(m.next.date + 'T00:00:00Z').getUTCDay(), 2)
    assert.equal(m.next.amount, 600_000)
    assert.deepEqual(m.waiting.map((j: any) => j.state).sort(), ['ready', 'window'])
  })
  it('월별 합계가 장부와 맞고, 나눈 몫의 합이 은행에 있어야 할 돈과 같다', async () => {
    const e = await pro(), { code } = await row((await done(e)).id); await paid(e)
    const { id } = await pay(e, { deduction: 50_000, deduction_reason: 'Thuế' })
    await adm.ok('POST', `/admin/check/payouts/${id}/reverse`, { reason: 'Thử lại', returned: true })
    await pay(e, { deduction: 60_000, deduction_reason: 'Thuế' })
    await q(`UPDATE check_bookings SET is_test=true WHERE id=$1`, [(await paid(await pro())).id])
    const month = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)
    const m = await adm.ok('GET', `/admin/check/money?month=${month}`)
    const sum = async (k: string) => (await one(`SELECT coalesce(sum(l.amount),0)::bigint n FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id WHERE l.kind=$1 AND NOT b.is_test`, [k]))!.n
    const [received, refunded, gross] = [await sum('payment'), await sum('refund'), await sum('payout')]
    assert.deepEqual([m.opening, m.received, m.refunded], [0, received, refunded])
    assert.equal(m.paid + m.deducted + m.offset, gross)
    assert.equal(m.closing, received - refunded - m.paid)
    assert.equal(m.now.balance, m.closing)
    assert.equal(m.now.refunds + m.now.experts + m.now.working + m.now.mobiro, m.now.balance)
    const csv = (await adm.get(`/admin/check/money.csv?month=${month}`)).text.trim().split('\n').slice(1).map((l) => l.split(','))
    assert.equal(csv.reduce((n, l) => n + Number(l[5]), 0), m.closing - m.opening)
    assert.ok(csv.some((l) => l.includes(code)))
    const next = await adm.ok('GET', `/admin/check/money?month=2099-01`)
    assert.deepEqual([next.opening, next.received, next.closing], [m.closing, 0, m.closing])
    assert.equal((await adm.get('/admin/check/money?month=2027-13')).status, 400)
  })
  it('시험용 예약은 따로 본다', async () => {
    const t = await adm.ok('GET', '/admin/check/money?test=1')
    assert.equal(t.now.balance, 900_000 * Number((await one('SELECT count(*) n FROM check_bookings WHERE is_test'))!.n))
  })
})

describe('입금·매출', () => {
  it('수납은 등록한 날, 매출은 끝난 날로 세고 진행 중인 예약은 매출에 넣지 않는다', async () => {
    const at = (d: string) => adm.ok('GET', `/admin/check/sales?from=${d}&to=${d}`), today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)
    const was = await at(today), old = await at('2026-01-15'), e = await pro(), x = await done(e), y = await paid(e)
    await q(`INSERT INTO check_booking_events (booking_id,to_status,actor_role,at) VALUES ($1,'completed','expert','2026-01-15T03:00:00Z'),($1,'completed','admin',now())`, [x.id]) // 처음 끝난 때를 쓴다
    const now = await at(today), then = await at('2026-01-15')
    assert.deepEqual([now.sum.received - was.sum.received, now.sum.sales - was.sum.sales], [1_800_000, 0])
    assert.deepEqual(['jobs', 'sales', 'expert', 'mobiro', 'received'].map((k) => then.sum[k] - old.sum[k]), [1, 900_000, 675_000, 225_000, 0])
    assert.deepEqual([now.unit, now.entries[0].booking_id, now.entries[0].amount], ['day', y.id, 900_000]); assert.ok(now.entries[0].to_account)
    await adm.ok('POST', `/admin/check/bookings/${y.id}/cancel`, { reason: 'Khách bận', refund: 800_000 }) // 돌려주지 않는 100.000₫만 매출
    const off = await at(today); assert.equal(off.sum.sales - now.sum.sales, 100_000)
    await adm.ok('POST', `/admin/check/bookings/${y.id}/refund`, { amount: 800_000, bank_ref: key() })
    const back = await at(today); assert.deepEqual([back.sum.refunded - off.sum.refunded, back.sum.sales, back.entries[0].amount], [800_000, off.sum.sales, -800_000])
    assert.equal(back.sum.received - back.sum.refunded, back.rows.reduce((n: number, r: any) => n + r.received - r.refunded, 0))
  })
  it('기다리는 입금의 건수와 모자란 금액, 달마다 묶기, CSV, 권한', async () => {
    const was = (await adm.ok('GET', '/admin/check/sales')).wait, e = await pro()
    const x = await checkBooking(e, 'accepted', { contract: false, expected_total: 900_000, date: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10) })
    await adm.ok('POST', `/admin/check/bookings/${x.id}/payment`, { amount: 300_000, bank_ref: key() })
    const w1 = (await adm.ok('GET', '/admin/check/sales')).wait; assert.deepEqual([w1.waiting - was.waiting, w1.waiting_due - was.waiting_due], [1, 600_000])
    await x.c.ok('POST', `/check/bookings/${x.id}/transfer-reported`)
    const w2 = (await adm.ok('GET', '/admin/check/sales')).wait; assert.deepEqual([w2.waiting - was.waiting, w2.reported - was.reported, w2.reported_due - was.reported_due], [0, 1, 600_000])
    const year = await adm.ok('GET', '/admin/check/sales?from=2026-01-01&to=2099-12-31'); assert.equal(year.unit, 'month'); assert.ok(year.rows.every((r: any) => r.date.length === 7))
    const lines = (await adm.get('/admin/check/sales.csv?from=2026-01-01&to=2099-12-31')).text.trim().split('\n').slice(1); assert.ok(lines.length >= year.entries.length)
    assert.equal((await adm.get('/admin/check/sales.csv?view=days')).status, 200)
    for (const u of ['/admin/check/sales', '/admin/check/sales.csv']) assert.equal((await e.get(u)).status, 403, u)
    assert.equal((await adm.get('/admin/check/sales?from=2026-02-01&to=2026-01-01')).status, 400)
  })
})

describe('되받지 못한 돈', () => {
  /** 은행 잔액을 따로 계산해 장부와 비교한다 */
  const books = async () => (await adm.ok('GET', '/admin/check/money')).now
  const adds = (n: any) => assert.equal(n.refunds + n.experts + n.working + n.mobiro + n.owing, n.balance)
  it('되돌릴 때 돈이 돌아오지 않았다고 하면 바로 차감이 되고, 장부가 은행과 계속 맞는다', async () => {
    const e = await pro(), x = await paid(e), at = `/admin/check/bookings/${x.id}`
    await q(`UPDATE check_bookings SET slot_start=now()-interval '1 hour', slot_end=now()+interval '1 hour' WHERE id=$1`, [x.id])
    await adm.ok('POST', `${at}/cancel`, { refund: 0, reason: 'Khách hủy muộn' })
    let bank = (await books()).balance
    const ref = key(), { id } = await pay(e, { bank_ref: ref }); bank -= 675_000
    const undo = (b: any) => adm.post(`/admin/check/payouts/${id}/reverse`, { reason: 'Hoàn thêm cho khách', ...b })
    err(await undo({}), 400, 'invalid_input')
    assert.equal((await undo({ returned: false })).status, 200)
    let n = await books(); adds(n); assert.equal(n.balance, bank)
    assert.equal(n.owing, -675_000)
    assert.equal((await mine(e)).debit, 675_000)
    await adm.ok('POST', `${at}/cancel`, { refund: 300_000, reason: 'Hoàn một phần' })
    await adm.ok('POST', `${at}/refund`, { amount: 300_000, bank_ref: key() }); bank -= 300_000
    assert.equal((await pay(e, { bank_ref: '' })).net, 0)
    n = await books(); adds(n); assert.equal(n.balance, bank)
    await done(e); bank += 900_000
    err(await send(e, await form(e, { bank_ref: ref })), 409, 'duplicate') // 실제로 나간 거래번호는 다시 쓸 수 없다
    assert.equal((await pay(e)).net, 450_000); bank -= 450_000
    n = await books(); adds(n); assert.deepEqual([n.balance, n.owing], [bank, 0])
  })
  it('이미 더 보낸 돈은 나간 돈으로, 전문가가 돌려준 돈은 들어온 돈으로 적는다', async () => {
    const e = await pro(), bank = (await books()).balance
    const debit = (b: any) => adm.post(`/admin/check/experts/${e.expertId}/debit`, { reason: 'Chuyển thừa', ...b })
    err(await debit({ amount: 200_000 }), 400, 'invalid_input')
    const before = await books()
    assert.equal((await debit({ amount: 200_000, sent: true })).status, 200)
    let n = await books(); adds(n); assert.deepEqual([n.balance, n.owing - before.owing], [bank - 200_000, -200_000])
    await debit({ amount: -50_000, sent: true }) // 돌려받음
    n = await books(); adds(n); assert.deepEqual([n.balance, n.owing - before.owing], [bank - 150_000, -150_000])
    await debit({ amount: -150_000, sent: false }) // 받지 않기로 함
    n = await books(); adds(n); assert.deepEqual([n.balance, n.owing - before.owing, n.mobiro - before.mobiro], [bank - 150_000, 0, -150_000])
  })
})
describe('화면과 실제 금액', () => {
  it('문제 제기 결정에서 금액을 따로 정하지 않으면 전에 정한 금액도 규칙대로 돌아간다', async () => {
    const e = await pro(), x = await done(e, "now()+interval '1 day'")
    await adm.ok('POST', `/admin/check/bookings/${x.id}/pay`, { amount: 300_000, reason: 'Tạm giảm' })
    await x.c.ok('POST', `/check/bookings/${x.id}/dispute`, { reason: 'Khác với báo cáo', photos: [] })
    const body = { outcome: 'keep', refund: 0, pay: null, note: 'Giữ nguyên' }
    err(await (await admin()).post(`/admin/check/bookings/${x.id}/resolve`, body), 403, 'elevation_required')
    await adm.ok('POST', `/admin/check/bookings/${x.id}/resolve`, body)
    assert.deepEqual((await due(e)).jobs.map((j: any) => [j.amount, j.custom]), [[675_000, false]])
  })
  it('받을 돈이 없는 예약은 전문가에게 0으로 알려 준다', async () => {
    const e = await pro(), off = await paid(e), zero = await done(e), test = await done(e)
    const pay = async (id: string) => { const { pay: p } = await e.ok('GET', `/check/pro/bookings/${id}`); return p && [p.state, p.amount] }
    assert.equal(await pay(off.id), null, '끝나지 않은 예약')
    await e.ok('POST', `/check/pro/bookings/${off.id}/cancel`, { reason: 'Bận' })
    await adm.ok('POST', `/admin/check/bookings/${zero.id}/pay`, { amount: 0, reason: 'Không trả' })
    await q('UPDATE check_bookings SET is_test=true WHERE id=$1', [test.id])
    assert.deepEqual([await pay(off.id), await pay(zero.id), await pay(test.id)], [['none', 0], ['none', 0], ['none', 0]])
  })
  it('지급액을 따로 정한 예약도 지급한 뒤에는 환불 금액을 바꿀 수 없다', async () => {
    const e = await pro(), x = await paid(e), at = `/admin/check/bookings/${x.id}`
    await q(`UPDATE check_bookings SET slot_start=now()-interval '1 hour', slot_end=now()+interval '1 hour' WHERE id=$1`, [x.id])
    await adm.ok('POST', `${at}/cancel`, { refund: 100_000, reason: 'Khách hủy' })
    await adm.ok('POST', `${at}/pay`, { amount: 300_000, reason: 'Thỏa thuận' })
    await pay(e)
    err(await adm.post(`${at}/cancel`, { refund: 600_000, reason: 'Hoàn thêm' }), 409, 'payout_locked')
    await adm.ok('POST', `${at}/refund`, { amount: 100_000, bank_ref: key() })
  })
})
