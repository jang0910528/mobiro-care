import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { CONSULT_KINDS, CONSULT_TERMS } from '../../shared/check.ts'
import { audit, fail, must, notify, one, pool, q, settings, track, tx, type Db, type Row } from '../core.ts'
import { idOf, need, text, uuid } from '../http.ts'
import { lockCheck } from './bookings.ts'

const A = ['admin', 'super_admin'], LIVE = ['received', 'contacted', 'forwarded'], KEEP_DAYS = 90
const lock = async (db: Db, id: string): Promise<Row> => must(await one('SELECT * FROM check_consults WHERE id=$1 FOR UPDATE', [id], db))
const current = (v: string) => { if (v !== CONSULT_TERMS) fail(409, 'terms_changed') }

/** 관리자가 다음 일을 해야 하는 신청: 새 신청, 제휴사 동의에 답이 온 신청 */
const TODO = `(c.status='received' OR (c.status='contacted' AND c.partner_answer IS NOT NULL))`
/** 전달한 뒤 고객이 취소해, 제휴사에 알려야 하는 신청 */
const TELL = `(c.status='cancelled' AND c.forwarded_at IS NOT NULL AND c.withdraw_told_at IS NULL)`
/** 고객의 예약 화면에 함께 보내는 상담 */
export const consultsOf = async (bookingId: string) => ({
  consult_open: (await settings()).check_consult_open === true,
  consults: await q('SELECT id,kind,call_time,note,status,partner_id,partner_name,partner_answer,share_report,forwarded_at,created_at FROM check_consults WHERE booking_id=$1 ORDER BY created_at DESC', [bookingId]),
})
export const consultTodo = async (): Promise<Row> => must(await one(`SELECT count(*) FILTER (WHERE ${TODO}) AS consults, count(*) FILTER (WHERE ${TELL}) AS consults_withdrawn FROM check_consults c`))
/** 끝난 지 90일이 지난 신청의 글을 지운다. 언제 무엇에 동의했는지는 남긴다 */
export const purgeConsults = async () => {
  await q(`UPDATE check_consults SET call_time='',note='',admin_note='',purged_at=now() WHERE purged_at IS NULL AND ended_at<now()-$1*interval '1 day'`, [KEEP_DAYS])
  await q(`UPDATE check_consults SET left_name=NULL,left_phone=NULL WHERE left_name IS NOT NULL AND ended_at<now()-$1*interval '1 day'`, [KEEP_DAYS])
}
/** 탈퇴. users의 이름과 번호를 지우기 전에 부른다 */
export async function forgetConsults(db: Db, userId: string) {
  // 이미 보냈거나 보냈을 수 있는 것만 이름과 번호를 남긴다. 제휴사에 지워 달라고 하려면 누구인지 알려야 한다
  await db.query(`UPDATE check_consults c SET left_name=u.name,left_phone=coalesce(u.phone,u.contact_phone) FROM users u WHERE c.user_id=$1 AND u.id=$1 AND c.partner_answer='yes' AND c.withdraw_told_at IS NULL`, [userId])
  await db.query(`UPDATE check_consults SET status='cancelled',ended_at=now() WHERE user_id=$1 AND (status=ANY($2) OR (status='closed' AND forwarded_at IS NOT NULL))`, [userId, LIVE])
  await db.query(`UPDATE check_consults SET call_time='',note='',admin_note='',purged_at=now() WHERE user_id=$1`, [userId])
}

export default async function (app: FastifyInstance) {
  app.post('/api/check/bookings/:id/consult', async (req) => {
    const u = need(req)
    const x = z.object({ kind: z.enum(CONSULT_KINDS), call_time: text(100), note: text(1000), agree: z.literal(true), version: z.string().max(40) }).parse(req.body)
    current(x.version)
    return tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.user_id !== u.id) fail(404, 'not_found')
      if ((await settings(db)).check_consult_open !== true) fail(409, 'consult_closed')
      if (!(await one('SELECT 1 FROM check_reports WHERE booking_id=$1', [b.id], db))) fail(409, 'invalid_transition')
      const c = must(await one('INSERT INTO check_consults (booking_id,user_id,kind,call_time,note,consent_version,is_test) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [b.id, u.id, x.kind, x.call_time, x.note, x.version, b.is_test], db))
      await track(db, 'check_consult_asked', u, b.id, { kind: x.kind })
      return c
    })
  })
  const mine = async (db: Db, userId: string, id: string, sent = false) => {
    const c = await lock(db, id)
    if (c.user_id !== userId) fail(404, 'not_found')
    if (!LIVE.includes(c.status) && !(sent && c.status === 'closed' && c.forwarded_at)) fail(409, 'invalid_transition')
    return c
  }
  /** 이미 전달했다면 상담이 끝난 뒤에도 취소할 수 있다 */
  app.post('/api/check/consults/:id/cancel', async (req) => {
    const u = need(req)
    await tx(async (db) => { const c = await mine(db, u.id, idOf(req), true); await db.query(`UPDATE check_consults SET status='cancelled',ended_at=now() WHERE id=$1`, [c.id]) })
    return { ok: true }
  })
  /** 회사 이름을 보고 하는 두 번째 동의. 그사이 회사가 바뀌었으면 받지 않는다 */
  app.post('/api/check/consults/:id/partner', async (req) => {
    const u = need(req)
    const x = z.object({ answer: z.enum(['yes', 'no']), partner_id: uuid, share_report: z.boolean(), version: z.string().max(40) }).parse(req.body)
    current(x.version)
    await tx(async (db) => {
      const c = await mine(db, u.id, idOf(req))
      if (c.partner_id !== x.partner_id) fail(409, 'terms_changed')
      if (c.partner_answer || c.forwarded_at) fail(409, 'invalid_transition')
      await db.query('UPDATE check_consults SET partner_answer=$2,partner_answered_at=now(),partner_consent_version=$3,share_report=$4 WHERE id=$1', [c.id, x.answer, x.version, x.answer === 'yes' && x.share_report])
    })
    return { ok: true }
  })

  app.get('/api/admin/check/consults', async (req) => {
    need(req, ...A)
    const f = z.object({ status: z.string().max(100).default('') }).parse(req.query)
    return q(`SELECT c.id,c.kind,c.status,c.partner_name,c.partner_answer,c.created_at,c.is_test,${TELL} AS tell,b.code,b.vehicle,coalesce(c.left_name,u.name) AS customer FROM check_consults c JOIN check_bookings b ON b.id=c.booking_id JOIN users u ON u.id=c.user_id
      WHERE $1='' OR ($1='todo' AND ${TODO}) OR ($1='withdrawn' AND ${TELL}) OR c.status=ANY(string_to_array($1,',')) ORDER BY (c.status='received') DESC, c.created_at DESC LIMIT 300`, [f.status])
  })
  app.get('/api/admin/check/consults/:id', async (req) => {
    const u = need(req, ...A)
    const c = must(await one('SELECT c.*,b.code,b.vehicle,coalesce(c.left_name,u.name) AS customer,coalesce(c.left_phone,u.phone,u.contact_phone) AS phone FROM check_consults c JOIN check_bookings b ON b.id=c.booking_id JOIN users u ON u.id=c.user_id WHERE c.id=$1', [idOf(req)]))
    await audit(pool, u.id, 'pii.read_consult', c.id, {}, req.ip)
    return c
  })
  app.post('/api/admin/check/consults/:id', async (req) => {
    const u = need(req, ...A)
    const x = z.object({ action: z.enum(['note', 'contacted', 'ask_partner', 'forwarded', 'closed', 'told']), partner_id: uuid.nullish(), admin_note: text(1000).optional() }).parse(req.body)
    await tx(async (db) => {
      const c = await lock(db, idOf(req)), live = LIVE.includes(c.status), set = (sql: string, args: unknown[] = []) => db.query(`UPDATE check_consults SET ${sql} WHERE id=$1`, [c.id, ...args])
      const allowed = { note: !c.purged_at, contacted: c.status === 'received', ask_partner: live && !c.forwarded_at, forwarded: (live || c.status === 'cancelled') && !c.forwarded_at, closed: live, told: c.status === 'cancelled' && !!c.forwarded_at && !c.withdraw_told_at }
      if (!allowed[x.action]) fail(409, 'invalid_transition')
      if (x.action === 'contacted') await set(`status='contacted'`)
      if (x.action === 'closed') await set(`status='closed',ended_at=now()`)
      if (x.action === 'told') await set('withdraw_told_at=now(),left_name=NULL,left_phone=NULL')
      if (x.action === 'forwarded') {
        if (c.partner_answer !== 'yes') fail(409, 'partner_consent_needed')
        // 보낸 뒤 기록하기 전에 고객이 취소했으면 취소는 그대로 두고 전달한 때만 적는다
        await set(live ? `status='forwarded',forwarded_at=now()` : 'forwarded_at=now()')
      }
      if (x.action === 'ask_partner') {
        const p = (await one('SELECT * FROM check_partners WHERE id=$1 AND active AND $2=ANY(kinds)', [x.partner_id ?? null, c.kind], db)) ?? fail(400, 'invalid_input')
        await set('partner_id=$2,partner_name=$3,partner_asked_at=now(),partner_answer=NULL,partner_answered_at=NULL,partner_consent_version=NULL,share_report=false', [p.id, p.name])
        const { code } = must(await one('SELECT code FROM check_bookings WHERE id=$1', [c.booking_id], db))
        await notify(db, c.user_id, 'check_consult_partner', { code, partner: p.name }, `/bookings/${c.booking_id}`)
      }
      if (x.admin_note != null) await set('admin_note=$2', [x.admin_note])
      await audit(db, u.id, `check_consult.${x.action}`, c.id, x.action === 'ask_partner' ? { partner_id: x.partner_id } : {}, req.ip)
    })
    return { ok: true }
  })

  const partner = z.object({ name: text(120, 2), kinds: z.array(z.enum(CONSULT_KINDS)).min(1).max(2), active: z.boolean() })
  app.get('/api/admin/check/partners', async (req) => { need(req, ...A); return q('SELECT id,name,kinds,active FROM check_partners ORDER BY active DESC, name') })
  app.post('/api/admin/check/partners', async (req) => {
    const u = need(req, ...A), x = partner.parse(req.body)
    const p = must(await one('INSERT INTO check_partners (name,kinds,active) VALUES ($1,$2,$3) RETURNING id', [x.name, x.kinds, x.active]))
    await audit(pool, u.id, 'check_partner.create', p.id, x, req.ip)
    return p
  })
  app.put('/api/admin/check/partners/:id', async (req) => {
    const u = need(req, ...A), x = partner.parse(req.body)
    must(await one('UPDATE check_partners SET name=$2,kinds=$3,active=$4 WHERE id=$1 RETURNING id', [idOf(req), x.name, x.kinds, x.active]))
    await audit(pool, u.id, 'check_partner.update', idOf(req), x, req.ip)
    return { ok: true }
  })
}
