import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { CHECK_TZ } from '../../shared/check.ts'
import { addDays, csv, localDate, localToUtc, q, type Row } from '../core.ts'
import { day, need, sendCsv } from '../http.ts'
import { splitBetween } from './payouts.ts'

const A = ['admin', 'super_admin'], MONEY = ['paid', 'refunded', 'refund_due', 'expert_share', 'mobiro_share', 'working'] as const
/** 이보다 적으면 비율을 내지 않는다. 적은 건수로 사람을 잘못 판단하지 않기 위해서다 */
const ENOUGH = 10
const query = z.object({ by: z.enum(['region', 'model', 'expert']), from: day.optional(), to: day.optional(), test: z.enum(['0', '1']).default('0') }).refine((x) => !x.from || !x.to || x.from <= x.to)
const mean = (rows: Row[], k: string) => { const v = rows.map((r) => r[k]).filter((x) => x != null); return v.length ? Math.round((v.reduce((a, b) => a + Number(b), 0) / v.length) * 10) / 10 : null }

/** 기간에 신청한 예약을 묶어, 그 예약이 지금까지 어떻게 되었는지 센다 */
async function stats(x: z.infer<typeof query>) {
  const to = x.to ?? localDate(new Date(), CHECK_TZ), from = x.from ?? addDays(to, -89)
  const range = [localToUtc(from, '00:00', CHECK_TZ), localToUtc(addDays(to, 1), '00:00', CHECK_TZ)] as const
  const money = await splitBetween(...range, x.test === '1')
  const rows = await q(`SELECT b.id,b.status,b.cancelled_by,b.confirmed_at,b.region_id::text AS region_id,g.name_ko,g.name_vi,b.vehicle->>'make' AS make,b.vehicle->>'model' AS model,b.expert_id,u.name AS expert,
      extract(epoch FROM b.accepted_at-b.created_at)/60 AS accept_minutes, extract(epoch FROM i.published_at-i.finished_at)/3600 AS report_hours, v.rating, d.booking_id IS NOT NULL AS disputed, coalesce(d.refund,0) AS dispute_refund, p.content->'result'->>'grade' AS grade, p.booking_id IS NOT NULL AS reported,
      CASE WHEN $3 THEN (SELECT json_agg(json_build_object('code',y->>'code','name_ko',y->>'name_ko','name_vi',y->>'name_vi')) FROM jsonb_array_elements(p.content->'sections') s, jsonb_array_elements(s->'items') y WHERE y->>'answer'='defect') END AS defects
    FROM check_bookings b JOIN regions g ON g.id=b.region_id JOIN check_experts e ON e.id=b.expert_id JOIN users u ON u.id=e.user_id LEFT JOIN check_inspections i ON i.booking_id=b.id
      LEFT JOIN check_reviews v ON v.booking_id=b.id AND v.status<>'hidden' LEFT JOIN check_disputes d ON d.booking_id=b.id
      LEFT JOIN LATERAL (SELECT booking_id,content FROM check_reports r WHERE r.booking_id=b.id ORDER BY edition DESC LIMIT 1) p ON true
    WHERE b.is_test=$4 AND b.created_at>=$1 AND b.created_at<$2`, [...range, x.by === 'model', x.test === '1'])
  const groups = new Map<string, Row[]>()
  for (const r of rows) {
    const id = x.by === 'region' ? r.region_id : x.by === 'expert' ? r.expert_id : `${r.make} ${r.model}`
    groups.get(id)?.push(r) ?? groups.set(id, [r])
  }
  const sum = (list: Row[]) => {
    const n = (f: (r: Row) => unknown) => list.filter(f).length, off = (r: Row) => r.status === 'cancelled'
    const confirmed = n((r) => r.confirmed_at), completed = n((r) => ['completed', 'disputed'].includes(r.status)), rated = list.filter((r) => r.rating != null)
    return {
      requested: list.length, confirmed, completed, cancelled_customer: n((r) => off(r) && r.cancelled_by === 'customer'), cancelled_expert: n((r) => off(r) && r.cancelled_by === 'expert'), cancelled_other: n((r) => off(r) && !['customer', 'expert'].includes(r.cancelled_by)), no_show: n((r) => r.status === 'no_show'),
      completion: confirmed >= ENOUGH ? Math.round((n((r) => r.confirmed_at && ['completed', 'disputed'].includes(r.status)) / confirmed) * 100) : null,
      ...Object.fromEntries(MONEY.map((k) => [k, list.reduce((a, r) => a + (money.get(r.id)?.[k] ?? 0), 0)])),
      accept_minutes: mean(list, 'accept_minutes'), report_hours: mean(list, 'report_hours'), rating: mean(rated, 'rating'), reviews: rated.length, disputes: n((r) => r.disputed), dispute_refunds: n((r) => r.dispute_refund > 0),
    }
  }
  const quality = (list: Row[]) => {
    const seen = list.filter((r) => r.reported), grades: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, hold: 0 }, by = new Map<string, Row>()
    for (const r of seen) { grades[r.grade ?? 'hold']++; for (const d of r.defects ?? []) by.set(d.code, { ...d, n: (by.get(d.code)?.n ?? 0) + 1 }) }
    return { grades, defects: [...by.values()].sort((a, b) => b.n - a.n).slice(0, 5) }
  }
  const out = [...groups].map(([id, list]) => ({ id, ...(x.by === 'region' ? { name_ko: list[0].name_ko, name_vi: list[0].name_vi } : { name: x.by === 'expert' ? list[0].expert : id }), ...sum(list), ...(x.by === 'model' ? quality(list) : {}) }) as Row)
  return { from, to, by: x.by, rows: out.sort((a, b) => b.requested - a.requested || (a.id < b.id ? -1 : 1)), total: sum(rows) }
}

export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/stats', async (req) => { need(req, ...A); return stats(query.parse(req.query)) })
  app.get('/api/admin/check/stats.csv', async (req, reply) => {
    need(req, ...A)
    const d = await stats(query.parse(req.query))
    return sendCsv(reply, `check-stats-${d.by}-${d.from}-${d.to}`, csv(d.rows.map(({ id, name, name_vi, name_ko, grades, defects, ...r }) => ({ name: name ?? name_vi, ...r, ...(grades ? { ...Object.fromEntries(Object.entries(grades).map(([k, n]) => [`grade_${k}`, n])), defects: defects.map((x: Row) => `${x.name_vi} (${x.n})`).join('; ') } : {}) }))))
  })
}
