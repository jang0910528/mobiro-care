import { CONFIRM_DAYS, canBookToday, canMoveCheck, CHECK_GAP_HOURS, CHECK_HOURS, CHECK_LEAD_HOURS, CHECK_OCCUPYING, CHECK_OPEN_CONTACT, CHECK_TZ, expertShare, payBy, refundAmount, total, type CheckActor, type CheckStatus } from '../../shared/check.ts'
import type { User } from '../bookings.ts'
import { addDays, fail, localDate, localToUtc, must, notify, one, q, settings, track, type Db, type Row } from '../core.ts'

/** 출장비는 한도까지만 보이고 붙는다. 한도를 내리면 이미 적어 둔 금액에도 새 예약부터 적용된다 */
export const travelFee = (t: string) => `LEAST(${t}.travel_fee,(SELECT (value#>>'{}')::bigint FROM settings WHERE key='check_travel_max'))`

/** 할인 중인지. 종료일을 적었으면 베트남 날짜로 그날까지다 */
export const PROMO = `(COALESCE((SELECT value='true'::jsonb FROM settings WHERE key='check_promo_on'),false) AND COALESCE((SELECT value#>>'{}' FROM settings WHERE key='check_promo_until'),'9999') >= to_char(now() AT TIME ZONE '${CHECK_TZ}','YYYY-MM-DD'))`
/** 지금 받는 검수비(price)와, 할인 중일 때만 함께 보일 정상가(regular) */
export const priceNow = (c: string) => `CASE WHEN ${PROMO} THEN ${c}.price ELSE COALESCE(${c}.regular_price,${c}.price) END AS price, CASE WHEN ${PROMO} AND ${c}.regular_price>${c}.price THEN ${c}.regular_price END AS regular`

export type Quote = { class: string; regular: number | null; inspection: number; contract: number; travel: number; total: number }
/** 지금 기준의 금액. 예약할 때 이 값을 예약에 고정한다 */
export async function quote(db: Db, p: { modelId: number; regionId: number; expertId: string; contract: boolean }): Promise<Quote> {
  const m = must(await one(`SELECT m.class, ${priceNow('c')} FROM check_models m JOIN check_classes c ON c.code=m.class WHERE m.id=$1 AND m.active`, [p.modelId], db), 'model_not_found')
  if (m.price == null) fail(409, 'price_not_set')
  const r = must(await one(`SELECT ${travelFee('r')} AS travel_fee FROM check_expert_regions r WHERE expert_id=$1 AND region_id=$2`, [p.expertId, p.regionId], db), 'region_not_served')
  const addon = p.contract ? (await settings(db)).check_contract_price ?? fail(400, 'contract_unavailable') : 0
  const x = { inspection: m.price, contract: addon as number, travel: r.travel_fee }
  return { class: m.class, regular: m.regular, ...x, total: total(x) }
}

const HOUR = 3600e3
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

type Slot = { time: string; start: Date; end: Date; free: boolean }
/** from부터 to까지의 시간에 걸릴 수 있는 예약 */
const takenOf = (db: Db, id: string, from: string, to: string) => q(`SELECT slot_start, slot_end FROM check_bookings WHERE expert_id=$1 AND status=ANY($2) AND slot_start < $4 AND slot_end > $3`,
  [id, CHECK_OCCUPYING, new Date(localToUtc(from, '00:00', CHECK_TZ).getTime() - 24 * HOUR), new Date(localToUtc(to, '00:00', CHECK_TZ).getTime() + 48 * HOUR)], db)
function slotsOf(expert: Row, date: string, taken: Row[], now: Date): Slot[] {
  const today = localDate(now, CHECK_TZ)
  const hours = expert.hours[new Date(date + 'T00:00:00Z').getUTCDay()]
  if (!hours || expert.closed_dates.includes(date) || date < today || date > addDays(today, 60)) return []
  const [open, close] = hours.map(minutes)
  const closed = date === today && !canBookToday(now)
  const out = []
  for (let m = Math.ceil(open / 60) * 60; m + CHECK_HOURS * 60 <= close; m += 60) {
    const start = localToUtc(date, hhmm(m), CHECK_TZ), end = new Date(start.getTime() + CHECK_HOURS * HOUR), gap = CHECK_GAP_HOURS * HOUR
    const free = !closed && start.getTime() >= now.getTime() + CHECK_LEAD_HOURS * HOUR && !taken.some((t) => t.slot_start.getTime() < end.getTime() + gap && t.slot_end.getTime() + gap > start.getTime())
    out.push({ time: hhmm(m), start, end, free })
  }
  return out
}
export const checkSlots = async (db: Db, expert: Row, date: string, now = new Date()) => slotsOf(expert, date, await takenOf(db, expert.id, date, date), now)
/** 오늘부터 60일 안에서 빈 시간이 있는 날. 달력에 쓴다 */
export async function checkDays(db: Db, expert: Row, now = new Date()): Promise<string[]> {
  const today = localDate(now, CHECK_TZ), taken = await takenOf(db, expert.id, today, addDays(today, 60))
  return Array.from({ length: 61 }, (_, i) => addDays(today, i)).filter((d) => slotsOf(expert, d, taken, now).some((x) => x.free))
}

export const lockCheck = async (db: Db, id: string) => must(await one('SELECT * FROM check_bookings WHERE id=$1 FOR UPDATE', [id], db))
export const expertUser = async (db: Db, expertId: string): Promise<string> => must(await one('SELECT user_id FROM check_experts WHERE id=$1', [expertId], db)).user_id

/** 상태를 바꾸는 유일한 경로. 호출자는 lockCheck로 예약 행을 잠근 상태여야 한다. */
export async function moveCheck(db: Db, b: Row, to: CheckStatus, actor: CheckActor, user: User | null, set: Row = {}, note = '', silent = false): Promise<Row> {
  if (!canMoveCheck(b.status, to, actor)) fail(409, 'invalid_transition')
  const now = new Date()
  const patch: Row = { ...set, status: to }
  if (to === 'accepted') Object.assign(patch, { accepted_at: now, pay_by: payBy(now, b.slot_start) })
  if (to === 'confirmed') Object.assign(patch, { confirmed_at: now, transfer_reported_at: null })
  if (to === 'cancelled') Object.assign(patch, { cancelled_by: actor, cancel_reason: note })
  const keys = Object.keys(patch)
  const next = must(await one(`UPDATE check_bookings SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`, [b.id, ...keys.map((k) => patch[k])], db))
  if (to === 'cancelled') await db.query('UPDATE check_inspections SET revising_at=NULL, revise_requested_at=NULL WHERE booking_id=$1', [b.id])
  await db.query('INSERT INTO check_booking_events (booking_id,from_status,to_status,actor_id,actor_role,note) VALUES ($1,$2,$3,$4,$5,$6)', [b.id, b.status, to, user?.id ?? null, actor, note])
  await track(db, `check_${to}`, { id: b.user_id, is_test: b.is_test }, b.id)
  if (silent) return next
  if (actor !== 'customer') await notify(db, b.user_id, `check_booking_${to}`, { code: b.code }, `/bookings/${b.id}`)
  if (actor !== 'expert') await notify(db, await expertUser(db, b.expert_id), `check_pro_${to}`, { code: b.code }, `/pro/bookings/${b.id}`)
  return next
}

/** 누가 보느냐에 따라 공개 범위를 정하는 유일한 함수 */
export function viewFor(b: Row, role: 'customer' | 'expert' | 'admin'): Row {
  const { idempotency_key, user_phone, expert_phone, ...x } = b
  // 분쟁 중에는 관리자가 연결하고, 발행 뒤 상담 기간이 지나면 연락처와 주소를 다시 닫는다
  const open = CHECK_OPEN_CONTACT.includes(b.status) && b.status !== 'disputed' && !(b.call_until && b.call_until < new Date())
  const share = expertShare({ inspection: b.price_inspection, contract: b.price_contract, travel: b.travel_fee, rate: b.commission_rate })
  if (role === 'admin') return { ...x, user_phone, expert_phone, share }
  if (role === 'customer') {
    const { commission_rate, pay_override, pay_reason, travel_pay, revising_at, revise_requested_at, revise_note, ...mine } = x
    return { ...mine, expert_phone: open ? expert_phone : null }
  }
  const { refund_due, refund_account, transfer_reported_at, refund_agreed, ...job } = x
  if (open) return { ...job, share, user_phone }
  const { address, lat, lng, seller_name, seller_phone, listing_url, notes, ...hidden } = job
  return { ...hidden, share, user_phone: null }
}
/** 문제 제기에 전문가가 답한 때: 답변을 남겼거나 새 판을 냈을 때. d는 check_disputes */
export const ANSWERED = `greatest(d.replied_at, (SELECT max(r.at) FROM check_reports r WHERE r.booking_id=d.booking_id AND r.edition>1 AND r.at>d.created_at))`
/** 문제 제기가 지금 누구를 기다리는지. 고객이 해결되지 않았다고 했거나 오래 멈춰 있으면 관리자 차례다 */
export const DISPUTE_STEP = `CASE WHEN d.unsolved_at IS NOT NULL OR coalesce(${ANSWERED},d.created_at)<now()-interval '${CONFIRM_DAYS} days' THEN 'admin' WHEN ${ANSWERED} IS NOT NULL THEN 'customer' ELSE 'expert' END`
export const CHECK_ROW = `SELECT b.*, cu.name AS user_name, coalesce(cu.phone,cu.contact_phone) AS user_phone, eu.name AS expert_name, (SELECT f.id FROM files f WHERE f.kind='expert_photo' AND f.ref_id=b.expert_id ORDER BY f.created_at DESC LIMIT 1) AS expert_photo, coalesce(eu.phone,eu.contact_phone) AS expert_phone, e.status AS expert_status, e.status='approved' AND eu.status='active' AS expert_live, g.name_ko AS region_ko, g.name_vi AS region_vi,
    i.started_at, i.finished_at, i.report_due, i.published_at, i.dispute_until, i.call_until, i.revising_at, i.revise_requested_at, i.revise_note, CASE WHEN i.published_at IS NOT NULL THEN (i.vehicle->>'year')::int END AS seen_year,
    CASE WHEN b.status='disputed' THEN ${DISPUTE_STEP} END AS dispute_step, b.status='disputed' AND ${ANSWERED} IS NOT NULL AS dispute_answered,
    EXISTS (SELECT 1 FROM check_reviews v WHERE v.booking_id=b.id) AS reviewed
  FROM check_bookings b JOIN users cu ON cu.id=b.user_id JOIN check_experts e ON e.id=b.expert_id JOIN users eu ON eu.id=e.user_id JOIN regions g ON g.id=b.region_id LEFT JOIN check_inspections i ON i.booking_id=b.id LEFT JOIN check_disputes d ON d.booking_id=b.id`
export const checkEvents = (id: string) => q('SELECT from_status,to_status,actor_role,note,at FROM check_booking_events WHERE booking_id=$1 ORDER BY id', [id])

/* ── 장부 ── */
export async function moneyOf(db: Db, id: string): Promise<{ paid: number; refunded: number }> {
  const rows = await q('SELECT kind, sum(amount)::bigint AS n FROM check_ledger WHERE booking_id=$1 GROUP BY kind', [id], db)
  const sum = (kind: string): number => rows.find((r) => r.kind === kind)?.n ?? 0
  return { paid: sum('payment'), refunded: sum('refund') }
}
/** 목록에서 입금 상태로 거를 때 쓰는 식. shared/check.ts의 payState와 같은 답을 낸다(시험으로 견준다) */
const paidOf = (kinds: string) => `(SELECT coalesce(sum(CASE l.kind WHEN 'refund' THEN -l.amount ELSE l.amount END),0) FROM check_ledger l WHERE l.booking_id=b.id AND l.kind IN (${kinds}))`
export const PAY_STATE = `CASE WHEN b.status='requested' THEN 'later'
  WHEN b.status IN ('cancelled','no_show') AND b.refund_due>0 THEN 'refund_due'
  WHEN b.status IN ('cancelled','no_show','accepted') AND b.transfer_reported_at IS NOT NULL THEN 'checking'
  WHEN b.status='accepted' THEN CASE WHEN ${paidOf("'payment','refund'")}>0 THEN 'part' ELSE 'before' END
  WHEN b.status NOT IN ('cancelled','no_show') THEN 'done'
  WHEN ${paidOf("'refund'")}<0 THEN 'refunded' WHEN ${paidOf("'payment','refund'")}>0 THEN 'done' ELSE 'none' END`
/** 받은 돈에서 돌려준 돈을 뺀 금액 */
export const netPaid = async (db: Db, id: string) => { const m = await moneyOf(db, id); return m.paid - m.refunded }

export async function addLedger(db: Db, b: Row, kind: 'payment' | 'refund', x: { amount: number; bank_ref: string; note: string; account?: string }, by: string) {
  const { id } = must(await one('INSERT INTO check_ledger (booking_id,kind,amount,bank_ref,note,created_by,account) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [b.id, kind, x.amount, x.bank_ref, x.note, by, x.account ?? ''], db))
  await db.query('INSERT INTO check_bank_refs VALUES ($1,$2,$3)', [kind, x.bank_ref, id]) // 같은 은행 거래면 409 duplicate
  return id as number
}
/** 지금 취소하면 돌려줄 금액. 초과 입금분은 언제나 돌려준다 */
export async function refundFor(db: Db, b: Row, by: CheckActor, now = new Date()): Promise<{ refund: number; fee: number }> {
  const paid = await netPaid(db, b.id)
  if (b.status !== 'confirmed') return { refund: paid, fee: 0 }
  const base = Math.min(paid, b.total)
  const dayBefore18 = localToUtc(addDays(localDate(b.slot_start, CHECK_TZ), -1), '18:00', CHECK_TZ)
  const refund = paid - base + refundAmount({ paid: base, paidAt: b.confirmed_at, slotStart: b.slot_start, dayBefore18, now, by, fee: b.cancel_fee })
  return { refund, fee: paid - refund }
}
/** 예약번호: 신청한 날짜(베트남)와 그날의 순번. 20270102-001. 예전 예약은 K로 시작하는 번호를 그대로 쓴다 */
export async function nextCode(db: Db): Promise<string> {
  const day = localDate(new Date(), CHECK_TZ).replaceAll('-', '')
  // 한꺼번에 들어온 신청은 줄을 세운다. 저장되지 않은 신청은 번호를 쓰지 않는다
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['check_code'])
  const last = await one(`SELECT max(split_part(code,'-',2)::int) AS n FROM check_bookings WHERE code ~ $1`, [`^${day}-[0-9]+$`], db)
  return `${day}-${String((last?.n ?? 0) + 1).padStart(3, '0')}`
}
/** 은행 이체 메모. 은행이 기호를 지우는 일이 있어 줄표 없이 쓴다 */
export const memoOf = (b: Row): string => b.code.replaceAll('-', '')
