// 회원 현황: 지금 남아 있는 고객 앱 회원과 활동 중인 전문가의 수, 가입한 날·달·해마다 는 수. 탈퇴한 사람과 테스트 회원은 지난 기간에서도 빠진다
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { CHECK_TZ } from '../../shared/check.ts'
import { addDays, localDate, must, one, q, type Row } from '../core.ts'
import { need } from '../http.ts'
import { KINDS, LIVE, TEST } from './members.ts'

const LONG = { day: 10, month: 7, year: 4 } as const
// at을 비우면 일별은 최근 30일, 월별은 최근 12개월이다. 연도별은 늘 처음부터다
const query = z.object({ unit: z.enum(['day', 'month', 'year']).default('month'), at: z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/).optional() }).refine((x) => !x.at || (x.unit === 'day' ? x.at.length === 7 : x.unit === 'month' && x.at.length === 4))
/** 회원 목록의 고객 앱 회원, 전문가 관리의 활동 중과 같은 사람을 센다. 전문가의 가입일은 신청서를 낸 날이다 */
const CUSTOMER = `${LIVE} AND ${KINDS.customer} AND NOT ${TEST}`, EXPERT = `u.status<>'deleted' AND NOT e.is_test AND NOT ${TEST}`, WAITING = ['applied', 'reviewing']
const nextMonth = (m: string) => addDays(m + '-28', 5).slice(0, 7)

export async function people({ unit, at }: z.infer<typeof query>) {
  const today = localDate(new Date(), CHECK_TZ), day = (c: string) => `to_char(${c} AT TIME ZONE $1,'YYYY-MM-DD')`
  const [seen, now] = await Promise.all([
    q(`SELECT 'customers' AS k,${day('u.created_at')} AS at,count(*)::int AS n FROM users u WHERE ${CUSTOMER} GROUP BY 2
      UNION ALL SELECT 'experts',${day('e.created_at')},count(*)::int FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.status='approved' AND ${EXPERT} GROUP BY 2`, [CHECK_TZ]),
    one(`SELECT (SELECT count(*)::int FROM users u WHERE ${CUSTOMER} AND EXISTS (SELECT 1 FROM check_experts e WHERE e.user_id=u.id AND e.status='approved')) AS both,
      (SELECT count(*)::int FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.status=ANY($1) AND ${EXPERT}) AS waiting,
      (SELECT count(*)::int FROM users u WHERE u.status<>'deleted' AND ${TEST} AND (${LIVE} AND ${KINDS.customer} OR EXISTS (SELECT 1 FROM check_experts e WHERE e.user_id=u.id AND e.status='approved'))) AS tests`, [WAITING]),
  ])
  const sum = (k: string, ok: (d: string) => boolean) => seen.reduce((n, r) => n + (r.k === k && ok(r.at) ? r.n : 0), 0)
  const first = seen.reduce((a, r) => (r.at < a ? r.at : a), today), months: string[] = []
  for (let m = first.slice(0, 7); m <= today.slice(0, 7); m = nextMonth(m)) months.push(m)
  const years = [...new Set(months.map((m) => m.slice(0, 4)))], long = LONG[unit]
  const from = unit === 'year' ? first : at ? (unit === 'day' ? at + '-01' : at + '-01-01') : unit === 'day' ? addDays(today, -29) : `${Number(today.slice(0, 4)) - (today.slice(5, 7) === '12' ? 0 : 1)}-${String((Number(today.slice(5, 7)) % 12) + 1).padStart(2, '0')}-01`
  const end = unit === 'year' || !at ? today : unit === 'day' ? addDays(nextMonth(at) + '-01', -1) : at + '-12-31', to = end < today ? end : today
  const keys = new Set<string>(); for (let d = from; d <= to; d = addDays(d, 1)) keys.add(d.slice(0, long))
  const count = (ok: (d: string) => boolean) => ({ customers: sum('customers', ok), experts: sum('experts', ok) })
  const rows = [...keys].map((k) => ({ at: k, ...count((d) => d.slice(0, long) === k), customers_all: sum('customers', (d) => d.slice(0, long) <= k), experts_all: sum('experts', (d) => d.slice(0, long) <= k) }))
  return { unit, at: at ?? null, choices: (unit === 'day' ? months : unit === 'month' ? years : []).reverse(), rows, total: count((d) => d >= from && d <= to) as Row,
    now: { ...count(() => true), ...must(now), today: count((d) => d === today), month: count((d) => d.slice(0, 7) === today.slice(0, 7)), year: count((d) => d.slice(0, 4) === today.slice(0, 4)) } }
}
export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/people', async (req) => { need(req, 'admin', 'super_admin'); return people(query.parse(req.query)) })
}
