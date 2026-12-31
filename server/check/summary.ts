import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { CHECK_TZ } from '../../shared/check.ts'
import { addDays, csv, localToUtc, must, one, q, type Row } from '../core.ts'
import { day, need, sendCsv } from '../http.ts'
import { endedBetween } from './payouts.ts'

const A = ['admin', 'super_admin'], DAYS = 31, LONGEST = 3660
const KEYS = ['requested', 'confirmed', 'completed', 'cancelled', 'cancelled_customer', 'cancelled_expert', 'cancelled_other', 'no_show', 'paid_n', 'paid', 'refund_n', 'refunded'] as const
const span = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 864e5
const query = z.object({ from: day, to: day, test: z.enum(['0', '1']).default('0') }).refine((x) => x.from <= x.to && span(x.from, x.to) <= LONGEST)

/** 현황. 통계 표와 달리 신청일이 아니라 그 일이 있던 날(베트남 시각)로 센다. 돈은 장부에서 센다 */
async function summary(x: z.infer<typeof query>) {
  const test = x.test === '1', unit = span(x.from, x.to) < DAYS ? 'day' : 'month', long = unit === 'day' ? 10 : 7
  const range = [localToUtc(x.from, '00:00', CHECK_TZ), localToUtc(addDays(x.to, 1), '00:00', CHECK_TZ)] as const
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
  const zero = () => Object.fromEntries([...KEYS, 'sales'].map((k) => [k, 0])) as Record<string, number>
  const rows = new Map<string, Record<string, number>>(), total = zero()
  for (let d = x.from; d <= x.to; d = addDays(d, 1)) if (!rows.has(d.slice(0, long))) rows.set(d.slice(0, long), zero())
  for (const h of seen) { rows.get(h.at)![h.k] += h.n; total[h.k] += h.n }
  for (const r of [...rows.values(), total]) r.sales = r.paid - r.refunded
  const now = must(await one('SELECT count(*) FILTER (WHERE refund_due>0) AS refund_due_n, coalesce(sum(refund_due),0)::bigint AS refund_due FROM check_bookings WHERE is_test=$1', [test]))
  return { from: x.from, to: x.to, unit, total: { ...total, ...now, ...await endedBetween(...range, test) } as Row, rows: [...rows].map(([at, r]) => ({ at, ...r }) as Row) }
}

export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/summary', async (req) => { need(req, ...A); return summary(query.parse(req.query)) })
  app.get('/api/admin/check/summary.csv', async (req, reply) => {
    need(req, ...A)
    const d = await summary(query.parse(req.query))
    return sendCsv(reply, `check-summary-${d.from}-${d.to}`, csv(d.rows))
  })
}
