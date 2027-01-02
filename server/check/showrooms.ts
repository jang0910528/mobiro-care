// 관리자 쇼룸 목록과 이용 통계, 화면이 보내는 이용 기록
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { partsOf, PARTS } from '../../shared/showroom.ts'
import { LANGS } from '../../shared/lang.ts'
import { CHECK_TZ } from '../../shared/check.ts'
import { audit, fail, must, one, pool, q, track, tx, type Row } from '../core.ts'
import { idOf, need, text, uuid } from '../http.ts'
import { roomAi } from './analysis.ts'
import { CHECK_ROW } from './bookings.ts'
import { reportFor, roomOf, type ReportContent } from './inspection.ts'
import { matchModel, modelOf, viewModel } from './models3d.ts'
import { sharesOf } from './share.ts'

const A = ['admin', 'super_admin'] as const
/** home: 홈의 체험 배너를 봄, open: 쇼룸을 엶, ready/failed: 3D 결과, part: 부위를 누름, faults: 결함만 보기, leave: 머문 시간, booked: 체험한 사람이 예약함 */
export const NAMES = ['home', 'open', 'ready', 'failed', 'part', 'faults', 'leave', 'booked'] as const
const LAST = `(SELECT e.name FROM events e WHERE e.ref_id=b.id::text AND e.name IN ('sr_ready','sr_failed') ORDER BY e.at DESC,e.id DESC LIMIT 1)`

export default async function (app: FastifyInstance) {
  /** 계정은 남기지 않는다. 고객 본인의 쇼룸만 예약 번호와 함께 남는다. visit은 창을 연 동안만 쓰는 임의의 번호다 */
  app.post('/api/check/showroom-events', async (req, reply) => {
    const x = z.object({ visit: uuid, place: z.enum(['home', 'example', 'own', 'shared']), name: z.enum(NAMES), booking: uuid.nullish(), part: z.enum(PARTS).nullish(), ms: z.number().int().min(0).max(36e5).nullish(), model: uuid.nullish() }).parse(req.body)
    const u = req.user, me = u && !A.includes(u.role as any) ? u : null
    if (u && !me) return reply.code(204).send()
    if (x.booking && !(me && await one('SELECT 1 FROM check_bookings WHERE id=$1 AND user_id=$2', [x.booking, me.id]))) fail(404, 'not_found')
    if (must(await one(`SELECT count(*) n FROM events WHERE name LIKE 'sr\\_%' AND at>now()-interval '1 day' AND props->>'visit'=$1`, [x.visit])).n >= 200) return reply.code(204).send()
    if (must(await one(`SELECT count(*) n FROM events WHERE name LIKE 'sr\\_%' AND at>now()-interval '1 minute'`)).n >= 3000) return reply.code(204).send()
    const { name, booking, ...rest } = x
    await track(pool, 'sr_' + name, me ? { id: null as any, is_test: me.is_test } : null, booking ?? '', Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null)))
    return reply.code(204).send()
  })

  app.get('/api/admin/check/showrooms', async (req) => {
    need(req, ...A)
    const f = z.object({ q: z.string().max(80).default(''), state: z.enum(['', 'wait', 'ready', 'failed']).default('') }).parse(req.query)
    return q(`SELECT * FROM (SELECT b.id,b.code,b.is_test,i.vehicle,i.published_at,r.edition,r.at AS updated_at,m.name AS model_name,m.version AS model_version,cu.name AS customer,eu.name AS expert,
        (SELECT count(*) FROM events e WHERE e.ref_id=b.id::text AND e.name='sr_open') AS opens,(SELECT count(*) FROM check_shares s WHERE s.booking_id=b.id AND s.revoked_at IS NULL AND s.expires_at>now()) AS shares,
        CASE WHEN r.edition IS NULL THEN 'wait' WHEN ${LAST}='sr_failed' THEN 'failed' ELSE 'ready' END AS state
      FROM check_inspections i JOIN check_bookings b ON b.id=i.booking_id JOIN users cu ON cu.id=b.user_id JOIN check_experts x ON x.id=b.expert_id JOIN users eu ON eu.id=x.user_id
      LEFT JOIN LATERAL (SELECT edition,at FROM check_reports WHERE booking_id=b.id ORDER BY edition DESC LIMIT 1) r ON true LEFT JOIN check_showrooms s ON s.booking_id=b.id LEFT JOIN check_3d_models m ON m.id=s.model_id) z
      WHERE ($1='' OR state=$1) AND ($2='' OR code ILIKE '%'||$2||'%' OR customer ILIKE '%'||$2||'%' OR concat_ws(' ',vehicle->>'make',vehicle->>'model') ILIKE '%'||$2||'%') ORDER BY coalesce(updated_at,now()) DESC LIMIT 300`, [f.state, f.q.trim().replace(/[\\%_]/g, '\\$&')])
  })
  app.get('/api/admin/check/showrooms/:id', async (req) => {
    const u = need(req, ...A), id = idOf(req), b = must(await one(`${CHECK_ROW} WHERE b.id=$1`, [id])), { report, translation, drawn } = await reportFor(id)
    const c = report!.content as ReportContent, items = c.sections.flatMap((s) => s.items.map((i) => ({ ...i, section: s.code })))
    await audit(pool, u.id, 'pii.read_check_showroom', id, {}, req.ip)
    const loads = must(await one(`SELECT count(*) FILTER (WHERE name='sr_open') opens, count(*) FILTER (WHERE name='sr_ready') ready, count(*) FILTER (WHERE name='sr_failed') failed, max(at) FILTER (WHERE name='sr_failed') failed_at, max(at) FILTER (WHERE name='sr_open') opened_at FROM events WHERE ref_id=$1 AND name LIKE 'sr\\_%'`, [id]))
    const v = c.inspected_vehicle, pin = await one('SELECT model_id,set_at,set_by IS NOT NULL AS by_admin FROM check_showrooms WHERE booking_id=$1', [id])
    const { lang } = z.object({ lang: z.enum(LANGS).default('ko') }).parse(req.query), { analysis, status } = await roomAi(id, report!.edition, lang)
    return {
      ai: { open: false, analysis, status }, preview: true, report: { edition: report!.edition, at: report!.at, content: c }, translation, drawn, showroom: { ...roomOf(c, b), model: await modelOf(id) }, booking: { id, code: b.code, status: b.status },
      pin: pin ?? null, best: viewModel(await matchModel(v)), loads, shares: await sharesOf(id), photos: c.base_photos.length + items.reduce((n, i) => n + i.photos.length, 0),
      // 서류 항목은 차에 자리가 없는 것이 맞아 따로 알리지 않는다
      map: { linked: items.filter((i) => partsOf(i.code, i.section).length).length, paper: items.filter((i) => i.section === 'doc').length, loose: items.filter((i) => i.section !== 'doc' && !partsOf(i.code, i.section).length).map((i) => ({ code: i.code, name_ko: i.name_ko, name_vi: i.name_vi })) },
    }
  })
  /** 쇼룸의 3D 모델을 바꾼다. null은 기본 세단 */
  app.put('/api/admin/check/showrooms/:id/model', async (req) => {
    const u = need(req, ...A), id = idOf(req), x = z.object({ model_id: uuid.nullable(), reason: text(200) }).parse(req.body)
    await tx(async (db) => {
      must(await one('SELECT 1 FROM check_reports WHERE booking_id=$1 LIMIT 1', [id], db))
      if (x.model_id) must(await one(`SELECT 1 FROM check_3d_models WHERE id=$1 AND status='active'`, [x.model_id], db))
      const old = await one('SELECT model_id FROM check_showrooms WHERE booking_id=$1 FOR UPDATE', [id], db)
      await db.query('INSERT INTO check_showrooms (booking_id,model_id,set_by) VALUES ($1,$2,$3) ON CONFLICT (booking_id) DO UPDATE SET model_id=excluded.model_id,set_by=excluded.set_by,set_at=now()', [id, x.model_id, u.id])
      await audit(db, u.id, 'check_showroom.model', id, { from: old?.model_id ?? null, to: x.model_id, reason: x.reason }, req.ip)
    })
    return { ok: true }
  })

  app.get('/api/admin/check/showroom-stats', async (req) => {
    need(req, ...A)
    const f = z.object({ from: z.iso.date(), to: z.iso.date(), test: z.enum(['0', '1']).default('0') }).parse(req.query), p = [f.from, f.to, f.test === '1']
    const within = (c: string) => `(${c} AT TIME ZONE '${CHECK_TZ}')::date BETWEEN $1::date AND $2::date`, E = `events e WHERE ${within('e.at')} AND e.is_test=$3::bool`, V = `e.props->>'visit'`, P = `e.props->>'place'`
    const e = must(await one(`SELECT count(DISTINCT ${V}) FILTER (WHERE name='sr_home') home, count(DISTINCT ${V}) FILTER (WHERE name='sr_open' AND ${P}='example') trial, count(DISTINCT ${V}) FILTER (WHERE name='sr_booked') booked,
      count(DISTINCT ${V}) FILTER (WHERE name='sr_open') visits, count(DISTINCT ${V}) FILTER (WHERE name='sr_faults') faults, count(*) FILTER (WHERE name='sr_ready') ready, count(*) FILTER (WHERE name='sr_failed') failed, count(DISTINCT ${V}) FILTER (WHERE name='sr_open' AND ${P}='shared') shared_visits,
      round(percentile_cont(0.5) WITHIN GROUP (ORDER BY (props->>'ms')::int) FILTER (WHERE name='sr_ready'))::int load_ms FROM ${E} AND e.name LIKE 'sr\\_%'`, p))
    const stay = must(await one(`SELECT round(avg(ms)/1000)::int s FROM (SELECT least(sum((e.props->>'ms')::int),1800000) ms FROM ${E} AND e.name='sr_leave' GROUP BY ${V},${P}) z`, p)).s
    const done = must(await one(`SELECT count(*) published, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM events v WHERE v.name='check_showroom_viewed' AND v.ref_id=b.id::text)) viewed, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM check_shares s WHERE s.booking_id=b.id)) shared FROM check_inspections i JOIN check_bookings b ON b.id=i.booking_id WHERE i.published_at IS NOT NULL AND ${within('i.published_at')} AND b.is_test=$3::bool`, p))
    return {
      ...e, stay, ...done, parts: await q(`SELECT e.props->>'part' AS part, count(*) n FROM ${E} AND e.name='sr_part' GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 12`, p),
      // 신청이 많은데 그 차종의 모델이 없으면 먼저 마련할 차다
      cars: await q(`SELECT z.*, EXISTS (SELECT 1 FROM check_3d_models m WHERE m.status='active' AND lower(m.make)=lower(z.make) AND lower(m.model)=lower(z.model)) AS own FROM (SELECT b.vehicle->>'make' AS make, b.vehicle->>'model' AS model, count(*) requested, count(*) FILTER (WHERE b.status='completed') completed
        FROM check_bookings b WHERE ${within('b.created_at')} AND b.is_test=$3::bool GROUP BY 1,2 ORDER BY 3 DESC,1,2 LIMIT 20) z ORDER BY requested DESC,make,model`, p) as Row[],
    }
  })
}
