import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { CHECK_ROW, checkEvents, lockCheck, moveCheck, refundFor, travelFee, viewFor } from './bookings.ts'
import { ALL_BRANDS, CHECK_ACTIVE, CHECK_CLASSES, CHECK_EQUIPMENT, CHECK_TZ, EXPERT_MIN_YEARS } from '../../shared/check.ts'
import { addDays, audit, fail, localToUtc, must, one, pool, q, settings, track, tx, type Db, type Row } from '../core.ts'
import { alertAdmins } from '../alert.ts'
import { attach, fileIds, filesOf } from '../files.ts'
import { afterOf } from './after.ts'
import { bank, payOf, paysOf, saveBank } from './payouts.ts'
import { agreePro, needPro } from './terms.ts'
import { day, idOf, money, need, regionFor, text, uuid } from '../http.ts'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const profile = z.object({
  intro: text(1000, 5), notice: text(1000).default(''), career_years: z.number().int().min(EXPERT_MIN_YEARS).max(70), career: text(2000, 2), certificates: text(1000).default(''),
  brands: z.array(text(40, 1)).max(40).default([]).transform((b) => b.includes(ALL_BRANDS) ? [ALL_BRANDS] : b), equipment: z.array(z.enum(CHECK_EQUIPMENT)).max(20).default([]), excluded_classes: z.array(z.enum(CHECK_CLASSES)).max(4).default([]),
  ev: z.boolean().default(false),
})
const schedule = z.object({
  hours: z.record(z.string().regex(/^[0-6]$/), z.tuple([time, time]).refine(([a, c]) => a < c)), closed_dates: z.array(day).max(120),
  regions: z.array(z.object({ region_id: z.number().int(), travel_fee: money })).min(1).max(60).refine((r) => new Set(r.map((x) => x.region_id)).size === r.length),
})
async function saveSchedule(db: Db, id: string, b: z.infer<typeof schedule>) {
  const { check_travel_max: max } = await settings(db)
  if (b.regions.some((r) => r.travel_fee > max)) fail(400, 'travel_fee_high')
  await db.query('UPDATE check_experts SET hours=$2, closed_dates=$3 WHERE id=$1', [id, JSON.stringify(b.hours), b.closed_dates])
  // 운영팀이 중지한 지역도 이미 등록한 전문가의 설정은 남겨 둔다
  const held = new Set((await q('SELECT region_id FROM check_expert_regions WHERE expert_id=$1', [id], db)).map((r) => r.region_id))
  await db.query('DELETE FROM check_expert_regions WHERE expert_id=$1', [id])
  for (const r of b.regions) {
    if (!held.has(r.region_id)) await regionFor('check', r.region_id, db)
    await db.query('INSERT INTO check_expert_regions VALUES ($1,$2,$3)', [id, r.region_id, r.travel_fee])
  }
}
/** 심사할 전문가가 생기면 관리자에게 알린다 */
const toReview = (id: string) => `/admin/check/experts?id=${id}`
// 심사의 근거가 되는 항목: 바꾸면 다시 심사한다
const REVIEWED = ['career_years', 'career', 'certificates'] as const

export async function expertOf(req: FastifyRequest) {
  const u = need(req)
  return { u, expert: must(await one('SELECT * FROM check_experts WHERE user_id=$1', [u.id]), 'no_expert') }
}
export const expertRegions = (id: string) => q(`SELECT r.region_id, ${travelFee('r')} AS travel_fee, g.name_ko, g.name_vi FROM check_expert_regions r JOIN regions g ON g.id=r.region_id WHERE r.expert_id=$1 ORDER BY g.sort`, [id])

export default async function (app: FastifyInstance) {
  app.post('/api/check/pro/apply', async (req) => {
    const u = need(req)
    const { certs, docs, photo, schedule: plan, bank: account, agree, ...b } = profile.extend({ certs: fileIds, docs: fileIds, photo: uuid.nullish(), schedule: schedule.nullish(), bank: bank.nullish(), agree: z.union([z.literal(true), z.array(z.string().max(40)).max(10)]).optional() }).parse(req.body)
    const cols = Object.keys(b) as (keyof typeof b)[]
    const done = await tx(async (db) => {
      await db.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [u.id])
      const mine = await one('SELECT id,status FROM check_experts WHERE user_id=$1', [u.id], db)
      if (mine && !['needs_info', 'rejected'].includes(mine.status)) fail(409, 'already_applied')
      // 화면에서 실제로 보고 동의한 것만 남긴다. 예전 화면은 무엇에 동의했는지 보내지 않으므로(true) 새로 고치게 한다
      const left = await needPro(u.id, db), seen = Array.isArray(agree) ? agree : []
      if (left.some((d) => !seen.includes(d))) fail(400, 'pro_agree_required')
      await agreePro(db, u.id, left)
      const id: string = mine
        ? (await db.query(`UPDATE check_experts SET status='applied', ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')} WHERE id=$1`, [mine.id, ...cols.map((c) => b[c])]), mine.id)
        : must(await one(`INSERT INTO check_experts (user_id,is_test,${cols.join(',')}) VALUES ($1,$2,${cols.map((_, i) => `$${i + 3}`).join(',')}) RETURNING id`, [u.id, u.is_test, ...cols.map((c) => b[c])], db)).id
      await attach(db, certs, u.id, 'expert_cert', id)
      await attach(db, docs, u.id, 'expert_doc', id)
      // 정비 자격증이나 경력증명서 가운데 하나는 꼭 있어야 한다. 졸업증명서와 기타 서류는 선택
      if (!(await one(`SELECT 1 FROM files WHERE kind='expert_cert' AND ref_id=$1`, [id], db))) fail(400, 'cert_required')
      if (photo) await attach(db, [photo], u.id, 'expert_photo', id)
      if (plan) await saveSchedule(db, id, plan)
      if (account) await saveBank(db, u.id, id, account, req.ip)
      await track(db, 'check_expert_applied', u, id)
      await alertAdmins(db, 'check_admin_applied', {}, toReview(id))
      return { id }
    })
    return done
  })
  app.get('/api/check/pro/agreed', async (req) => ({ need: await needPro(need(req).id) }))
  /** 서약서가 생기기 전부터 활동한 전문가의 서약. 한 사람에 한 번만 남는다 */
  app.post('/api/check/pro/pledge', async (req) => {
    const u = need(req)
    z.object({ agree: z.literal(true) }).parse(req.body)
    await expertOf(req)
    await tx(async (db) => {
      await db.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [u.id])
      if ((await needPro(u.id, db)).includes('pro_pledge')) await agreePro(db, u.id, ['pro_pledge'])
    })
    return { ok: true }
  })
  app.get('/api/check/pro/profile', async (req) => {
    const { expert } = await expertOf(req)
    return { expert, regions: await expertRegions(expert.id), certs: await filesOf('expert_cert', expert.id), docs: await filesOf('expert_doc', expert.id), photos: await filesOf('expert_photo', expert.id) }
  })
  app.put('/api/check/pro/profile', async (req) => {
    const { u, expert } = await expertOf(req)
    const { certs, docs, photo, ...b } = profile.extend({ certs: fileIds, docs: fileIds, photo: uuid.nullish() }).parse(req.body)
    const cols = Object.keys(b) as (keyof typeof b)[]
    const changed = REVIEWED.filter((k) => b[k] !== expert[k])
    await tx(async (db) => {
      await db.query(`UPDATE check_experts SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')}${changed.length ? `, status=CASE WHEN status='approved' THEN 'reviewing' ELSE status END` : ''} WHERE id=$1`, [expert.id, ...cols.map((c) => b[c])])
      await attach(db, certs, u.id, 'expert_cert', expert.id)
      await attach(db, docs, u.id, 'expert_doc', expert.id)
      if (photo && !(await one('SELECT 1 FROM files WHERE id=$1 AND ref_id=$2', [photo, expert.id], db))) await attach(db, [photo], u.id, 'expert_photo', expert.id)
      if (changed.length) await audit(db, u.id, 'check_expert.profile_changed', expert.id, Object.fromEntries(changed.map((k) => [k, [expert[k], b[k]]])), req.ip)
      if (changed.length && expert.status === 'approved') await alertAdmins(db, 'check_admin_applied', {}, toReview(expert.id))
    })
    return { ok: true, review: changed.length > 0 }
  })
  app.put('/api/check/pro/photo', async (req) => {
    const { u, expert } = await expertOf(req)
    const { photo } = z.object({ photo: uuid }).parse(req.body)
    await tx((db) => attach(db, [photo], u.id, 'expert_photo', expert.id))
    return { ok: true }
  })
  app.put('/api/check/pro/schedule', async (req) => {
    const { expert } = await expertOf(req)
    const b = schedule.parse(req.body)
    await tx((db) => saveSchedule(db, expert.id, b))
    return { ok: true }
  })

  // 예약함. 끝난 예약에는 지급 상태를 함께 준다
  const cards = async (rows: Row[]): Promise<Row[]> => { const pays = await paysOf(pool, rows.map((b) => b.id)); return rows.map((b) => ({ ...viewFor(b, 'expert'), pay: pays.get(b.id) ?? null })) }
  app.get('/api/check/pro/bookings', async (req) => {
    const { expert } = await expertOf(req)
    // 끝난 예약이 많아도 진행 중인 예약은 빠지지 않는다. 오래된 것은 진행 이력에서 찾는다
    return cards(await q(`${CHECK_ROW} WHERE b.expert_id=$1 ORDER BY (b.status=ANY($2)) DESC, b.slot_start DESC LIMIT 200`, [expert.id, CHECK_ACTIVE]))
  })
  // 진행 이력: 달과 검색어로 찾고, 예약마다 언제 무엇이 바뀌었는지 함께 준다
  app.get('/api/check/pro/history', async (req) => {
    const { expert } = await expertOf(req)
    const f = z.object({ month: z.union([z.literal(''), z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/)]).default(''), q: text(60).default('') }).parse(req.query)
    const from = f.month ? localToUtc(f.month + '-01', '00:00', CHECK_TZ) : null, to = f.month ? localToUtc(addDays(f.month + '-28', 4).slice(0, 7) + '-01', '00:00', CHECK_TZ) : null
    const rows = await q(`${CHECK_ROW} WHERE b.expert_id=$1 AND ($2::timestamptz IS NULL OR (b.slot_start>=$2 AND b.slot_start<$3))
      AND ($4='' OR strpos(lower(concat_ws(' ', b.code, b.vehicle->>'make', b.vehicle->>'model', b.vehicle->>'year', cu.name)), lower($4))>0) ORDER BY b.slot_start DESC LIMIT 101`, [expert.id, from, to, f.q])
    const events = await q('SELECT booking_id,from_status,to_status,actor_role,note,at FROM check_booking_events WHERE booking_id=ANY($1) ORDER BY id', [rows.map((b) => b.id)])
    return { more: rows.length > 100, rows: (await cards(rows.slice(0, 100))).map((b) => ({ ...b, events: events.filter((e) => e.booking_id === b.id) })) }
  })
  app.get('/api/check/pro/bookings/:id', async (req) => {
    const { expert } = await expertOf(req)
    const b = must(await one(`${CHECK_ROW} WHERE b.id=$1 AND b.expert_id=$2`, [idOf(req), expert.id]))
    return { booking: viewFor(b, 'expert'), events: await checkEvents(b.id), pay: await payOf(pool, b.id), ...await afterOf(b.id) }
  })
  const mine = async (db: Db, expertId: string, id: string) => {
    const b = await lockCheck(db, id)
    if (b.expert_id !== expertId) fail(404, 'not_found')
    return b
  }
  app.post('/api/check/pro/bookings/:id/accept', async (req) => {
    const { u, expert } = await expertOf(req)
    await tx(async (db) => {
      const b = await mine(db, expert.id, idOf(req))
      if (expert.status !== 'approved') fail(409, 'expert_inactive')
      if (b.accept_by < new Date()) fail(409, 'invalid_transition')
      await moveCheck(db, b, 'accepted', 'expert', u)
    })
    return { ok: true }
  })
  app.post('/api/check/pro/bookings/:id/decline', async (req) => {
    const { u, expert } = await expertOf(req)
    const { reason } = z.object({ reason: text(300, 2) }).parse(req.body)
    await tx(async (db) => {
      const b = await mine(db, expert.id, idOf(req))
      if (b.status !== 'requested') fail(409, 'invalid_transition')
      await moveCheck(db, b, 'cancelled', 'expert', u, {}, reason)
    })
    return { ok: true }
  })
  app.post('/api/check/pro/bookings/:id/cancel', async (req) => {
    const { u, expert } = await expertOf(req)
    const { reason } = z.object({ reason: text(300, 2) }).parse(req.body)
    await tx(async (db) => {
      const b = await mine(db, expert.id, idOf(req))
      if (!['accepted', 'confirmed'].includes(b.status)) fail(409, 'invalid_transition')
      await moveCheck(db, b, 'cancelled', 'expert', u, { refund_due: (await refundFor(db, b, 'expert')).refund }, reason)
    })
    return { ok: true }
  })
}
