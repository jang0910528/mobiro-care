import { canBookToday, canMoveCheck, CHECK_GAP_HOURS, CHECK_HOURS, CHECK_LEAD_HOURS, CHECK_OCCUPYING, CHECK_OPEN_CONTACT, CHECK_TZ, expertShare, payBy, total, type CheckActor, type CheckStatus } from '../../shared/check.ts'
import type { User } from '../bookings.ts'
import { addDays, fail, localDate, localToUtc, must, notify, one, q, settings, track, type Db, type Row } from '../core.ts'

export type Quote = { class: string; inspection: number; contract: number; travel: number; total: number }
/** 지금 기준의 금액. 예약할 때 이 값을 예약에 고정한다 */
export async function quote(db: Db, p: { modelId: number; regionId: number; expertId: string; contract: boolean }): Promise<Quote> {
  const m = must(await one('SELECT m.class, c.price FROM check_models m JOIN check_classes c ON c.code=m.class WHERE m.id=$1 AND m.active', [p.modelId], db), 'model_not_found')
  if (m.price == null) fail(409, 'price_not_set')
  const r = must(await one('SELECT travel_fee FROM check_expert_regions WHERE expert_id=$1 AND region_id=$2', [p.expertId, p.regionId], db), 'region_not_served')
  const addon = p.contract ? (await settings(db)).check_contract_price ?? fail(400, 'contract_unavailable') : 0
  const x = { inspection: m.price, contract: addon as number, travel: r.travel_fee }
  return { class: m.class, ...x, total: total(x) }
}

const HOUR = 3600e3
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

export async function checkSlots(db: Db, expert: Row, date: string, now = new Date()): Promise<{ time: string; start: Date; end: Date; free: boolean }[]> {
  const today = localDate(now, CHECK_TZ)
  const hours = expert.hours[new Date(date + 'T00:00:00Z').getUTCDay()]
  if (!hours || expert.closed_dates.includes(date) || date < today || date > addDays(today, 60)) return []
  const [open, close] = hours.map(minutes)
  const taken = await q(`SELECT slot_start, slot_end FROM check_bookings WHERE expert_id=$1 AND status=ANY($2) AND slot_start < $4 AND slot_end > $3`,
    [expert.id, CHECK_OCCUPYING, new Date(localToUtc(date, '00:00', CHECK_TZ).getTime() - 24 * HOUR), new Date(localToUtc(date, '00:00', CHECK_TZ).getTime() + 48 * HOUR)], db)
  const closed = date === today && !canBookToday(now)
  const out = []
  for (let m = Math.ceil(open / 60) * 60; m + CHECK_HOURS * 60 <= close; m += 60) {
    const start = localToUtc(date, hhmm(m), CHECK_TZ), end = new Date(start.getTime() + CHECK_HOURS * HOUR), gap = CHECK_GAP_HOURS * HOUR
    const free = !closed && start.getTime() >= now.getTime() + CHECK_LEAD_HOURS * HOUR && !taken.some((t) => t.slot_start.getTime() < end.getTime() + gap && t.slot_end.getTime() + gap > start.getTime())
    out.push({ time: hhmm(m), start, end, free })
  }
  return out
}

export const lockCheck = async (db: Db, id: string) => must(await one('SELECT * FROM check_bookings WHERE id=$1 FOR UPDATE', [id], db))
export const expertUser = async (db: Db, expertId: string): Promise<string> => must(await one('SELECT user_id FROM check_experts WHERE id=$1', [expertId], db)).user_id

/** 상태를 바꾸는 유일한 경로. 호출자는 lockCheck로 예약 행을 잠근 상태여야 한다. */
export async function moveCheck(db: Db, b: Row, to: CheckStatus, actor: CheckActor, user: User | null, set: Row = {}, note = ''): Promise<Row> {
  if (!canMoveCheck(b.status, to, actor)) fail(409, 'invalid_transition')
  const now = new Date()
  const patch: Row = { ...set, status: to }
  if (to === 'accepted') Object.assign(patch, { accepted_at: now, pay_by: payBy(now, b.slot_start) })
  if (to === 'confirmed') patch.confirmed_at = now
  if (to === 'cancelled') Object.assign(patch, { cancelled_by: actor, cancel_reason: note })
  const keys = Object.keys(patch)
  const next = must(await one(`UPDATE check_bookings SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`, [b.id, ...keys.map((k) => patch[k])], db))
  await db.query('INSERT INTO check_booking_events (booking_id,from_status,to_status,actor_id,actor_role,note) VALUES ($1,$2,$3,$4,$5,$6)', [b.id, b.status, to, user?.id ?? null, actor, note])
  await track(db, `check_${to}`, { id: b.user_id, is_test: b.is_test }, b.id)
  if (actor !== 'customer') await notify(db, b.user_id, `check_booking_${to}`, { code: b.code }, `/bookings/${b.id}`)
  if (actor !== 'expert') await notify(db, await expertUser(db, b.expert_id), `check_pro_${to}`, { code: b.code }, `/pro/bookings/${b.id}`)
  return next
}

/** 누가 보느냐에 따라 공개 범위를 정하는 유일한 함수 */
export function viewFor(b: Row, role: 'customer' | 'expert' | 'admin'): Row {
  const { idempotency_key, user_phone, expert_phone, ...x } = b
  const open = CHECK_OPEN_CONTACT.includes(b.status)
  const share = expertShare({ inspection: b.price_inspection, contract: b.price_contract, travel: b.travel_fee, rate: b.commission_rate })
  if (role === 'admin') return { ...x, user_phone, expert_phone, share }
  if (role === 'customer') {
    const { commission_rate, ...mine } = x
    return { ...mine, expert_phone: open ? expert_phone : null }
  }
  const { refund_due, refund_account, transfer_reported_at, ...job } = x
  if (open) return { ...job, share, user_phone }
  const { address, lat, lng, seller_name, seller_phone, listing_url, notes, ...hidden } = job
  return { ...hidden, share, user_phone: null }
}
export const CHECK_ROW = `SELECT b.*, cu.name AS user_name, cu.phone AS user_phone, eu.name AS expert_name, eu.phone AS expert_phone, e.status AS expert_status, g.name_ko AS region_ko, g.name_vi AS region_vi
  FROM check_bookings b JOIN users cu ON cu.id=b.user_id JOIN check_experts e ON e.id=b.expert_id JOIN users eu ON eu.id=e.user_id JOIN regions g ON g.id=b.region_id`
export const checkEvents = (id: string) => q('SELECT from_status,to_status,actor_role,note,at FROM check_booking_events WHERE booking_id=$1 ORDER BY id', [id])
