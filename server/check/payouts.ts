import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { BANKS } from '../../shared/banks.ts'
import { CHECK_TZ, expertShare, payday, payFor } from '../../shared/check.ts'
import { addDays, audit, csv, fail, localDate, localToUtc, must, notify, one, pool, q, settings, tx, type Db, type Row } from '../core.ts'
import { idOf, money, need, needElevated, sendCsv, span, text, uuid, inSpan } from '../http.ts'
import { expertUser, lockCheck, moneyOf } from './bookings.ts'
import { expertOf } from './expert.ts'

const A = ['admin', 'super_admin']
const ENDED = ['completed', 'cancelled', 'no_show', 'disputed']
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const thisMonth = () => localDate(new Date(), CHECK_TZ).slice(0, 7)
const monthStart = (m: string) => localToUtc(m + '-01', '00:00', CHECK_TZ)
const nextMonth = (m: string) => addDays(m + '-28', 4).slice(0, 7)

/* ── 금액과 때 ── */
/** 예약에 남은 돈: 받은 돈에서 돌려준 돈과 돌려줄 돈을 뺀 것. 예약 금액을 넘는 돈은 payFor가 뺀다 */
const keptOf = (b: Row) => b.paid - b.refunded - b.refund_due
const within = (b: Row) => Math.max(0, Math.min(keptOf(b), b.total))
/** 취소되었거나 검수하지 못한 예약은 출장비를 자동으로 넣지 않고, 담당자가 적은 금액(travel_pay)을 남은 돈과 관계없이 더한다 */
const byHand = (b: Row) => ['cancelled', 'no_show'].includes(b.status)
const amountOf = (b: Row): number => byHand(b) && b.pay_override == null ? payFor({ share: expertShare({ inspection: b.price_inspection, contract: b.price_contract, travel: 0, rate: b.commission_rate }), total: b.total, kept: keptOf(b), override: null }) + (b.travel_pay ?? 0) : payFor({ share: expertShare({ inspection: b.price_inspection, contract: b.price_contract, travel: b.travel_fee, rate: b.commission_rate }), total: b.total, kept: keptOf(b), override: b.pay_override })
const JOBS = `SELECT b.id,b.code,b.status,b.vehicle,b.slot_start,b.expert_id,b.is_test=e.is_test AS payable,b.total,b.price_inspection,b.price_contract,b.travel_fee,b.commission_rate,b.refund_due,b.pay_override,b.pay_reason,b.travel_pay,
    m.paid,m.refunded,i.dispute_until,i.revise_requested_at,d.resolved_at,(SELECT max(r.at) FROM check_reports r WHERE r.booking_id=b.id AND r.edition>1) AS revised_at,
    (SELECT max(v.at) FROM check_booking_events v WHERE v.booking_id=b.id) AS moved_at,x.payout_id,x.amount AS paid_out,x.kept AS paid_kept
  FROM check_bookings b JOIN check_experts e ON e.id=b.expert_id
    CROSS JOIN LATERAL (SELECT coalesce(sum(amount) FILTER (WHERE kind='payment'),0)::bigint AS paid, coalesce(sum(amount) FILTER (WHERE kind='refund'),0)::bigint AS refunded FROM check_ledger l WHERE l.booking_id=b.id) m
    LEFT JOIN check_inspections i ON i.booking_id=b.id LEFT JOIN check_disputes d ON d.booking_id=b.id LEFT JOIN check_payout_items x ON x.booking_id=b.id AND NOT x.released`

/** 지급 상태. ready_at은 지급할 수 있게 된(될) 때이고, 언제인지 모르면 비어 있다 */
function jobOf(b: Row, now = new Date()): Row {
  const at = b.status === 'completed' ? (b.resolved_at ?? b.dispute_until ?? b.slot_start) : (b.moved_at ?? b.slot_start)
  const ready = b.revised_at && b.status === 'completed' && b.revised_at > at ? b.revised_at : at
  const amount = b.paid_out ?? (b.payable ? amountOf(b) : 0)
  const state = b.payout_id ? 'paid' : !b.payable ? 'none' : b.status === 'disputed' ? 'disputed' : b.status === 'completed' && b.revise_requested_at ? 'revising' : amount === 0 ? 'none' : ready > now ? 'window' : 'ready'
  return { id: b.id, code: b.code, status: b.status, vehicle: b.vehicle, slot_start: b.slot_start, expert_id: b.expert_id, total: b.total, kept: within(b), state, amount, reason: b.pay_override == null && !(byHand(b) && b.travel_pay != null) ? '' : b.pay_reason, travel: byHand(b) && b.pay_override == null ? b.travel_pay : null, custom: b.pay_override != null, ready_at: ['disputed', 'revising', 'none'].includes(state) ? null : ready }
}
/** 아직 지급하지 않은 예약. 시험용 예약은 시험용 전문가에게만 해당한다 */
const unpaid = async (db: Db, expertId?: string): Promise<Row[]> =>
  (await q(`${JOBS} WHERE b.status=ANY($1) AND x.payout_id IS NULL AND b.is_test=e.is_test AND (m.paid-m.refunded-b.refund_due>0 OR b.travel_pay>0) AND ($2::uuid IS NULL OR b.expert_id=$2) ORDER BY b.slot_start`, [ENDED, expertId ?? null], db)).map((b) => jobOf(b)).filter((j) => j.amount > 0)
/** 예약 상세에 보여 주는 지급 상태. 끝나지 않은 예약이면 null */
export async function payOf(db: Db, id: string): Promise<Row | null> {
  const b = await one(`${JOBS} WHERE b.id=$1`, [id], db)
  if (!b || !ENDED.includes(b.status)) return null
  const j = jobOf(b), p = b.payout_id && await one('SELECT id,at,bank_ref FROM check_payouts WHERE id=$1', [b.payout_id], db)
  return { state: j.state, amount: j.amount, kept: j.kept, reason: j.reason, custom: j.custom, travel: j.travel, ...(byHand(b) ? { travel_fee: b.travel_fee } : {}), ready_at: j.ready_at, payday: j.state === 'window' || j.state === 'ready' ? payday(j.ready_at, (await settings(db)).check_payout_weekday) : null, payout: p || null }
}
/** 끝난 예약들의 지급 상태를 한꺼번에. 목록 카드에 쓴다 */
export async function paysOf(db: Db, ids: string[]): Promise<Map<string, Row>> {
  const rows = await q(`${JOBS} WHERE b.id=ANY($1) AND b.status=ANY($2)`, [ids, ENDED], db)
  return new Map(rows.map((b) => { const j = jobOf(b); return [b.id, { state: j.state, amount: j.amount }] }))
}
/** 이미 지급한 예약의 돈이 달라지면 막는다. 예약의 돈을 바꾸는 모든 길의 끝에서 부른다 */
export async function guardPaid(db: Db, id: string): Promise<void> {
  const b = must(await one(`${JOBS} WHERE b.id=$1`, [id], db))
  if (b.payout_id && (amountOf(b) !== b.paid_out || within(b) !== b.paid_kept)) fail(409, 'payout_locked')
}
/** 관리자가 지급액을 정한다. null이면 규칙대로 되돌린다. 호출자는 예약을 잠근 상태여야 한다 */
export async function setPay(db: Db, b: Row, amount: number | null, reason: string): Promise<void> {
  const { paid, refunded } = await moneyOf(db, b.id), { refund_due } = must(await one('SELECT refund_due FROM check_bookings WHERE id=$1', [b.id], db))
  if (amount != null && amount > Math.min(paid - refunded - refund_due, b.total)) fail(409, 'pay_exceeds')
  await db.query('UPDATE check_bookings SET pay_override=$2, pay_reason=CASE WHEN $2::bigint IS NULL AND travel_pay IS NOT NULL THEN pay_reason ELSE $3 END WHERE id=$1', [b.id, amount, amount == null ? '' : reason])
  await guardPaid(db, b.id)
}

/** 통계: 기간에 신청한 예약의 돈을 누구 몫인지로 나눈다. 돈 맞추기와 같은 계산이다 */
export async function splitBetween(from: Date, to: Date, test: boolean): Promise<Map<string, Row>> {
  const rows = await q(`${JOBS} WHERE b.is_test=$3 AND b.created_at>=$1 AND b.created_at<$2 AND m.paid<>0`, [from, to, test])
  return new Map(rows.map((b) => {
    const kept = keptOf(b), ended = ['completed', 'cancelled', 'no_show'].includes(b.status), pay = ended ? jobOf(b).amount : 0
    return [b.id, { paid: b.paid, refunded: b.refunded, refund_due: b.refund_due, expert_share: pay, mobiro_share: ended ? kept - pay : 0, working: ended ? 0 : kept }]
  }))
}

/** 현황: 기간에 끝난 예약마다 총 비용(돌려준 돈과 돌려줄 돈을 뺀 받은 돈)과 전문가 지급분, 지급 근거. 둘의 차이가 모비로 매출이다.
 *  출장비는 전액 지급분에 들어가며, 전액을 받고 규칙대로 지급하는 예약에만 따로 적는다. 시험 예약은 정산하지 않지만 나뉘는 금액은 보여 준다. 문제 확인 중인 예약은 결정된 뒤에 들어온다 */
export async function endedBetween(from: Date, to: Date, test: boolean, expert?: string): Promise<Row[]> {
  const rows = await q(`SELECT z.*,cu.name AS customer,eu.name AS expert,p.at AS paid_at,p.bank_ref FROM (${JOBS} WHERE b.is_test=$3 AND b.status IN ('completed','cancelled','no_show') AND m.paid<>0 AND ($4::uuid IS NULL OR b.expert_id=$4)) z
      JOIN check_bookings bk ON bk.id=z.id JOIN users cu ON cu.id=bk.user_id JOIN check_experts e ON e.id=z.expert_id JOIN users eu ON eu.id=e.user_id LEFT JOIN check_payouts p ON p.id=z.payout_id
    WHERE z.moved_at>=$1 AND z.moved_at<$2 ORDER BY z.moved_at DESC,z.code`, [from, to, test, expert ?? null])
  return rows.map((b) => {
    const cost = keptOf(b), pay = b.paid_out ?? amountOf(b), j = jobOf(b)
    return { id: b.id, code: b.code, status: b.status, vehicle: b.vehicle, customer: b.customer, expert_id: b.expert_id, expert: b.expert, at: b.moved_at, cost, pay, sales: cost - pay, travel: b.pay_override != null ? 0 : byHand(b) ? b.travel_pay ?? 0 : cost >= b.total ? b.travel_fee : 0, state: b.payout_id ? 'paid' : !b.payable ? 'test' : j.state, ready_at: j.ready_at, paid_at: b.paid_at, bank_ref: b.bank_ref ?? '' }
  }).filter((x) => x.cost || x.pay)
}

/* ── 전문가별 ── */
const bankState = (e: Row): string => (!e.bank_account ? 'none' : e.bank_confirmed_at ? 'ok' : e.bank_note ? 'rejected' : 'waiting')
const bankOf = (e: Row) => ({ bin: e.bank_bin, account: e.bank_account, holder: e.bank_holder, bank: BANKS[e.bank_bin] ?? null, state: bankState(e), note: e.bank_note })
const DEBIT = `((SELECT coalesce(sum(amount),0) FROM check_debits WHERE expert_id=e.id)-(SELECT coalesce(sum(offset_amount),0) FROM check_payouts WHERE expert_id=e.id AND reversed_at IS NULL))::bigint`
const debitOf = async (db: Db, id: string): Promise<number> => must(await one(`SELECT ${DEBIT} AS n FROM check_experts e WHERE id=$1`, [id], db)).n
const historyOf = (where: string, args: unknown[]) => q(`SELECT p.id,p.expert_id,p.gross,p.offset_amount,p.deduction,p.deduction_reason,p.net,p.bank,p.bank_ref,p.note,p.is_test,p.at,p.reversed_at,p.reverse_reason,p.unreturned,u.name AS expert,
    (SELECT json_agg(json_build_object('id',b.id,'code',b.code,'vehicle',b.vehicle,'slot_start',b.slot_start,'amount',i.amount) ORDER BY b.slot_start) FROM check_payout_items i JOIN check_bookings b ON b.id=i.booking_id WHERE i.payout_id=p.id) AS items
  FROM check_payouts p JOIN check_experts e ON e.id=p.expert_id JOIN users u ON u.id=e.user_id WHERE ${where} ORDER BY p.at DESC LIMIT 200`, args)
const lockExpert = async (db: Db, id: string) => must(await one('SELECT * FROM check_experts WHERE id=$1 FOR UPDATE', [id], db))
const isDue = (j: Row, weekday: number) => j.state === 'ready' && payday(j.ready_at, weekday) <= localDate(new Date(), CHECK_TZ)
/** 할 일 건수: 정산일이 지난 지급이 있는 전문가와, 보낼 돈이 있는데 확인하지 않은 계좌 */
export async function payoutTodo(): Promise<Row> {
  const w = (await settings()).check_payout_weekday as number, jobs = await unpaid(pool)
  // 계좌는 신청할 때 적어 두기만 한다. 보낼 돈이 생긴 전문가의 계좌만 확인할 일이 된다
  const accounts = must(await one(`SELECT count(*) AS n FROM check_experts WHERE id=ANY($1) AND bank_account IS NOT NULL AND bank_confirmed_at IS NULL AND bank_note=''`, [[...new Set(jobs.map((j) => j.expert_id))]])).n
  return { payouts: new Set(jobs.filter((j) => isDue(j, w)).map((j) => j.expert_id)).size, accounts }
}

export const bank = z.object({ bin: z.string().refine((v) => v in BANKS), account: z.string().regex(/^[0-9A-Za-z]{4,19}$/), holder: text(80, 2) })
const sameBank = (e: Row, b: z.infer<typeof bank>) => e.bank_bin === b.bin && e.bank_account === b.account && e.bank_holder === b.holder
/** 전문가가 적은 계좌를 저장한다. 신청하며 함께 적은 계좌는 바뀐 것이 아니라서 알리지 않는다 */
export async function saveBank(db: Db, userId: string, expertId: string, b: z.infer<typeof bank>, ip: string) {
  const e = await lockExpert(db, expertId)
  if (sameBank(e, b) && !e.bank_note) return
  await db.query(`UPDATE check_experts SET bank_bin=$2, bank_account=$3, bank_holder=$4, bank_confirmed_at=NULL, bank_note='' WHERE id=$1`, [e.id, b.bin, b.account, b.holder])
  if (e.approved_at) await notify(db, userId, 'check_bank_changed', { bank: BANKS[b.bin], last: b.account.slice(-4) }, '/pro/profile/bank')
  await audit(db, userId, 'check_expert.bank_changed', e.id, { before: e.bank_account?.slice(-4) ?? '', bank: b.bin, last: b.account.slice(-4) }, ip)
}
const reason = text(300, 2)
const vnd = (n: number) => n.toLocaleString('vi-VN') + '₫'

export default async function (app: FastifyInstance) {
  // 전문가
  app.get('/api/check/pro/payouts', async (req) => {
    const { expert: e } = await expertOf(req)
    const [jobs, debit, history, s] = [await unpaid(pool, e.id), await debitOf(pool, e.id), await historyOf('p.expert_id=$1', [e.id]), await settings()]
    const w = s.check_payout_weekday as number, waiting: Row[] = jobs.map(({ expert_id, kept, ...j }) => ({ ...j, payday: j.ready_at ? payday(j.ready_at, w) : null }))
    // 오늘이 정산일이라도 오늘 보낼 것이 없으면 다음 정산일을 알려 준다
    const today = localDate(new Date(), CHECK_TZ), by = (d: string) => waiting.filter((j) => j.payday && j.payday <= d).reduce((n, j) => n + j.amount, 0)
    const first = payday(new Date(Date.now() - 864e5), w), date = first === today && !by(today) ? addDays(today, 7) : first
    return { bank: bankOf(e), old_bank: e.bank_account ? '' : e.bank_info, next: { date, amount: Math.max(0, by(date) - debit) }, debit, waiting, history: history.map(({ expert_id, expert, note, is_test, ...p }) => p) }
  })
  app.get('/api/check/pro/payouts.csv', async (req, reply) => {
    const { expert: e } = await expertOf(req)
    const m = month.parse((req.query as any).month ?? thisMonth()), from = monthStart(m), to = monthStart(nextMonth(m))
    const rows: Row[] = []
    const add = (p: Row, at: Date, sign: 1 | -1) => {
      const line = (type: string, code: string, amount: number, note = '') => { if (amount) rows.push({ date: localDate(at, CHECK_TZ), bank_ref: p.bank_ref, booking: code, amount, type, note }) }
      for (const i of p.items) line(sign > 0 ? 'booking' : 'reversed', i.code, sign * i.amount)
      line('offset', '', -sign * p.offset_amount); line('deduction', '', -sign * p.deduction, p.deduction_reason)
    }
    for (const p of (await historyOf('p.expert_id=$1 AND (p.at>=$2 AND p.at<$3 OR p.reversed_at>=$2 AND p.reversed_at<$3)', [e.id, from, to])).reverse()) {
      if (p.at >= from && p.at < to) add(p, p.at, 1)
      if (p.reversed_at && p.reversed_at >= from && p.reversed_at < to) add(p, p.reversed_at, -1)
    }
    return sendCsv(reply, `payout-${m}`, csv(rows))
  })
  app.put('/api/check/pro/bank', async (req) => {
    const { u, expert } = await expertOf(req)
    const b = bank.parse(req.body)
    await tx((db) => saveBank(db, u.id, expert.id, b, req.ip))
    return { ok: true }
  })

  // 관리자
  app.get('/api/admin/check/payouts', async (req) => {
    need(req, ...A)
    const w = (await settings()).check_payout_weekday as number, by = new Map<string, Row[]>()
    for (const j of await unpaid(pool)) by.set(j.expert_id, [...(by.get(j.expert_id) ?? []), j])
    const rows = await q(`SELECT e.*,u.name,coalesce(u.phone,u.contact_phone) AS phone,${DEBIT} AS debit FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=ANY($1) OR ${DEBIT}>0`, [[...by.keys()]])
    const sum = (l: Row[]) => l.reduce((n, j) => n + j.amount, 0)
    return { weekday: w, today: localDate(new Date(), CHECK_TZ), experts: rows.map((e) => {
      const jobs = by.get(e.id) ?? [], ready = jobs.filter((j) => j.state === 'ready')
      return { id: e.id, name: e.name, phone: e.phone, status: e.status, is_test: e.is_test, bank: bankState(e), debit: e.debit, count: ready.length, total: sum(ready), waiting: jobs.length - ready.length, waiting_total: sum(jobs) - sum(ready), due: jobs.some((j) => isDue(j, w)) }
    }).sort((a, b) => Number(b.due) - Number(a.due) || b.total - a.total) }
  })
  app.get('/api/admin/check/payouts/history', async (req) => {
    need(req, ...A)
    const { q: s, ...f } = z.object({ q: text(80).default(''), ...span }).parse(req.query)
    return historyOf(`${inSpan('p.at', 3, 4)} AND ($1='' OR u.name ILIKE $2 OR p.bank_ref ILIKE $2 OR EXISTS (SELECT 1 FROM check_payout_items i JOIN check_bookings b ON b.id=i.booking_id WHERE i.payout_id=p.id AND b.code ILIKE $2))`, [s, `%${s.replace(/[%_\\]/g, '\\$&')}%`, f.from, f.to])
  })
  app.get('/api/admin/check/payouts/:id', async (req) => {
    const u = need(req, ...A)
    const e = must(await one('SELECT e.*,u.name,coalesce(u.phone,u.contact_phone) AS phone FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1', [idOf(req)]))
    await audit(pool, u.id, 'pii.read_expert', e.id, { bank: true }, req.ip)
    return { expert: { id: e.id, name: e.name, phone: e.phone, status: e.status, is_test: e.is_test }, bank: bankOf(e), old_bank: e.bank_info, jobs: await unpaid(pool, e.id), debit: await debitOf(pool, e.id),
      debits: await q('SELECT d.amount,d.reason,d.sent,d.at,u.name AS actor FROM check_debits d LEFT JOIN users u ON u.id=d.created_by WHERE expert_id=$1 ORDER BY d.id DESC LIMIT 50', [e.id]), payouts: await historyOf('p.expert_id=$1', [e.id]) }
  })
  /** 지급 등록. 전문가와 예약을 잠근 뒤 다시 계산하고, 관리자가 본 값과 하나라도 다르면 등록하지 않는다 */
  app.post('/api/admin/check/payouts/:id', async (req) => {
    const u = needElevated(req, ...A)
    const x = bank.partial().extend({
      items: z.array(z.object({ id: uuid, amount: money })).min(1).max(500).refine((l) => new Set(l.map((i) => i.id)).size === l.length),
      offset: money, deduction: money, deduction_reason: text(300).default(''), bank_ref: text(80).default(''), note: text(300).default(''),
    }).parse(req.body)
    if (x.deduction && !x.deduction_reason) fail(400, 'reason_required')
    const gross = x.items.reduce((n, i) => n + i.amount, 0), net = gross - x.offset - x.deduction
    if (net < 0) fail(409, 'deduction_exceeds')
    if (net > 0 ? x.bank_ref.length < 3 : x.bank_ref !== '') fail(400, 'invalid_input')
    return tx(async (db) => {
      const e = await lockExpert(db, idOf(req))
      await db.query('SELECT 1 FROM check_bookings WHERE id=ANY($1) ORDER BY id FOR UPDATE', [x.items.map((i) => i.id)])
      const jobs = new Map((await unpaid(db, e.id)).filter((j) => j.state === 'ready').map((j) => [j.id, j]))
      if (x.items.some((i) => jobs.get(i.id)?.amount !== i.amount) || x.offset !== Math.min(gross, await debitOf(db, e.id))) fail(409, 'payout_changed')
      if (net > 0) {
        if (!e.bank_confirmed_at) fail(409, 'bank_unconfirmed')
        if (!sameBank(e, x as z.infer<typeof bank>)) fail(409, 'payout_changed')
      }
      const to = net > 0 ? { bin: e.bank_bin, bank: BANKS[e.bank_bin] ?? '', account: e.bank_account, holder: e.bank_holder } : {}
      const p = must(await one('INSERT INTO check_payouts (expert_id,gross,offset_amount,deduction,deduction_reason,bank,bank_ref,note,is_test,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,gross,offset_amount,deduction,net', [e.id, gross, x.offset, x.deduction, x.deduction_reason, to, x.bank_ref, x.note, e.is_test, u.id], db))
      for (const i of x.items) {
        const l = must(await one(`INSERT INTO check_ledger (booking_id,kind,amount,bank_ref,created_by) VALUES ($1,'payout',$2,$3,$4) RETURNING id`, [i.id, i.amount, x.bank_ref, u.id], db))
        await db.query('INSERT INTO check_payout_items (payout_id,booking_id,amount,kept,ledger_id) VALUES ($1,$2,$3,$4,$5)', [p.id, i.id, i.amount, jobs.get(i.id)!.kept, l.id])
      }
      await notify(db, e.user_id, 'check_payout_paid', { amount: vnd(net) }, '/pro/payouts')
      await audit(db, u.id, 'check_payout.create', p.id, { expert: e.id, gross, offset: x.offset, deduction: x.deduction, net, bank_ref: x.bank_ref, items: x.items.length }, req.ip)
      return p
    })
  })
  app.post('/api/admin/check/payouts/:id/reverse', async (req) => {
    const u = needElevated(req, ...A)
    // returned: 보낸 돈이 은행으로 돌아왔거나 기록만 잘못됐다. false면 돈은 나간 채로 두고 같은 금액을 다음 지급에서 뺀다
    const x = z.object({ reason, returned: z.boolean() }).parse(req.body)
    await tx(async (db) => {
      const { expert_id } = must(await one('SELECT expert_id FROM check_payouts WHERE id=$1', [idOf(req)], db))
      const e = await lockExpert(db, expert_id)
      const p = must(await one('SELECT * FROM check_payouts WHERE id=$1 FOR UPDATE', [idOf(req)], db))
      if (p.reversed_at) fail(409, 'already_reversed')
      const items = await q('SELECT * FROM check_payout_items WHERE payout_id=$1', [p.id], db)
      await db.query('SELECT 1 FROM check_bookings WHERE id=ANY($1) ORDER BY id FOR UPDATE', [items.map((i) => i.booking_id)])
      for (const i of items) await db.query(`INSERT INTO check_ledger (booking_id,kind,amount,bank_ref,reverses_id,note,created_by) VALUES ($1,'payout',$2,$3,$4,$5,$6)`, [i.booking_id, -i.amount, p.bank_ref, i.ledger_id, x.reason, u.id])
      await db.query('UPDATE check_payout_items SET released=true WHERE payout_id=$1', [p.id])
      const lost = !x.returned && p.net > 0
      await db.query('UPDATE check_payouts SET reversed_at=now(), reversed_by=$2, reverse_reason=$3, unreturned=$4 WHERE id=$1', [p.id, u.id, x.reason, lost])
      if (lost) await db.query('INSERT INTO check_debits (expert_id,amount,reason,sent,created_by) VALUES ($1,$2,$3,false,$4)', [e.id, p.net, x.reason, u.id]) // 나간 돈은 지급 기록에 이미 있다
      await notify(db, e.user_id, lost ? 'check_payout_owed' : 'check_payout_reversed', { amount: vnd(p.net), note: x.reason }, '/pro/payouts')
      await audit(db, u.id, 'check_payout.reverse', p.id, { ...x, net: p.net, bank_ref: p.bank_ref }, req.ip)
    })
    return { ok: true }
  })
  app.post('/api/admin/check/experts/:id/bank-check', async (req) => {
    const u = needElevated(req, ...A)
    const { ok, note, ...b } = bank.extend({ ok: z.boolean(), note: text(300).default('') }).parse(req.body)
    if (!ok && !note) fail(400, 'reason_required')
    await tx(async (db) => {
      const e = await lockExpert(db, idOf(req))
      if (!sameBank(e, b)) fail(409, 'payout_changed') // 보고 있는 사이에 전문가가 바꿨다
      await db.query('UPDATE check_experts SET bank_confirmed_at=CASE WHEN $2 THEN now() END, bank_note=$3 WHERE id=$1', [e.id, ok, ok ? '' : note])
      await notify(db, e.user_id, ok ? 'check_bank_ok' : 'check_bank_rejected', { note }, '/pro/profile/bank')
      await audit(db, u.id, 'check_expert.bank_check', e.id, { ok, note, last: b.account.slice(-4) }, req.ip)
    })
    return { ok: true }
  })
  app.post('/api/admin/check/experts/:id/debit', async (req) => {
    const u = needElevated(req, ...A)
    const x = z.object({ amount: z.number().int().min(-100_000_000_000).max(100_000_000_000).refine((v) => v !== 0), reason, sent: z.boolean() }).parse(req.body)
    await tx(async (db) => {
      const e = await lockExpert(db, idOf(req))
      if (await debitOf(db, e.id) + x.amount < 0) fail(409, 'debit_exceeds')
      await db.query('INSERT INTO check_debits (expert_id,amount,reason,sent,created_by) VALUES ($1,$2,$3,$4,$5)', [e.id, x.amount, x.reason, x.sent, u.id])
      await notify(db, e.user_id, x.amount > 0 ? 'check_debit_added' : 'check_debit_reduced', { amount: vnd(Math.abs(x.amount)), note: x.reason }, '/pro/payouts')
      await audit(db, u.id, 'check_payout.debit', e.id, x, req.ip)
    })
    return { ok: true }
  })
  app.post('/api/admin/check/bookings/:id/pay', async (req) => {
    const u = needElevated(req, ...A)
    const x = z.object({ amount: money.nullable(), reason }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (!['completed', 'cancelled', 'no_show'].includes(b.status)) fail(409, 'invalid_transition')
      await setPay(db, b, x.amount, x.reason)
      await notify(db, await expertUser(db, b.expert_id), 'check_pay_changed', { code: b.code, note: x.reason }, `/pro/bookings/${b.id}`)
      await audit(db, u.id, 'check_booking.pay', b.id, { before: b.pay_override, ...x }, req.ip)
    })
    return { ok: true }
  })
  // 취소된 예약의 출장비. 총액을 따로 정해 두었으면 풀고 규칙대로 계산한 금액에 더한다
  app.post('/api/admin/check/bookings/:id/travel-pay', async (req) => {
    const u = needElevated(req, ...A)
    const x = z.object({ amount: money, reason }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (!byHand(b)) fail(409, 'invalid_transition')
      if (x.amount > b.travel_fee) fail(409, 'travel_exceeds')
      await db.query('UPDATE check_bookings SET travel_pay=$2, pay_override=NULL, pay_reason=$3 WHERE id=$1', [b.id, x.amount, x.reason])
      await guardPaid(db, b.id)
      await notify(db, await expertUser(db, b.expert_id), 'check_pay_changed', { code: b.code, note: x.reason }, `/pro/bookings/${b.id}`)
      await audit(db, u.id, 'check_booking.travel_pay', b.id, { before: b.travel_pay, ...x }, req.ip)
    })
    return { ok: true }
  })

  // 월별 돈 맞추기. 시험용은 test=1로 따로 본다
  const range = z.object({ month: month.optional(), test: z.enum(['0', '1']).default('0') })
  const FLOW = `SELECT l.at, l.kind, b.code, u.name AS expert, l.bank_ref, CASE WHEN l.kind='payment' THEN l.amount ELSE -l.amount END AS amount, 0::bigint AS deducted, 0::bigint AS offset_amount, l.id::text AS k
      FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id JOIN check_experts e ON e.id=b.expert_id JOIN users u ON u.id=e.user_id WHERE l.kind<>'payout' AND b.is_test=$1
    UNION ALL SELECT x.at, 'payout', '', u.name, p.bank_ref, CASE WHEN x.sign<0 AND p.unreturned THEN 0 ELSE -x.sign*p.net END, x.sign*p.deduction, x.sign*p.offset_amount, p.id::text
      FROM check_payouts p JOIN check_experts e ON e.id=p.expert_id JOIN users u ON u.id=e.user_id CROSS JOIN LATERAL (VALUES (p.at,1),(p.reversed_at,-1)) x(at,sign) WHERE x.at IS NOT NULL AND p.is_test=$1
    UNION ALL SELECT d.at, 'debit', '', u.name, '', -d.amount, 0, 0, d.id::text FROM check_debits d JOIN check_experts e ON e.id=d.expert_id JOIN users u ON u.id=e.user_id WHERE d.sent AND e.is_test=$1`
  app.get('/api/admin/check/money', async (req) => {
    need(req, ...A)
    const f = range.parse(req.query), m = f.month ?? thisMonth(), test = f.test === '1'
    const s = await one(`SELECT coalesce(sum(amount) FILTER (WHERE at<$2),0)::bigint AS opening, coalesce(sum(amount) FILTER (WHERE at>=$2 AND kind='payment'),0)::bigint AS received, coalesce(-sum(amount) FILTER (WHERE at>=$2 AND kind='refund'),0)::bigint AS refunded,
        coalesce(-sum(amount) FILTER (WHERE at>=$2 AND kind IN ('payout','debit')),0)::bigint AS paid, coalesce(sum(deducted) FILTER (WHERE at>=$2),0)::bigint AS deducted, coalesce(sum(offset_amount) FILTER (WHERE at>=$2),0)::bigint AS offset, coalesce(sum(amount),0)::bigint AS closing
      FROM (${FLOW}) f WHERE at<$3`, [test, monthStart(m), monthStart(nextMonth(m))])
    // 지금 은행에 있어야 할 돈을 누구 몫인지로 나눈다
    const now: Row = { refunds: 0, experts: 0, working: 0, mobiro: 0 }
    for (const b of await q(`${JOBS} WHERE b.is_test=$1 AND m.paid<>0`, [test])) {
      const kept = keptOf(b), pay = jobOf(b).amount
      now.refunds += b.refund_due
      if (!['completed', 'cancelled', 'no_show'].includes(b.status)) { now.working += kept; continue }
      if (!b.payout_id) now.experts += pay
      now.mobiro += kept - pay
    }
    const held = must(await one('SELECT coalesce(sum(offset_amount+deduction),0)::bigint AS n, coalesce(sum(deduction),0)::bigint AS deducted FROM check_payouts WHERE is_test=$1 AND reversed_at IS NULL', [test]))
    // 되받지 못한 돈은 남은 차감만큼 전문가에게 받을 돈이고, 받지 않기로 한 나머지는 모비로가 부담한다
    const out = must(await one(`SELECT coalesce(sum(x.lost),0)::bigint AS lost, coalesce(sum(LEAST(greatest(x.lost,0),x.debit)),0)::bigint AS owed FROM (SELECT ${DEBIT} AS debit,
        ((SELECT coalesce(sum(net),0) FROM check_payouts WHERE expert_id=e.id AND unreturned)+(SELECT coalesce(sum(amount),0) FROM check_debits WHERE expert_id=e.id AND sent))::bigint AS lost FROM check_experts e WHERE e.is_test=$1) x`, [test]))
    now.owing = -out.owed || 0
    now.mobiro += held.n - out.lost + out.owed
    now.deducted = held.deducted // 모비로 몫 안에 있지만 세금으로 낼 수 있는 돈
    now.balance = must(await one(`SELECT coalesce(sum(amount),0)::bigint AS n FROM (${FLOW}) f`, [test])).n
    return { month: m, ...s, now }
  })
  app.get('/api/admin/check/money.csv', async (req, reply) => {
    need(req, ...A)
    const f = range.parse(req.query), m = f.month ?? thisMonth()
    const rows = await q(`SELECT * FROM (${FLOW}) f WHERE at>=$2 AND at<$3 ORDER BY at, k`, [f.test === '1', monthStart(m), monthStart(nextMonth(m))])
    return sendCsv(reply, `check-money-${m}`, csv(rows.map((r) => ({ date: localDate(r.at, CHECK_TZ), kind: r.kind, booking: r.code, expert: r.expert, bank_ref: r.bank_ref, amount: r.amount, deducted: r.deducted, offset: r.offset_amount }))))
  })
}
