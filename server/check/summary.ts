import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { carTitle, CHECK_TZ } from '../../shared/check.ts'
import { addDays, csv, localDate, localToUtc, must, one, q, type Row } from '../core.ts'
import { day, need, sendCsv, uuid } from '../http.ts'
import { endedBetween } from './payouts.ts'

const A = ['admin', 'super_admin'], DAYS = 31, LONGEST = 3660, LIMIT = 300
const KEYS = ['requested', 'confirmed', 'completed', 'cancelled', 'cancelled_customer', 'cancelled_expert', 'cancelled_other', 'no_show', 'paid_n', 'paid', 'refund_n', 'refunded'] as const
const span = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5
const query = z.object({ from: day, to: day, test: z.enum(['0', '1']).default('0'), expert: uuid.optional() }).refine((x) => x.from <= x.to && span(x.from, x.to) <= LONGEST)

type Query = z.infer<typeof query>
const rangeOf = (x: Query) => [localToUtc(x.from, '00:00', CHECK_TZ), localToUtc(addDays(x.to, 1), '00:00', CHECK_TZ)] as const

/** 시험용이라 빠진 예약의 수. 시험만 해 본 때에 모두 0으로 보여 고장으로 오해하지 않게 알려 준다 */
const testsIn = async (x: Query) => (x.test === '1' ? 0 : must(await one('SELECT count(*)::int AS n FROM check_bookings WHERE is_test AND created_at>=$1 AND created_at<$2 AND ($3::uuid IS NULL OR expert_id=$3)', [...rangeOf(x), x.expert ?? null])).n as number)

/** 있던 일 하나하나. 완료와 취소는 예약마다 처음 한 번만 센다. 장부에서 되돌린 기록과 그 반대 기록은 건수에 넣지 않는다 */
const HITS = `WITH moved AS (SELECT v.booking_id,v.to_status,min(v.at) AS at FROM check_booking_events v WHERE v.to_status IN ('completed','cancelled','no_show') GROUP BY 1,2),
      hits AS (
        SELECT b.created_at AS at,'requested' AS k,1::bigint AS n,b.is_test,b.expert_id FROM check_bookings b
        UNION ALL SELECT b.confirmed_at,'confirmed',1,b.is_test,b.expert_id FROM check_bookings b WHERE b.confirmed_at IS NOT NULL
        UNION ALL SELECT m.at,m.to_status,1,b.is_test,b.expert_id FROM moved m JOIN check_bookings b ON b.id=m.booking_id
        UNION ALL SELECT m.at,CASE WHEN b.cancelled_by IN ('customer','expert') THEN 'cancelled_'||b.cancelled_by ELSE 'cancelled_other' END,1,b.is_test,b.expert_id FROM moved m JOIN check_bookings b ON b.id=m.booking_id WHERE m.to_status='cancelled'
        UNION ALL SELECT l.at,CASE l.kind WHEN 'payment' THEN 'paid' ELSE 'refunded' END,l.amount,b.is_test,b.expert_id FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id WHERE l.kind IN ('payment','refund')
        UNION ALL SELECT l.at,CASE l.kind WHEN 'payment' THEN 'paid_n' ELSE 'refund_n' END,1,b.is_test,b.expert_id FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id WHERE l.kind IN ('payment','refund') AND l.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM check_ledger r WHERE r.reverses_id=l.id))`

/** 현황. 통계 표와 달리 신청일이 아니라 그 일이 있던 날(베트남 시각)로 센다. 돈은 장부에서 센다 */
async function summary(x: Query) {
  const test = x.test === '1', unit = span(x.from, x.to) < DAYS ? 'day' : 'month', long = unit === 'day' ? 10 : 7
  const range = rangeOf(x)
  const seen = await q(`${HITS}
    SELECT left(to_char(at AT TIME ZONE $4,'YYYY-MM-DD'),$5) AS at,k,sum(n)::bigint AS n FROM hits WHERE is_test=$3 AND at>=$1 AND at<$2 AND ($6::uuid IS NULL OR expert_id=$6) GROUP BY 1,2`, [...range, test, CHECK_TZ, long, x.expert ?? null])
  const zero = () => Object.fromEntries([...KEYS, 'jobs', 'cost', 'pay', 'sales', 'paid_out'].map((k) => [k, 0])) as Record<string, number>
  const rows = new Map<string, Record<string, number>>(), total = zero()
  for (let d = x.from; d <= x.to; d = addDays(d, 1)) if (!rows.has(d.slice(0, long))) rows.set(d.slice(0, long), zero())
  for (const h of seen) { rows.get(h.at)![h.k] += h.n; total[h.k] += h.n }
  // 매출은 예약이 끝난 날로 센다. 모비로 매출 = 총 비용 - 전문가 지급분
  for (const j of await endedBetween(...range, test, x.expert)) for (const r of [total, rows.get(localDate(j.at, CHECK_TZ).slice(0, long))!]) { r.jobs++; r.cost += j.cost; r.pay += j.pay; r.sales += j.sales; if (j.state === 'paid') r.paid_out += j.pay }
  const now = must(await one('SELECT count(*) FILTER (WHERE refund_due>0) AS refund_due_n, coalesce(sum(refund_due),0)::bigint AS refund_due FROM check_bookings WHERE is_test=$1 AND ($2::uuid IS NULL OR expert_id=$2)', [test, x.expert ?? null]))
  return { from: x.from, to: x.to, unit, tests: await testsIn(x), total: { ...total, unpaid: total.pay - total.paid_out, ...now } as Row, rows: [...rows].map(([at, r]) => ({ at, ...r }) as Row) }
}

/** 전문가 실적. 현황과 같은 기준(그 일이 있던 날)으로 전문가마다 센다. 활동 중인 전문가는 실적이 없어도 0으로 나온다 */
const SUMS = ['requested', 'confirmed', 'completed', 'cancelled', 'cancelled_expert', 'no_show', 'jobs', 'cost', 'pay', 'travel', 'sales', 'paid_out', 'paid_n', 'unpaid', 'unpaid_n', 'disputes'] as const
async function performance(x: Query) {
  const test = x.test === '1', range = rangeOf(x), zero = () => Object.fromEntries(SUMS.map((k) => [k, 0])) as Row, by = new Map<string, Row>(), of = (id: string) => by.get(id) ?? by.set(id, zero()).get(id)!
  for (const h of await q(`${HITS} SELECT expert_id,k,sum(n)::bigint AS n FROM hits WHERE is_test=$3 AND at>=$1 AND at<$2 AND k IN ('requested','confirmed','completed','cancelled','cancelled_expert','no_show') GROUP BY 1,2`, [...range, test])) of(h.expert_id)[h.k] = h.n
  for (const j of await endedBetween(...range, test)) {
    const e = of(j.expert_id), done = j.state === 'paid'
    e.jobs++; e.cost += j.cost; e.pay += j.pay; e.travel += j.travel; e.sales += j.sales
    if (j.pay) { e[done ? 'paid_n' : 'unpaid_n']++; e[done ? 'paid_out' : 'unpaid'] += j.pay }
  }
  const people = await q(`SELECT e.id,u.name,e.status,v.rating,coalesce(v.n,0)::int AS reviews,coalesce(d.n,0)::int AS disputes,a.accept_minutes,r.report_hours FROM check_experts e JOIN users u ON u.id=e.user_id
      LEFT JOIN LATERAL (SELECT round(avg(w.rating),1)::float AS rating,count(*) AS n FROM check_reviews w JOIN check_bookings b ON b.id=w.booking_id WHERE b.expert_id=e.id AND b.is_test=$3 AND w.status<>'hidden' AND w.created_at>=$1 AND w.created_at<$2) v ON true
      LEFT JOIN LATERAL (SELECT count(*) AS n FROM check_disputes w JOIN check_bookings b ON b.id=w.booking_id WHERE b.expert_id=e.id AND b.is_test=$3 AND w.created_at>=$1 AND w.created_at<$2) d ON true
      LEFT JOIN LATERAL (SELECT round(avg(extract(epoch FROM b.accepted_at-b.created_at)/60))::float AS accept_minutes FROM check_bookings b WHERE b.expert_id=e.id AND b.is_test=$3 AND b.accepted_at>=$1 AND b.accepted_at<$2) a ON true
      LEFT JOIN LATERAL (SELECT round(avg(extract(epoch FROM i.published_at-i.finished_at)/3600),1)::float AS report_hours FROM check_inspections i JOIN check_bookings b ON b.id=i.booking_id WHERE b.expert_id=e.id AND b.is_test=$3 AND i.published_at>=$1 AND i.published_at<$2) r ON true
    WHERE (e.status='approved' AND e.is_test=$3) OR e.id=ANY($4)`, [...range, test, [...by.keys()]])
  const rows = people.map((p) => ({ ...(by.get(p.id) ?? zero()), ...p }) as Row).sort((a, b) => b.cost - a.cost || b.completed - a.completed || b.requested - a.requested || a.name.localeCompare(b.name))
  return { from: x.from, to: x.to, tests: await testsIn(x), total: Object.fromEntries(SUMS.map((k) => [k, rows.reduce((n, r) => n + r[k], 0)])) as Row, rows }
}

/** 고객과 주고받은 돈 한 건씩. 환불은 나간 돈이라 음수이고, 정정은 반대 금액으로 함께 나온다 */
const entries = (x: Query, limit: number | null) => q(`SELECT l.id,l.at,l.kind,l.reverses_id IS NOT NULL AS fix,CASE WHEN l.kind='payment' THEN l.amount ELSE -l.amount END AS amount,l.account,l.bank_ref,l.note,b.id AS booking_id,b.code,cu.name AS customer,eu.name AS expert,a.name AS actor
  FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id JOIN users cu ON cu.id=b.user_id JOIN check_experts e ON e.id=b.expert_id JOIN users eu ON eu.id=e.user_id LEFT JOIN users a ON a.id=l.created_by
  WHERE l.kind IN ('payment','refund') AND b.is_test=$1 AND l.at>=$2 AND l.at<$3 ORDER BY l.id DESC LIMIT $4`, [x.test === '1', ...rangeOf(x), limit])

export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/summary', async (req) => { need(req, ...A); return summary(query.parse(req.query)) })
  app.get('/api/admin/check/summary/entries', async (req) => { need(req, ...A); const list = await entries(query.parse(req.query), LIMIT + 1); return { rows: list.slice(0, LIMIT), more: list.length > LIMIT } })
  app.get('/api/admin/check/summary/entries.csv', async (req, reply) => {
    need(req, ...A)
    const x = query.parse(req.query)
    return sendCsv(reply, `check-payments-${x.from}-${x.to}`, csv((await entries(x, null)).map((l) => ({ date: localDate(l.at, CHECK_TZ), kind: l.fix ? `${l.kind}_reversal` : l.kind, booking: l.code, customer: l.customer, expert: l.expert, amount: l.amount, account: l.account, bank_ref: l.bank_ref, note: l.note, by: l.actor }))))
  })
  app.get('/api/admin/check/summary/experts', async (req) => { need(req, ...A); return performance(query.parse(req.query)) })
  app.get('/api/admin/check/summary/experts.csv', async (req, reply) => {
    need(req, ...A)
    const x = query.parse(req.query)
    return sendCsv(reply, `check-experts-${x.from}-${x.to}`, csv((await performance(x)).rows.map((r) => ({ expert: r.name, requested: r.requested, confirmed: r.confirmed, completed: r.completed, cancelled: r.cancelled, cancelled_by_expert: r.cancelled_expert, no_show: r.no_show, paid_jobs: r.jobs, total_cost: r.cost, expert_pay: r.pay, travel_included: r.travel, paid_out: r.paid_out, unpaid: r.unpaid, mobiro_sales: r.sales, rating: r.rating, reviews: r.reviews, disputes: r.disputes, accept_minutes: r.accept_minutes, report_hours: r.report_hours }))))
  })
  // 전문가 지급의 근거: 끝난 예약과 고객, 지급했는지
  app.get('/api/admin/check/summary/jobs', async (req) => { need(req, ...A); const x = query.parse(req.query); return endedBetween(...rangeOf(x), x.test === '1', x.expert) })
  app.get('/api/admin/check/summary/jobs.csv', async (req, reply) => {
    need(req, ...A)
    const x = query.parse(req.query)
    return sendCsv(reply, `check-expert-pay-${x.from}-${x.to}`, csv((await endedBetween(...rangeOf(x), x.test === '1', x.expert)).map((j) => ({ expert: j.expert, date: localDate(j.at, CHECK_TZ), booking: j.code, customer: j.customer, vehicle: carTitle(j.vehicle), total_cost: j.cost, expert_pay: j.pay, travel_included: j.travel, mobiro_sales: j.sales, state: j.state, paid_on: j.paid_at ? localDate(j.paid_at, CHECK_TZ) : '', bank_ref: j.bank_ref }))))
  })
  app.get('/api/admin/check/summary.csv', async (req, reply) => {
    need(req, ...A)
    const d = await summary(query.parse(req.query))
    return sendCsv(reply, `check-summary-${d.from}-${d.to}`, csv(d.rows))
  })
}
