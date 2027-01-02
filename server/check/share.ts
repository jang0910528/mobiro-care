import { LANGS } from '../../shared/lang.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { scrub } from '../../shared/guard.ts'
import { digest, PLATE_PHOTOS } from '../../shared/inspection.ts'
import { audit, fail, hmac, must, notify, one, pool, q, safeEq, settings, track, tx, type Db, type Row } from '../core.ts'
import { sendFile } from '../files.ts'
import { idOf, need, uuid } from '../http.ts'
import { lockCheck } from './bookings.ts'
import { editionOf, reportFor, roomOf } from './inspection.ts'
import { reportPdf } from './pdf.ts'
import { modelOf } from './models3d.ts'

const LIVE = 'revoked_at IS NULL AND expires_at>now()', MAX = 5
/** 고객이 고를 수 있는 기간(일). 처음에 골라 둘 값은 관리자가 정한다 */
export const SHARE_DAYS = [1, 7, 30] as const
const A = ['admin', 'super_admin'] as const
const sharing = async (db?: Db) => (await settings(db)).check_share_open !== false
const signOf = (id: string) => hmac('check-share:' + id).slice(0, 40)
const tokenOf = (id: string) => id.replaceAll('-', '') + signOf(id)
/** 주소의 서명이 맞는 링크 id */
function idFrom(token: string): string {
  const m = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})([0-9a-f]{40})$/.exec(token) ?? fail(404, 'share_closed')
  const id = m.slice(1, 6).join('-')
  return safeEq(signOf(id), m[6]) ? id : fail(404, 'share_closed')
}
/** 로그인하지 않은 사람에게 보여 줄 내용만 골라 담는다. photos가 없으면 공유할 수 있는 사진 전부 */
async function sharedView(bookingId: string, photos?: string[]) {
  const d = await reportFor(bookingId), r = d.report!, c = r.content
  const b = must(await one(`SELECT b.address,b.seller_name,b.seller_phone,b.code,cu.name AS customer,coalesce(cu.phone,cu.contact_phone) AS phone,eu.name AS expert,coalesce(eu.phone,eu.contact_phone) AS expert_phone FROM check_bookings b JOIN users cu ON cu.id=b.user_id JOIN check_experts e ON e.id=b.expert_id JOIN users eu ON eu.id=e.user_id WHERE b.id=$1`, [bookingId]))
  const hide = (s: string) => scrub(s, [b.seller_name, b.seller_phone, b.customer, b.phone, b.expert_phone, b.address, b.code, r.private.plate, r.private.vin])
  const ok = photos && new Set(photos), pick = (ids: string[]) => (ok ? ids.filter((x) => ok.has(x)) : ids)
  const sections = c.sections.map((s: Row) => ({ ...s, items: s.items.map((i: Row) => ({ ...i, note: hide(i.note), ...(i.measure ? { measure: hide(i.measure) } : {}), photos: pick(i.photos) })) }))
  const base = c.base_photos.filter((p: Row) => !PLATE_PHOTOS.includes(p.item) && pick([p.file]).length)
  const { make, model, year, fuel, mileage } = c.vehicle, v = c.inspected_vehicle, tr = d.translation
  const content = { checklist: c.checklist, vehicle: { make, model, year, fuel, mileage }, inspected_vehicle: { make: v.make, model: v.model, year: v.year, fuel: v.fuel, ...(v.gear ? { gear: v.gear } : {}), ...(v.color ? { color: v.color } : {}) }, odometer: c.odometer, inspected_at: c.inspected_at, summary: hide(c.summary), lang: c.lang, sections, base_photos: base, skipped: c.skipped ?? [], result: c.result }
  // 지역은 차가 있는 곳을 짐작하게 하므로 싣지 않는다
  const { region_ko: _k, region_vi: _v, ...showroom } = roomOf(content as any, {})
  return {
    showroom: { ...showroom, model: await modelOf(bookingId) }, report: { edition: r.edition, at: r.at, reason: hide(r.reason), content }, changed: d.changed, drawn: d.drawn, expert: b.expert as string,
    translation: tr && { lang: tr.lang, texts: { summary: hide(tr.texts.summary ?? ''), reason: hide(tr.texts.reason ?? ''), notes: Object.fromEntries(Object.entries(tr.texts.notes ?? {}).map(([k, x]) => [k, hide(x as string)])) } },
    photos: [...base.map((p: Row) => p.file), ...digest(sections).all.flatMap((i) => i.photos)] as string[],
  }
}
const open = async (token: string): Promise<Row> => must(!await sharing() ? null : await one(`SELECT s.* FROM check_shares s JOIN check_bookings b ON b.id=s.booking_id JOIN users u ON u.id=b.user_id WHERE s.id=$1 AND s.${LIVE.replace('expires', 's.expires')} AND u.status='active'`, [idFrom(token)]), 'share_closed')
/** 탈퇴: 남은 링크를 닫는다 */
export const closeShares = (db: Db, userId: string) => db.query('UPDATE check_shares SET revoked_at=now() WHERE revoked_at IS NULL AND booking_id IN (SELECT id FROM check_bookings WHERE user_id=$1)', [userId])

/** 관리자가 보는 예약의 공유 링크 */
export const sharesOf = (bookingId: string) => q(`SELECT id,created_at,expires_at,revoked_at,views,seen_at,cardinality(photos) AS photos, CASE WHEN closed_by IS NOT NULL THEN 'closed' WHEN revoked_at IS NOT NULL THEN 'cancelled' WHEN expires_at<=now() THEN 'expired' ELSE 'open' END AS state FROM check_shares WHERE booking_id=$1 ORDER BY created_at DESC LIMIT 30`, [bookingId])

export default async function (app: FastifyInstance) {
  const own = async (req: FastifyRequest) => { const u = need(req); return { u, b: must(await one('SELECT id,code FROM check_bookings WHERE id=$1 AND user_id=$2', [idOf(req), u.id])) } }
  const quiet = (reply: FastifyReply) => reply.header('x-robots-tag', 'noindex, nofollow').header('cache-control', 'private, no-store').header('referrer-policy', 'no-referrer')
  app.get('/api/check/bookings/:id/report.pdf', async (req, reply) => {
    const { lang } = z.object({ lang: z.enum(LANGS).optional() }).parse(req.query)
    const { u, b } = await own(req)
    const pdf = await reportPdf(await reportFor(b.id, editionOf(req)), lang ?? u.lang, b.code)
    await track(pool, 'check_report_pdf', u, b.id)
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="mobiro-check-${b.code}.pdf"`).header('cache-control', 'private, no-store').send(pdf)
  })
  app.get('/api/check/bookings/:id/share-preview', async (req) => { const { b } = await own(req), s = await settings(); return { ...await sharedView(b.id), open: s.check_share_open !== false, days: s.check_share_days } })
  app.get('/api/check/bookings/:id/shares', async (req) => {
    const { b } = await own(req)
    return (await q(`SELECT id,edition,expires_at,created_at,views,seen_at,cardinality(photos) AS photos,edition<(SELECT max(edition) FROM check_reports WHERE booking_id=$1) AS stale FROM check_shares WHERE booking_id=$1 AND ${LIVE} ORDER BY created_at DESC`, [b.id])).map((s) => ({ ...s, token: tokenOf(s.id) }))
  })
  app.post('/api/check/bookings/:id/shares', async (req) => {
    const x = z.object({ days: z.literal(SHARE_DAYS), photos: z.array(uuid).max(200) }).parse(req.body)
    const { u, b } = await own(req)
    if (!await sharing()) fail(409, 'share_off')
    const v = await sharedView(b.id), can = new Set(v.photos)
    if (!x.photos.every((p) => can.has(p))) fail(400, 'invalid_file')
    const s = await tx(async (db) => {
      await lockCheck(db, b.id)
      if (must(await one(`SELECT count(*) n FROM check_shares WHERE booking_id=$1 AND ${LIVE}`, [b.id], db)).n >= MAX) fail(409, 'too_many_shares')
      return must(await one(`INSERT INTO check_shares (booking_id,edition,photos,expires_at) VALUES ($1,$2,$3,now()+$4*interval '1 day') RETURNING id,expires_at`, [b.id, v.report.edition, x.photos, x.days], db))
    })
    await track(pool, 'check_share_created', u, b.id, { days: x.days })
    return { ...s, token: tokenOf(s.id) }
  })
  app.delete('/api/check/bookings/:id/shares/:share', async (req) => {
    const { b } = await own(req)
    must(await one('UPDATE check_shares SET revoked_at=COALESCE(revoked_at,now()) WHERE id=$1 AND booking_id=$2 RETURNING id', [uuid.parse((req.params as any).share), b.id]))
    return { ok: true }
  })
  /** 다시 발급: 앞의 주소를 바로 닫고 같은 사진과 기간으로 새 주소를 만든다 */
  app.post('/api/check/bookings/:id/shares/:share/renew', async (req) => {
    const { u, b } = await own(req), old = uuid.parse((req.params as any).share)
    if (!await sharing()) fail(409, 'share_off')
    const v = await sharedView(b.id)
    const s = await tx(async (db) => {
      await lockCheck(db, b.id)
      const x = must(await one(`UPDATE check_shares SET revoked_at=now() WHERE id=$1 AND booking_id=$2 AND ${LIVE} RETURNING photos,expires_at-created_at AS span`, [old, b.id], db), 'share_closed')
      return must(await one('INSERT INTO check_shares (booking_id,edition,photos,expires_at) VALUES ($1,$2,$3,now()+$4::interval) RETURNING id,expires_at', [b.id, v.report.edition, x.photos.filter((p: string) => v.photos.includes(p)), x.span], db))
    })
    await track(pool, 'check_share_renewed', u, b.id)
    return { ...s, token: tokenOf(s.id) }
  })
  /** 관리자: 주소는 보여 주지 않고 상태만 본다. 닫으면 되돌릴 수 없고 고객에게 알린다 */
  app.delete('/api/admin/check/bookings/:id/shares/:share', async (req) => {
    const u = need(req, ...A), x = z.object({ reason: z.string().trim().min(2).max(300) }).parse(req.body)
    await tx(async (db) => {
      const b = must(await one('SELECT id,code,user_id FROM check_bookings WHERE id=$1', [idOf(req)], db))
      const s = must(await one(`UPDATE check_shares SET revoked_at=now(),closed_by=$3 WHERE id=$1 AND booking_id=$2 AND ${LIVE} RETURNING id`, [uuid.parse((req.params as any).share), b.id, u.id], db), 'share_closed')
      await audit(db, u.id, 'check_share.close', b.id, { share: s.id, reason: x.reason }, req.ip)
      await notify(db, b.user_id, 'check_share_closed', { code: b.code }, `/bookings/${b.id}/showroom`)
    })
    return { ok: true }
  })
  // 로그인 없이 여는 주소. 닫힌 이유는 구분해 알리지 않는다
  app.get('/api/check/shared/:token', async (req, reply) => {
    quiet(reply)
    const s = await open((req.params as any).token), { photos, ...v } = await sharedView(s.booking_id, s.photos)
    await q('UPDATE check_shares SET views=views+1,seen_at=now() WHERE id=$1', [s.id])
    return { ...v, expires_at: s.expires_at }
  })
  app.get('/api/check/shared/:token/photos/:file', async (req, reply) => {
    const s = await open((req.params as any).token), file = uuid.parse((req.params as any).file)
    if (!s.photos.includes(file)) fail(404, 'not_found')
    const f = must(await one(`SELECT * FROM files WHERE id=$1 AND kind='check_photo' AND ref_id=$2`, [file, s.booking_id]))
    quiet(reply)
    return sendFile(reply, f)
  })
}
