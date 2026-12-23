import { canMove, OCCUPYING, type Actor, type Status } from '../shared/status.ts'
import { addDays, fail, localDate, localToUtc, must, notify, notifyShop, one, q, settings, track, type Db, type Row } from './core.ts'

export type User = Row & { id: string; role: string; is_test: boolean }

/** 이 거래에 적용될 수 있는 유효 정책 전체(업체+카테고리 > 업체 > 카테고리 > 기본 순으로 구체적) */
export async function resolveTiers(db: Db, country: string, shopId: string, categoryId: number) {
  return q(
    `SELECT id AS policy_id, min_amount, rate, (shop_id IS NOT NULL)::int*2 + (category_id IS NOT NULL)::int AS level FROM commission_policies
     WHERE ended_at IS NULL AND country=$1 AND (shop_id IS NULL OR shop_id=$2) AND (category_id IS NULL OR category_id=$3)`,
    [country, shopId, categoryId], db)
}
/** 금액 구간을 만족하는 정책 중 가장 구체적인 것, 같은 단계면 가장 높은 구간 */
export function pickTier(tiers: Row[], amount: number) {
  return tiers.filter((t) => amount >= t.min_amount).sort((a, b) => b.level - a.level || b.min_amount - a.min_amount)[0] ?? { policy_id: null, rate: 0 }
}
export function commissionBase(paid: number, discount: number, s: Row) {
  const gross = paid === 0 ? 0 : paid + (s.commission_on_discount ? discount : 0) // 무료 거래는 수수료 0
  return Math.round(gross / (1 + Number(s.commission_tax_percent) / 100))
}

export const lockBooking = async (db: Db, id: string) => must(await one('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [id], db))

/** 모든 상태 변경은 이 함수를 거친다. 호출자는 예약 행을 잠근 상태여야 한다. */
export async function move(db: Db, b: Row, to: Status, actor: Actor, user: User | null, set: Row = {}, note = '') {
  if (!canMove(b.status, to, actor)) fail(409, 'invalid_transition')
  const from = b.status
  const stamp: Partial<Record<Status, string>> = { confirmed: 'confirmed_at', checked_in: 'checked_in_at', completed: 'completed_at', paid: 'paid_at', closed: 'closed_at' }
  const patch: Row = { ...set, status: to }
  if (stamp[to]) patch[stamp[to]!] = new Date()
  // 확정 시점의 수수료 정책을 고정: 이후 정책을 바꿔도 이 거래에는 영향이 없다
  if (to === 'confirmed') {
    const shop = must(await one('SELECT country FROM shops WHERE id=$1', [b.shop_id], db))
    patch.commission_tiers = JSON.stringify(await resolveTiers(db, shop.country, b.shop_id, b.category_id))
  }
  const keys = Object.keys(patch)
  const next = must(await one(`UPDATE bookings SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`, [b.id, ...keys.map((k) => patch[k])], db))
  await db.query('INSERT INTO booking_events (booking_id,from_status,to_status,actor_id,actor_role,note) VALUES ($1,$2,$3,$4,$5,$6)', [b.id, from, to, user?.id ?? null, actor, note])
  await track(db, `booking_${to}`, { id: b.user_id, is_test: b.is_test }, b.id, { kind: b.kind })
  if (to === 'closed') await closeTrade(db, next)
  if (to === 'cancelled') await db.query(`UPDATE commissions SET status='waived', admin_note='booking cancelled' WHERE booking_id=$1 AND status<>'paid'`, [b.id])
  if (to === 'disputed') await db.query(`UPDATE commissions SET status='disputed' WHERE booking_id=$1 AND status='due'`, [b.id])
  const p = { code: b.code }
  if (actor !== 'customer') await notify(db, b.user_id, `booking_${to}`, p, `/bookings/${b.id}`)
  if (actor !== 'shop' && ['cancelled', 'closed', 'disputed'].includes(to)) await notifyShop(db, b.shop_id, `shop_booking_${to}`, p, `/bookings/${b.id}`)
  return next
}

async function closeTrade(db: Db, b: Row) {
  const s = await settings(db)
  const shop = must(await one('SELECT s.name, c.timezone FROM shops s JOIN countries c ON c.code=s.country WHERE s.id=$1', [b.shop_id], db))
  const today = localDate(new Date(), shop.timezone)
  const base = commissionBase(b.price_final, b.discount, s)
  const tier = pickTier(b.commission_tiers ?? [], base)
  const amount = Math.round((base * tier.rate) / 100)
  // 이의 해결로 다시 완료되는 경우에도 거래당 수수료는 한 건. 이미 납부된 건은 건드리지 않는다
  await db.query(
    `INSERT INTO commissions (booking_id,shop_id,base,rate,amount,policy_id,due_date,status) VALUES ($1,$2,$3,$4::numeric,$5::bigint,$6,$7,CASE WHEN $5::bigint=0 THEN 'waived' ELSE 'due' END)
     ON CONFLICT (booking_id) DO UPDATE SET base=EXCLUDED.base, rate=EXCLUDED.rate, amount=EXCLUDED.amount, status=EXCLUDED.status WHERE commissions.status<>'paid'`,
    [b.id, b.shop_id, base, tier.rate, amount, tier.policy_id, addDays(today, Number(s.commission_due_days))])
  const v = must(await one('SELECT mileage FROM vehicles WHERE id=$1', [b.vehicle_id], db))
  await db.query(
    `INSERT INTO maintenance_records (vehicle_id,booking_id,category_id,date,mileage,cost,shop_name,note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (booking_id) DO UPDATE SET cost=EXCLUDED.cost`,
    [b.vehicle_id, b.id, b.category_id, localDate(b.completed_at ?? new Date(), shop.timezone), Math.max(v.mileage, b.vehicle.mileage ?? 0), b.price_final, shop.name, b.code])
  await db.query('UPDATE vehicles SET last_service_date=$2 WHERE id=$1', [b.vehicle_id, today])
  if (!(await one('SELECT 1 FROM reviews WHERE booking_id=$1', [b.id], db))) await notify(db, b.user_id, 'review_request', { code: b.code }, `/bookings/${b.id}`, `review:${b.id}`)
}

type Shop = Row
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

export async function daySlots(db: Db, shop: Shop, tz: string, date: string, duration: number, excludeBooking: string | null = null) {
  const hours = shop.hours[new Date(date + 'T00:00:00Z').getUTCDay()]
  if (!hours || shop.closed_dates.includes(date)) return []
  const [open, close] = hours.map(minutes)
  const starts: number[] = []
  for (let m = open; m + Math.min(duration, close - open) <= close; m += shop.slot_minutes) starts.push(m)
  const taken = await q(`SELECT slot_start, slot_end FROM bookings WHERE shop_id=$1 AND status = ANY($2) AND slot_start < $4 AND slot_end > $3 AND ($5::uuid IS NULL OR id<>$5)`,
    [shop.id, OCCUPYING, localToUtc(date, '00:00', tz), localToUtc(addDays(date, 1), '00:00', tz), excludeBooking], db)
  return starts.map((m) => {
    const start = localToUtc(date, hhmm(m), tz)
    const end = new Date(start.getTime() + duration * 60e3)
    // 구간 안에서 동시에 겹치는 최대 대수
    const over = taken.filter((t) => t.slot_start < end && t.slot_end > start)
    const peak = Math.max(0, ...[start, ...over.map((t) => t.slot_start)].filter((p) => p >= start).map((p) => over.filter((t) => t.slot_start <= p && t.slot_end > p).length))
    return { time: hhmm(m), start, end, left: start.getTime() < Date.now() ? 0 : Math.max(0, shop.slot_capacity - peak) }
  })
}

/** 업체 단위 잠금 후 빈자리를 확인하므로 동시에 요청해도 정원을 넘지 않는다 */
export async function claimSlot(db: Db, shopId: string, date: string, time: string, duration: number) {
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [shopId])
  const shop = must(await one(`SELECT s.*, c.timezone, c.currency FROM shops s JOIN countries c ON c.code=s.country WHERE s.id=$1 AND s.status='approved'`, [shopId], db), 'shop_unavailable')
  if (shop.restricted) fail(409, 'shop_unavailable')
  const today = localDate(new Date(), shop.timezone)
  if (date < today || date > addDays(today, 60)) fail(400, 'slot_unavailable')
  const slot = (await daySlots(db, shop, shop.timezone, date, duration)).find((s) => s.time === time)
  if (!slot || slot.left < 1) return fail(409, 'slot_unavailable')
  return { shop, slot }
}

export async function insertBooking(db: Db, user: User, d: Row) {
  const cols = Object.keys(d)
  const b = must(await one(`INSERT INTO bookings (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, cols.map((c) => d[c]), db))
  await db.query(`INSERT INTO booking_events (booking_id,to_status,actor_id,actor_role) VALUES ($1,'requested',$2,'customer')`, [b.id, user.id])
  await track(db, 'booking_requested', user, b.id, { kind: b.kind })
  await notify(db, user.id, 'booking_requested', { code: b.code }, `/bookings/${b.id}`)
  await notifyShop(db, b.shop_id, b.kind === 'quote' ? 'shop_bid_selected' : 'shop_booking_requested', { code: b.code }, `/bookings/${b.id}`)
  return b
}
export const vehicleSnapshot = (v: Row) => ({ make: v.make, model: v.model, trim: v.trim, year: v.year, fuel: v.fuel, mileage: v.mileage })
