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

/** 현황. 통계 표와 달리 신청일이 아니라 그 일이 있던 날(베트남 시각)로 센다. 돈은 장부에서 센다 */
async function summary(x: Query) {
  const test = x.test === '1', unit = span(x.from, x.to) < DAYS ? 'day' : 'month', long = unit === 'day' ? 10 : 7
  const range = rangeOf(x)
  // 완료와 취소는 예약마다 처음 한 번만 센다. 장부에서 되돌린 기록과 그 반대 기록은 건수에 넣지 않는다
  const seen = await q(`WITH moved AS (SELECT v.booking_id,v.to_status,min(v.at) AS at FROM check_booking_events v WHERE v.to_status IN ('completed','cancelled','no_show') GROUP BY 1,2),
      hits AS (
        SELECT b.created_at AS at,'requested' AS k,1::bigint AS n,b.is_test FROM check_bookings b
        UNION ALL SELECT b.confirmed_at,'confirmed',1,b.is_test FROM check_bookings b WHERE b.confirmed_at IS NOT NULL
        UNION ALL SELECT m.at,m.to_status,1,b.is_test FROM moved m JOIN check_bookings b ON b.id=m.booking_id
        UNION ALL SELECT m.at,CASE WHEN b.cancelled_by IN ('customer','expert') THEN 'cancelled_'||b.cancelled_by ELSE 'cancelled_other' END,1,b.is_test FROM moved m JOIN check_bookings b ON b.id=m.booking_id WHERE m.to_status='cancelled'
        UNION ALL SELECT l.at,CASE l.kind WHEN 'payment' THEN 'paid' ELSE 'refunded' END,l.amount,b.is_test FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id WHERE l.kind IN ('payment','refund')
        UNION ALL SELECT l.at,CASE l.kind WHEN 'payment' THEN 'paid_n' ELSE 'refund_n' END,1,b.is_test FROM check_ledger l JOIN check_bookings b ON b.id=l.booking_id WHERE l.kind IN ('payment','refund') AND l.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM check_ledger r WHERE r.reverses_id=l.id))
    SELECT left(to_char(at AT TIME ZONE $4,'YYYY-MM-DD'),$5) AS at,k,sum(n)::bigint AS n FROM hits WHERE is_test=$3 AND at>=$1 AND at<$2 GROUP BY 1,2`, [...range, test, CHECK_TZ, long])
  const zero = () => Object.fromEntries([...KEYS, 'jobs', 'cost', 'pay', 'sales', 'paid_out'].map((k) => [k, 0])) as Record<string, number>
  const rows = new Map<string, Record<string, number>>(), total = zero()
  for (let d = x.from; d <= x.to; d = addDays(d, 1)) if (!rows.has(d.slice(0, long))) rows.set(d.slice(0, long), zero())
  for (const h of seen) { rows.get(h.at)![h.k] += h.n; total[h.k] += h.n }
  // 매출은 예약이 끝난 날로 센다. 모비로 매출 = 총 비용 - 전문가 지급분
  const experts = new Map<string, Row>()
  for (const j of await endedBetween(...range, test)) {
    const e = experts.get(j.expert_id) ?? { id: j.expert_id, name: j.expert, jobs: 0, cost: 0, pay: 0, travel: 0, sales: 0, paid_out: 0, paid_n: 0, unpaid: 0, unpaid_n: 0 }, done = j.state === 'paid'
    experts.set(j.expert_id, e)
    for (const r of [e, total, rows.get(localDate(j.at, CHECK_TZ).slice(0, long))!]) { r.jobs++; r.cost += j.cost; r.pay += j.pay; r.sales += j.sales; if (done) r.paid_out += j.pay }
    e.travel += j.travel
    if (j.pay) { e[done ? 'paid_n' : 'unpaid_n']++; if (!done) e.unpaid += j.pay }
  }
  const now = must(await one('SELECT count(*) FILTER (WHERE refund_due>0) AS refund_due_n, coalesce(sum(refund_due),0)::bigint AS refund_due FROM check_bookings WHERE is_test=$1', [test]))
  // 시험용이라 빠진 예약이 있으면 알려 준다. 시험만 해 본 때에 모두 0으로 보여 고장으로 오해하지 않게
  const { tests } = must(await one('SELECT count(*)::int AS tests FROM check_bookings WHERE is_test AND NOT $1 AND created_at>=$2 AND created_at<$3', [test, ...range]))
  return { from: x.from, to: x.to, unit, tests, total: { ...total, unpaid: total.pay - total.paid_out, ...now } as Row, experts: [...experts.values()].sort((a, b) => b.cost - a.cost || (a.id < b.id ? -1 : 1)), rows: [...rows].map(([at, r]) => ({ at, ...r }) as Row) }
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
