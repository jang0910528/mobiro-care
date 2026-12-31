// 입금·매출: 기간에 들어온 돈의 목록과, 그 기간에 끝난 예약의 매출
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { CHECK_TZ } from '../../shared/check.ts'
import { addDays, csv, localDate, localToUtc, must, one, q, type Row } from '../core.ts'
import { day, need, sendCsv } from '../http.ts'
import { salesOf } from './payouts.ts'

const A = ['admin', 'super_admin'], LIMIT = 300
const query = z.object({ from: day.optional(), to: day.optional(), test: z.enum(['0', '1']).default('0'), view: z.enum(['entries', 'days']).default('entries') }).refine((x) => !x.from || !x.to || x.from <= x.to)
const period = (x: z.infer<typeof query>) => {
  const to = x.to ?? localDate(new Date(), CHECK_TZ), from = x.from ?? to.slice(0, 7) + '-01'
  return { from: from <= to ? from : to, to, test: x.test === '1' }
}
type Period = ReturnType<typeof period>
const span = (p: Period) => [localToUtc(p.from, '00:00', CHECK_TZ), localToUtc(addDays(p.to, 1), '00:00', CHECK_TZ)] as const

/** 고객과 주고받은 돈. 정정은 반대 금액으로 함께 나온다. 환불은 나간 돈이라 음수로 바꾼다 */
const entries = (p: Period, limit: number | null) => q(`SELECT l.id,l.at,l.kind,l.reverses_id IS NOT NULL AS fix,CASE WHEN l.kind='payment' THEN l.amount ELSE -l.amount END AS amount,l.to_account,l.bank_ref,l.note,b.id AS booking_id,b.code,cu.name AS customer,a.name AS actor
  FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id JOIN users cu ON cu.id=b.user_id LEFT JOIN users a ON a.id=l.created_by
  WHERE l.kind<>'payout' AND b.is_test=$1 AND l.at>=$2 AND l.at<$3 ORDER BY l.id DESC LIMIT $4`, [p.test, ...span(p), limit])

const ZERO = { received: 0, refunded: 0, jobs: 0, sales: 0, expert: 0, mobiro: 0 }
/** 두 달까지는 날짜마다, 더 길면 달마다 묶는다. 움직임이 없는 때는 넣지 않는다 */
async function days(p: Period) {
  const unit = addDays(p.from, 62) >= p.to ? 'day' : 'month', cut = (at: Date) => localDate(at, CHECK_TZ).slice(0, unit === 'day' ? 10 : 7), by = new Map<string, typeof ZERO>()
  const at = (k: string) => by.get(k) ?? by.set(k, { ...ZERO }).get(k)!
  for (const l of await q(`SELECT l.at,l.kind,l.amount FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id WHERE l.kind<>'payout' AND b.is_test=$1 AND l.at>=$2 AND l.at<$3`, [p.test, ...span(p)])) at(cut(l.at))[l.kind === 'payment' ? 'received' : 'refunded'] += l.amount
  for (const s of await salesOf(...span(p), p.test)) { const d = at(cut(s.at)); d.jobs++; d.sales += s.sales; d.expert += s.expert; d.mobiro += s.sales - s.expert }
  const rows = [...by].map(([date, v]) => ({ date, ...v })).sort((a, b) => (a.date < b.date ? 1 : -1)), sum = { ...ZERO }
  for (const r of rows) for (const k of Object.keys(ZERO) as (keyof typeof ZERO)[]) sum[k] += r[k]
  return { unit, rows, sum }
}

export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/sales', async (req) => {
    need(req, ...A)
    const p = period(query.parse(req.query)), list = await entries(p, LIMIT + 1), d = await days(p)
    // 기간과 상관없이 지금 기다리는 입금
    const wait: Row = must(await one(`SELECT count(*) FILTER (WHERE b.transfer_reported_at IS NOT NULL) AS reported, coalesce(sum(x.due) FILTER (WHERE b.transfer_reported_at IS NOT NULL),0)::bigint AS reported_due,
        count(*) FILTER (WHERE b.transfer_reported_at IS NULL) AS waiting, coalesce(sum(x.due) FILTER (WHERE b.transfer_reported_at IS NULL),0)::bigint AS waiting_due
      FROM check_bookings b CROSS JOIN LATERAL (SELECT greatest(b.total-coalesce(sum(CASE l.kind WHEN 'payment' THEN l.amount ELSE -l.amount END),0),0)::bigint AS due FROM check_ledger l WHERE l.booking_id=b.id AND l.kind<>'payout') x
      WHERE b.is_test=$1 AND (b.status='accepted' OR b.transfer_reported_at IS NOT NULL)`, [p.test]))
    return { from: p.from, to: p.to, wait, ...d, entries: list.slice(0, LIMIT), more: list.length > LIMIT }
  })
  app.get('/api/admin/check/sales.csv', async (req, reply) => {
    need(req, ...A)
    const x = query.parse(req.query), p = period(x), name = `check-sales-${x.view}-${p.from}-${p.to}`
    if (x.view === 'days') return sendCsv(reply, name, csv((await days(p)).rows))
    return sendCsv(reply, name, csv((await entries(p, null)).map((l) => ({ date: localDate(l.at, CHECK_TZ), kind: l.fix ? `${l.kind}_reversal` : l.kind, booking: l.code, customer: l.customer, amount: l.amount, to_account: l.to_account, bank_ref: l.bank_ref, note: l.note, by: l.actor }))))
  })
}
