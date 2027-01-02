// CHECK 회원과 최근 접속: 고객 앱 회원, 전문가로 가입만 하고 신청서를 내지 않은 사람. 접속 주소와 지역은 남기지 않는다
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { deviceOf, osOf } from '../../shared/visit.ts'
import { audit, must, NOTICE_APP, one, pool, q, tx } from '../core.ts'
import { idOf, isCheck, need } from '../http.ts'

const A = ['admin', 'super_admin'] as const, KEEP = '400 days', REST = '30 minutes'
/** 앱을 열면 한 줄을 남긴다. 쉬지 않고 이어 쓰는 동안은 같은 줄이다. 남기지 못해도 앱은 열린다 */
export async function seen(req: FastifyRequest) {
  const u = req.user, app = NOTICE_APP.parse((req.query as { app?: string }).app)
  if (!u || u.role !== 'customer' || !isCheck(req) || (app !== 'customer' && app !== 'expert')) return
  const ua = req.headers['user-agent'] ?? '', who = [u.id, app, deviceOf(ua), osOf(ua)]
  await tx(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['access:' + u.id])
    if (!(await db.query(`UPDATE check_access SET last_at=now() WHERE user_id=$1 AND app=$2 AND device=$3 AND os=$4 AND last_at>now()-interval '${REST}' RETURNING id`, who)).rowCount) await db.query('INSERT INTO check_access (user_id,app,device,os) VALUES ($1,$2,$3,$4)', who)
  }).catch((e) => req.log.error(e))
}
export const purgeAccess = () => q(`DELETE FROM check_access WHERE at<now()-$1::interval`, [KEEP])

export const KINDS = {
  customer: `(EXISTS (SELECT 1 FROM consents c WHERE c.user_id=u.id AND c.type='terms' AND c.granted) OR EXISTS (SELECT 1 FROM check_access a WHERE a.user_id=u.id AND a.app='customer') OR EXISTS (SELECT 1 FROM check_bookings b WHERE b.user_id=u.id))`,
  unfinished: `EXISTS (SELECT 1 FROM consents c WHERE c.user_id=u.id AND c.type='pro_terms' AND c.granted) AND NOT EXISTS (SELECT 1 FROM check_experts e WHERE e.user_id=u.id)`,
}
/** 회원 수와 목록에서 빼는 테스트 회원. 관리자가 정하며 회원이 앱을 쓰는 데는 영향이 없다 */
const MARKED = 'EXISTS (SELECT 1 FROM check_member_tests x WHERE x.user_id=u.id)'
export const TEST = `(u.is_test OR ${MARKED})`
export const LIVE = `u.role='customer' AND u.status<>'deleted'`, LIMIT = 300
const query = z.object({ kind: z.enum(['customer', 'unfinished']).default('customer'), q: z.string().max(80).default(''), seen: z.enum(['d7', 'd30', 'away']).optional(), booked: z.enum(['yes', 'no']).optional(), test: z.enum(['0', '1']).default('0'), sort: z.enum(['seen', 'joined', 'opens', 'bookings']).default('seen') })
const SEEN = `greatest(u.last_active_at,(SELECT max(a.last_at) FROM check_access a WHERE a.user_id=u.id))`, BOOKED = 'EXISTS (SELECT 1 FROM check_bookings b WHERE b.user_id=u.id)'
/** 오래 안 들어옴은 30일 넘게 접속이 없는 사람이다 */
const SINCE = { d7: `${SEEN}>now()-interval '7 days'`, d30: `${SEEN}>now()-interval '30 days'`, away: `${SEEN}<=now()-interval '30 days'` }
const SORT = { seen: '', joined: 'created_at DESC,', opens: 'opens DESC,', bookings: 'bookings DESC,' }
const COLS = `u.id,u.name,coalesce(u.phone,u.contact_phone) AS phone,u.email,u.zalo_user_id IS NOT NULL AS zalo,u.status,u.lang,${TEST} AS is_test,${MARKED} AS marked,u.created_at,
  ${SEEN} AS seen_at,
  (SELECT count(*)::int FROM check_access a WHERE a.user_id=u.id AND a.at>now()-interval '30 days') AS opens,
  (SELECT count(*)::int FROM check_bookings b WHERE b.user_id=u.id) AS bookings,(SELECT e.status FROM check_experts e WHERE e.user_id=u.id) AS expert,(${KINDS.unfinished}) AS unfinished`

export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/members', async (req) => {
    const u = need(req, ...A), x = query.parse(req.query), like = x.q ? `%${x.q.replace(/[%_\\]/g, '\\$&')}%` : null
    const [rows, counts] = await Promise.all([
      q(`SELECT ${COLS},count(*) OVER()::int AS total FROM users u WHERE ${LIVE} AND ${KINDS[x.kind]} AND ${x.test === '1' ? '' : 'NOT '}${TEST} AND ($1::text IS NULL OR u.name ILIKE $1 OR u.phone ILIKE $1 OR u.contact_phone ILIKE $1 OR u.email ILIKE $1) AND ${x.seen ? SINCE[x.seen] : 'true'} AND ${x.booked ? (x.booked === 'yes' ? BOOKED : 'NOT ' + BOOKED) : 'true'} ORDER BY ${SORT[x.sort]}seen_at DESC NULLS LAST,u.id LIMIT $2`, [like, LIMIT + 1]),
      one(`SELECT count(*) FILTER (WHERE ${KINDS.customer} AND NOT ${TEST})::int AS customer,count(*) FILTER (WHERE ${KINDS.unfinished} AND NOT ${TEST})::int AS unfinished,count(*) FILTER (WHERE ${KINDS[x.kind]} AND ${TEST})::int AS tests FROM users u WHERE ${LIVE}`),
    ])
    await audit(pool, u.id, 'pii.list_members', '', { ...x, rows: Math.min(rows.length, LIMIT) }, req.ip)
    return { rows: rows.slice(0, LIMIT).map(({ total, ...r }) => r), total: rows[0]?.total ?? 0, more: rows.length > LIMIT, counts }
  })
  app.get('/api/admin/check/members/count', async (req) => {
    need(req, ...A)
    return one(`SELECT count(*)::int AS unfinished FROM users u WHERE ${LIVE} AND ${KINDS.unfinished} AND NOT ${TEST}`)
  })
  app.put('/api/admin/check/members/:id/test', async (req) => {
    const u = need(req, ...A), { test } = z.object({ test: z.boolean() }).parse(req.body)
    const m = must(await one(`SELECT u.id FROM users u WHERE u.id=$1 AND u.status<>'deleted' AND (u.role='customer' OR EXISTS (SELECT 1 FROM check_experts e WHERE e.user_id=u.id))`, [idOf(req)]))
    await q(test ? 'INSERT INTO check_member_tests (user_id) VALUES ($1) ON CONFLICT DO NOTHING' : 'DELETE FROM check_member_tests WHERE user_id=$1', [m.id])
    await audit(pool, u.id, 'check_member.test', m.id, { test }, req.ip)
    return { ok: true }
  })
  app.get('/api/admin/check/members/:id', async (req) => {
    const u = need(req, ...A), member = must(await one(`SELECT ${COLS} FROM users u WHERE u.id=$1 AND ${LIVE}`, [idOf(req)]))
    await audit(pool, u.id, 'pii.read_member', member.id, {}, req.ip)
    return { member, access: await q('SELECT id,app,at,device,os FROM check_access WHERE user_id=$1 ORDER BY at DESC,id DESC LIMIT 100', [member.id]) }
  })
}
