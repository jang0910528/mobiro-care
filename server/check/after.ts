import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { CHECK_TZ } from '../../shared/check.ts'
import { REVIEW_KEYWORDS, REVIEW_PHOTOS, REVIEW_SOURCES } from '../../shared/inspection.ts'
import { audit, fail, must, notify, one, pool, q, track, tx, type Db } from '../core.ts'
import { attach, dropFiles, fileIds, filesOf, unlinkAll } from '../files.ts'
import { day, idOf, money, need, needElevated, text } from '../http.ts'
import { ANSWERED, expertUser, lockCheck, moveCheck, netPaid } from './bookings.ts'
import { expertOf } from './expert.ts'
import { requestRevision } from './inspection.ts'
import { setPay } from './payouts.ts'

const A = ['admin', 'super_admin']
const PICS = `(SELECT coalesce(json_agg(json_build_object('id',f.id,'mime',f.mime) ORDER BY f.created_at),'[]') FROM files f WHERE f.kind='check_review' AND f.ref_id=r.id) AS photos`
const WROTE = z.object({ rating: z.number().int().min(1).max(5), keywords: z.array(z.enum(REVIEW_KEYWORDS)).max(3), body: text(2000), share_result: z.boolean(), photos: fileIds.pipe(z.array(z.string()).max(REVIEW_PHOTOS)) })
// 관리자가 올리는 후기. 실제 고객에게 받았고 공개에 동의했다는 확인이 있어야 한다
const MANUAL = z.object({ name: text(60, 1), make: text(40, 1), model: text(60, 1), year: z.number().int().min(1980).max(2100).nullish(), expert_id: z.uuid().nullish(), rating: z.number().int().min(1).max(5), keywords: z.array(z.enum(REVIEW_KEYWORDS)).max(3), body: text(2000, 2), photos: WROTE.shape.photos, source: z.enum(REVIEW_SOURCES), date: day, confirmed: z.literal(true) })
/** 후기의 사진을 고른 것으로 맞춘다. 뺀 사진의 경로를 돌려주고, 디스크에서는 커밋 뒤에 지운다 */
async function setPics(db: Db, id: string, owner: string, ids: string[]) {
  const had = (await filesOf('check_review', id, db)).map((f) => f.id as string)
  await attach(db, ids.filter((x) => !had.includes(x)), owner, 'check_review', id)
  return dropFiles(db, had.filter((x) => !ids.includes(x)))
}
/** 예약 상세에 함께 보여 주는 문제 제기와 후기 */
export async function afterOf(id: string) {
  const dispute = await one(`SELECT reason,created_at,reply,replied_at,outcome,refund,note,resolved_at,unsolved_at,unsolved_note,(SELECT coalesce(json_agg(f.id ORDER BY f.created_at),'[]') FROM files f WHERE f.kind='check_dispute' AND f.ref_id=d.booking_id) AS photos FROM check_disputes d WHERE booking_id=$1`, [id])
  const review = await one(`SELECT r.id,r.rating,r.keywords,r.body,r.share_result,r.reply,r.status,r.hide_reason,r.created_at,r.edited_at,${PICS} FROM check_reviews r WHERE r.booking_id=$1`, [id])
  return { dispute: dispute ?? null, review: review ?? null }
}

export default async function (app: FastifyInstance) {
  // 문제 제기. 모두 예약 행을 먼저 잠근다
  app.post('/api/check/bookings/:id/dispute', async (req) => {
    const u = need(req)
    const x = z.object({ reason: text(2000, 5), photos: fileIds }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.user_id !== u.id) fail(404, 'not_found')
      if (b.status !== 'completed' || await one('SELECT 1 FROM check_disputes WHERE booking_id=$1', [b.id], db)) fail(409, 'invalid_transition')
      const i = must(await one('SELECT dispute_until FROM check_inspections WHERE booking_id=$1', [b.id], db))
      if (i.dispute_until < new Date()) fail(409, 'dispute_closed')
      await db.query('INSERT INTO check_disputes (booking_id,reason) VALUES ($1,$2)', [b.id, x.reason])
      await attach(db, x.photos, u.id, 'check_dispute', b.id)
      await moveCheck(db, b, 'disputed', 'customer', u)
    })
    return { ok: true }
  })
  app.post('/api/check/pro/bookings/:id/dispute-reply', async (req) => {
    const { expert } = await expertOf(req)
    const { reply } = z.object({ reply: text(2000, 2) }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.expert_id !== expert.id) fail(404, 'not_found')
      if (b.status !== 'disputed') fail(409, 'invalid_transition')
      await db.query('UPDATE check_disputes SET reply=$2, replied_at=now() WHERE booking_id=$1', [b.id, reply])
      await notify(db, b.user_id, 'check_dispute_replied', { code: b.code }, `/bookings/${b.id}`)
    })
    return { ok: true }
  })
  // 고객의 확인. 해결됐으면 바로 끝나고, 아니면 관리자가 정한다. 환불은 관리자만 정한다
  app.post('/api/check/bookings/:id/dispute-result', async (req) => {
    const u = need(req)
    const x = z.object({ solved: z.boolean(), note: text(1000).default('') }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.user_id !== u.id) fail(404, 'not_found')
      if (b.status !== 'disputed') fail(409, 'invalid_transition')
      const d = must(await one(`SELECT d.unsolved_at, ${ANSWERED} IS NOT NULL AS answered FROM check_disputes d WHERE booking_id=$1`, [b.id], db))
      const link = `/pro/bookings/${b.id}`
      if (x.solved) {
        await moveCheck(db, b, 'completed', 'customer', u, {}, '', true)
        await db.query(`UPDATE check_disputes SET outcome='solved',resolved_by=$2,resolved_at=now() WHERE booking_id=$1`, [b.id, u.id])
        return notify(db, await expertUser(db, b.expert_id), 'check_dispute_solved', { code: b.code }, link)
      }
      if (!d.answered || d.unsolved_at) fail(409, 'invalid_transition')
      await db.query('UPDATE check_disputes SET unsolved_at=now(),unsolved_note=$2 WHERE booking_id=$1', [b.id, x.note])
      await notify(db, await expertUser(db, b.expert_id), 'check_dispute_unsolved', { code: b.code }, link)
    })
    return { ok: true }
  })
  app.post('/api/admin/check/bookings/:id/resolve', async (req) => {
    const x = z.object({ outcome: z.enum(['keep', 'revise', 'refund']), refund: money, pay: money.nullish(), note: text(1000, 2) }).refine((v) => (v.outcome === 'refund') === (v.refund > 0)).parse(req.body)
    const u = x.outcome === 'refund' || x.pay != null ? needElevated(req, ...A) : need(req, ...A)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.status !== 'disputed') fail(409, 'invalid_transition')
      if (b.pay_override != null) needElevated(req, ...A) // 전에 정한 금액이 바뀌거나 풀린다
      // 이미 돌려주기로 한 초과 입금분을 뺀 나머지 안에서만 정한다
      const held = await netPaid(db, b.id) - b.refund_due
      if (x.refund > held) fail(409, 'refund_exceeds')
      if (x.outcome === 'revise') await requestRevision(db, b, x.note, u, req.ip)
      await moveCheck(db, b, x.refund === held && held > 0 ? 'cancelled' : 'completed', 'admin', u, { refund_due: b.refund_due + x.refund, refund_agreed: b.refund_agreed + x.refund }, x.note, true)
      await setPay(db, b, x.pay ?? null, x.note)
      await db.query('UPDATE check_disputes SET outcome=$2,refund=$3,note=$4,resolved_by=$5,resolved_at=now() WHERE booking_id=$1', [b.id, x.outcome, x.refund, x.note, u.id])
      const type = `check_dispute_${x.outcome}`
      await notify(db, b.user_id, type, { code: b.code, note: x.note }, `/bookings/${b.id}`)
      await notify(db, await expertUser(db, b.expert_id), type, { code: b.code, note: x.note }, `/pro/bookings/${b.id}`)
      await audit(db, u.id, 'check_dispute.resolve', b.id, x, req.ip)
    })
    return { ok: true }
  })

  // 후기
  app.post('/api/check/bookings/:id/review', async (req) => {
    const u = need(req)
    const x = WROTE.parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.user_id !== u.id) fail(404, 'not_found')
      if (b.status !== 'completed') fail(409, 'invalid_transition')
      const r = await one('INSERT INTO check_reviews (booking_id,expert_id,user_id,rating,keywords,body,share_result) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [b.id, b.expert_id, u.id, x.rating, [...new Set(x.keywords)], x.body, x.share_result], db)
      await setPics(db, r!.id, u.id, x.photos)
      await track(db, 'check_reviewed', u, b.id)
      await notify(db, await expertUser(db, b.expert_id), 'check_review_received', { code: b.code }, `/pro/bookings/${b.id}`)
    })
    return { ok: true }
  })
  // 쓴 고객이 고친다. 숨긴 후기는 고칠 수 없고, 고치면 전문가가 다시 신고할 수 있다
  app.put('/api/check/bookings/:id/review', async (req) => {
    const u = need(req), x = WROTE.parse(req.body)
    await unlinkAll(await tx(async (db) => {
      const r = must(await one('SELECT id,status FROM check_reviews WHERE booking_id=$1 AND user_id=$2 FOR UPDATE', [idOf(req), u.id], db))
      if (r.status === 'hidden') fail(409, 'invalid_transition')
      await db.query(`UPDATE check_reviews SET rating=$2,keywords=$3,body=$4,share_result=$5,edited_at=now(),report_reason=CASE WHEN status='reported' THEN report_reason END WHERE id=$1`, [r.id, x.rating, [...new Set(x.keywords)], x.body, x.share_result])
      return setPics(db, r.id, u.id, x.photos)
    }))
    return { ok: true }
  })
  app.post('/api/check/pro/reviews/:id/reply', async (req) => {
    const { expert } = await expertOf(req)
    const { reply } = z.object({ reply: text(1000, 2) }).parse(req.body)
    await tx(async (db) => {
      const r = must(await one('SELECT r.*,b.code FROM check_reviews r JOIN check_bookings b ON b.id=r.booking_id WHERE r.id=$1 AND r.expert_id=$2 FOR UPDATE OF r', [idOf(req), expert.id], db))
      if (r.reply) fail(409, 'invalid_transition')
      await db.query('UPDATE check_reviews SET reply=$2, replied_at=now() WHERE id=$1', [r.id, reply])
      await notify(db, r.user_id, 'check_review_replied', { code: r.code }, `/bookings/${r.booking_id}`)
    })
    return { ok: true }
  })
  app.post('/api/check/pro/reviews/:id/report', async (req) => {
    const { expert } = await expertOf(req)
    const { reason } = z.object({ reason: text(500, 2) }).parse(req.body)
    const r = must(await one('SELECT id,status FROM check_reviews WHERE id=$1 AND expert_id=$2', [idOf(req), expert.id]))
    // 관리자가 이미 판단한 후기는 다시 신고할 수 없다
    if (!await one(`UPDATE check_reviews SET status='reported', report_reason=$2 WHERE id=$1 AND status='visible' AND report_reason IS NULL RETURNING id`, [r.id, reason])) fail(409, 'invalid_transition')
    return { ok: true }
  })
  app.get('/api/admin/check/reviews', async (req) => {
    need(req, ...A)
    const f = z.object({ status: z.enum(['', 'visible', 'reported', 'hidden']).default(''), rating: z.coerce.number().int().min(1).max(5).optional(), expert: z.uuid().optional() }).parse(req.query)
    return q(`SELECT r.*, b.code, coalesce(r.manual->>'name',cu.name) AS customer, eu.name AS expert, ${PICS} FROM check_reviews r LEFT JOIN check_bookings b ON b.id=r.booking_id LEFT JOIN users cu ON cu.id=r.user_id LEFT JOIN check_experts e ON e.id=r.expert_id LEFT JOIN users eu ON eu.id=e.user_id
      WHERE ($1='' OR r.status=$1) AND ($2::int IS NULL OR r.rating=$2) AND ($3::uuid IS NULL OR r.expert_id=$3) ORDER BY (r.status='reported') DESC, r.created_at DESC LIMIT 300`, [f.status, f.rating ?? null, f.expert ?? null])
  })
  // 앱 밖(Zalo, 전화 등)에서 받은 후기를 올린다. 화면에는 모비로가 올렸다고 표시하고, 전문가의 평균 별점에는 넣지 않는다
  const save = async (req: FastifyRequest, id?: string) => {
    const u = need(req, ...A), { name, make, model, year, source, photos, confirmed, ...x } = MANUAL.parse(req.body)
    if (x.date > new Date().toLocaleDateString('sv-SE', { timeZone: CHECK_TZ })) fail(400, 'review_future')
    if (x.expert_id) must(await one('SELECT id FROM check_experts WHERE id=$1 AND NOT is_test', [x.expert_id]))
    const row = [x.expert_id ?? null, x.rating, [...new Set(x.keywords)], x.body, { name, make, model, year: year ?? null, source }, `${x.date}T12:00:00+07:00`]
    let made = id
    await unlinkAll(await tx(async (db) => {
      const r = id ? must(await one('UPDATE check_reviews SET expert_id=$1,rating=$2,keywords=$3,body=$4,manual=$5,created_at=$6 WHERE id=$7 AND manual IS NOT NULL RETURNING id', [...row, id], db))
        : await one('INSERT INTO check_reviews (expert_id,rating,keywords,body,manual,created_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', row, db)
      made = r!.id
      await audit(db, u.id, id ? 'check_review.edit' : 'check_review.add', r!.id, { source, rating: x.rating, expert_id: x.expert_id ?? null, confirmed }, req.ip)
      return setPics(db, r!.id, u.id, photos)
    }))
    return { id: made }
  }
  app.post('/api/admin/check/reviews', (req) => save(req))
  app.put('/api/admin/check/reviews/:id', (req) => save(req, idOf(req)))
  app.post('/api/admin/check/reviews/:id', async (req) => {
    const u = need(req, ...A)
    const x = z.object({ hidden: z.boolean(), reason: text(500) }).parse(req.body)
    if (x.hidden && !x.reason) fail(400, 'reason_required')
    must(await one('UPDATE check_reviews SET status=$2, hide_reason=$3 WHERE id=$1 RETURNING id', [idOf(req), x.hidden ? 'hidden' : 'visible', x.hidden ? x.reason : null]))
    await audit(pool, u.id, 'check_review.moderate', idOf(req), x, req.ip)
    return { ok: true }
  })
}
