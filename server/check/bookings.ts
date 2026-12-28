import { canBookToday, CHECK_GAP_HOURS, CHECK_HOURS, CHECK_LEAD_HOURS, CHECK_OCCUPYING, CHECK_TZ, total } from '../../shared/check.ts'
import { addDays, fail, localDate, localToUtc, must, one, q, settings, type Db, type Row } from '../core.ts'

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
