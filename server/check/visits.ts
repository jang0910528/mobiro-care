// 방문 현황: 어느 나라와 도시에서, 어디를 거쳐 들어와, 무엇을 얼마나 보았는지. 접속 주소(IP)와 회원은 남기지 않는다
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { CHECK_TZ } from '../../shared/check.ts'
import { LANGS } from '../../shared/lang.ts'
import { AREAS, deviceOf, PAGES, sourceOf } from '../../shared/visit.ts'
import { addDays, audit, csv, localToUtc, must, one, pool, q, type Row } from '../core.ts'
import { throttle, strike } from '../auth.ts'
import { day, need, sendCsv, uuid } from '../http.ts'

const A = ['admin', 'super_admin'], LIMIT = 300, LONGEST = 3660, KEEP = '400 days', MOST = 6 * 3600
const short = (n: number) => z.string().max(300).transform((s) => s.trim().slice(0, n) || undefined).optional()
const hit = z.object({
  id: uuid, visitor: uuid, area: z.enum(AREAS), landing: z.enum(PAGES), lang: z.enum(LANGS), views: z.number().int().min(0).max(500),
  pages: z.partialRecord(z.enum(PAGES), z.number().int().min(0).max(MOST)), from: z.object({ ref: short(100), utm: short(60), campaign: short(80), click: z.enum(['google', 'facebook', 'tiktok']).optional(), app: z.boolean().optional() }),
})
/** 검색 로봇과 미리보기 로봇. 휴대폰 이름인 CUBOT은 로봇이 아니다 */
export const isBot = (ua: string) => !ua || /(?<!cu)bot\b|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|link ?preview|curl\/|wget|python|axios|node-fetch|undici/i.test(ua)
/** 나라와 도시는 Vercel이 접속 주소로 짐작해 적어 준다. 다른 서버에서는 아무나 적을 수 있는 값이라 믿지 않는다 */
function placeOf(req: FastifyRequest) {
  if (!process.env.VERCEL) return [null, null, null]
  const of = (k: string) => { const v = req.headers[`x-vercel-ip-${k}`]; if (typeof v !== 'string' || !v) return null; try { return decodeURIComponent(v).slice(0, 80) } catch { return null } }
  const country = of('country')
  return [country && /^[A-Z]{2}$/.test(country) ? country : null, of('country-region'), of('city')]
}
const query = z.object({ from: day, to: day, area: z.enum(AREAS).default('customer') }).refine((x) => x.from <= x.to && (Date.parse(x.to) - Date.parse(x.from)) / 864e5 <= LONGEST)
type Query = z.infer<typeof query>
const args = (x: Query) => [localToUtc(x.from, '00:00', CHECK_TZ), localToUtc(addDays(x.to, 1), '00:00', CHECK_TZ), x.area]
const TESTED = 'EXISTS (SELECT 1 FROM check_visit_tests s WHERE s.visitor=v.visitor)', WHEN = 'v.at>=$1 AND v.at<$2 AND v.area=$3', IN = `${WHEN} AND NOT ${TESTED}`
const setTest = (visitor: string) => q('INSERT INTO check_visit_tests (visitor) VALUES ($1) ON CONFLICT DO NOTHING', [visitor])

async function overview(x: Query) {
  const a = args(x), unit = (Date.parse(x.to) - Date.parse(x.from)) / 864e5 < 31 ? 'day' : 'month', long = unit === 'day' ? 10 : 7
  const SUM = 'count(*)::int AS visits,count(DISTINCT v.visitor)::int AS visitors,coalesce(round(avg(v.seconds)),0)::int AS seconds'
  const by = (cols: string) => q(`SELECT ${cols},${SUM} FROM check_visits v WHERE ${IN} GROUP BY ${cols} ORDER BY visits DESC,${cols} LIMIT 100`, a)
  const [total, since, seen, sources, countries, places, devices, pages, hours] = await Promise.all([
    one(`SELECT ${SUM},coalesce(round(avg(v.views),1),0)::float AS views,
      count(DISTINCT v.visitor) FILTER (WHERE NOT EXISTS (SELECT 1 FROM check_visits o WHERE o.visitor=v.visitor AND o.area=v.area AND o.at<$1))::int AS fresh FROM check_visits v WHERE ${IN}`, a),
    one(`SELECT min(v.at) AS at FROM check_visits v WHERE NOT ${TESTED}`),
    q(`SELECT left(to_char(v.at AT TIME ZONE $4,'YYYY-MM-DD'),$5) AS at,${SUM} FROM check_visits v WHERE ${IN} GROUP BY 1`, [...a, CHECK_TZ, long]),
    by('v.source'), by('v.country'), by('v.country,v.region,v.city'), by('v.device'),
    q(`SELECT p.key AS page,count(*)::int AS visits,round(avg(p.value::int))::int AS seconds FROM check_visits v,jsonb_each_text(v.pages) p WHERE ${IN} GROUP BY 1 ORDER BY visits DESC,1`, a),
    q(`SELECT extract(hour FROM v.at AT TIME ZONE $4)::int AS hour,count(*)::int AS visits FROM check_visits v WHERE ${IN} GROUP BY 1`, [...a, CHECK_TZ]),
  ])
  const rows = new Map<string, Row>(), t = must(total)
  for (let d = x.from; d <= x.to; d = addDays(d, 1)) if (!rows.has(d.slice(0, long))) rows.set(d.slice(0, long), { at: d.slice(0, long), visits: 0, visitors: 0, seconds: 0 })
  for (const r of seen) rows.set(r.at, r)
  return { from: x.from, to: x.to, unit, since: since?.at ?? null, total: { ...t, back: t.visitors - t.fresh } as Row, rows: [...rows.values()], sources, countries, places, devices, pages, hours: Array.from({ length: 24 }, (_, h) => ({ at: String(h), visits: hours.find((r) => r.hour === h)?.visits ?? 0 })) }
}
const list = (x: Query, limit: number | null, tests = false) => q(`SELECT v.id,v.at,v.country,v.region,v.city,v.source,v.campaign,v.landing,v.pages,v.views,v.seconds,v.device,v.lang,
  EXISTS (SELECT 1 FROM check_visits o WHERE o.visitor=v.visitor AND o.area=v.area AND o.at<v.at) AS back FROM check_visits v WHERE ${tests ? `${WHEN} AND ${TESTED}` : IN} ORDER BY v.at DESC,v.id LIMIT $4`, [...args(x), limit])

export const purgeVisits = () => q(`DELETE FROM check_visits WHERE at<now()-$1::interval`, [KEEP])
export default async function (app: FastifyInstance) {
  // 들어올 때, 화면을 옮길 때, 나갈 때 온다. 같은 방문이면 본 시간을 더한다. 관리자와 로봇은 세지 않는다
  app.post('/api/check/visit', async (req) => {
    const b = hit.parse(req.body), ua = req.headers['user-agent'] ?? '', ok = { ok: true }
    if (isBot(ua) || req.user?.is_test) return ok
    // 관리자가 쓰는 기기와 ?utm_source=test 로 연 기기는 그 뒤로도 시험으로 본다
    if ((req.user && A.includes(req.user.role)) || ['test', 'setup-test'].includes(b.from.utm?.toLowerCase() ?? '')) { await setTest(b.visitor); return ok }
    const sec = Object.values(b.pages).reduce((n, v) => n + v, 0)
    const had = await one(`UPDATE check_visits SET last_at=now(),views=least(views+$3,9999),seconds=least(seconds+$4,$6),
      pages=(SELECT coalesce(jsonb_object_agg(k,least(n,$6)),'{}') FROM (SELECT key AS k,sum(value::int) AS n FROM (SELECT * FROM jsonb_each_text(pages) UNION ALL SELECT * FROM jsonb_each_text($5)) x GROUP BY key) y)
      WHERE id=$1 AND visitor=$2 AND last_at>now()-interval '1 day' RETURNING id`, [b.id, b.visitor, b.views, sec, b.pages, MOST])
    if (had) return ok
    // 한 곳에서 지나치게 많이 보내면 더 적지 않는다. 손님에게는 오류를 보이지 않는다
    try { await throttle('visit:' + req.ip, 200) } catch { return ok }
    await strike('visit:' + req.ip)
    await q(`INSERT INTO check_visits (id,visitor,area,country,region,city,source,campaign,landing,pages,views,seconds,device,lang) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,greatest($11::int,1),least($12::int,$15),$13,$14) ON CONFLICT (id) DO NOTHING`,
      [b.id, b.visitor, b.area, ...placeOf(req), sourceOf(b.from, ua), b.from.campaign ?? null, b.landing, b.pages, b.views, sec, deviceOf(ua), b.lang, MOST])
    return ok
  })
  app.get('/api/admin/check/visits', async (req) => { need(req, ...A); return overview(query.parse(req.query)) })
  app.get('/api/admin/check/visits/list', async (req) => { need(req, ...A); const rows = await list(query.parse(req.query), LIMIT + 1, (req.query as Row).tests === '1'); return { rows: rows.slice(0, LIMIT), more: rows.length > LIMIT } })
  // 관리자 화면을 연 기기를 시험으로 적는다. 로그아웃하고 손님 화면을 열어도 세지 않게 된다
  app.post('/api/admin/check/visits/mine', async (req) => { need(req, ...A); await setTest(z.object({ visitor: uuid }).parse(req.body).visitor); return { ok: true } })
  app.put('/api/admin/check/visits/:id/test', async (req) => {
    const u = need(req, ...A), id = uuid.parse((req.params as Row).id), { test } = z.object({ test: z.boolean() }).parse(req.body)
    const v = must(await one('SELECT visitor FROM check_visits WHERE id=$1', [id]))
    if (test) await setTest(v.visitor); else await q('DELETE FROM check_visit_tests WHERE visitor=$1', [v.visitor])
    await audit(pool, u.id, 'check_visit.test', id, { test }, req.ip)
    return { ok: true }
  })
  app.get('/api/admin/check/visits.csv', async (req, reply) => {
    need(req, ...A)
    const x = query.parse(req.query), at = new Intl.DateTimeFormat('sv-SE', { timeZone: CHECK_TZ, dateStyle: 'short', timeStyle: 'medium' })
    return sendCsv(reply, `check-visits-${x.from}-${x.to}`, csv((await list(x, null)).map((v) => ({ time_vn: at.format(v.at), country: v.country, region: v.region, city: v.city, source: v.source, campaign: v.campaign, first_page: v.landing, pages: Object.keys(v.pages).join(' '), page_views: v.views, seconds: v.seconds, device: v.device, language: v.lang, returning: v.back }))))
  })
}
