import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { scrub } from '../../shared/guard.ts'
import { digest, PLATE_PHOTOS } from '../../shared/inspection.ts'
import { fail, hmac, must, one, pool, q, safeEq, track, tx, type Db, type Row } from '../core.ts'
import { sendFile } from '../files.ts'
import { idOf, need, uuid } from '../http.ts'
import { lockCheck } from './bookings.ts'
import { editionOf, reportFor } from './inspection.ts'
import { reportPdf } from './pdf.ts'

const LIVE = 'revoked_at IS NULL AND expires_at>now()', MAX = 5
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
  const content = { checklist: c.checklist, vehicle: { make, model, year, fuel, mileage }, inspected_vehicle: { make: v.make, model: v.model, year: v.year, fuel: v.fuel }, odometer: c.odometer, inspected_at: c.inspected_at, summary: hide(c.summary), lang: c.lang, sections, base_photos: base, skipped: c.skipped ?? [], result: c.result }
  return {
    report: { edition: r.edition, at: r.at, reason: hide(r.reason), content }, changed: d.changed, drawn: d.drawn, expert: b.expert as string,
    translation: tr && { lang: tr.lang, texts: { summary: hide(tr.texts.summary ?? ''), reason: hide(tr.texts.reason ?? ''), notes: Object.fromEntries(Object.entries(tr.texts.notes ?? {}).map(([k, x]) => [k, hide(x as string)])) } },
    photos: [...base.map((p: Row) => p.file), ...digest(sections).all.flatMap((i) => i.photos)] as string[],
  }
}
const open = async (token: string): Promise<Row> => must(await one(`SELECT s.* FROM check_shares s JOIN check_bookings b ON b.id=s.booking_id JOIN users u ON u.id=b.user_id WHERE s.id=$1 AND s.${LIVE.replace('expires', 's.expires')} AND u.status='active'`, [idFrom(token)]), 'share_closed')
/** 탈퇴: 남은 링크를 닫는다 */
export const closeShares = (db: Db, userId: string) => db.query('UPDATE check_shares SET revoked_at=now() WHERE revoked_at IS NULL AND booking_id IN (SELECT id FROM check_bookings WHERE user_id=$1)', [userId])

export default async function (app: FastifyInstance) {
  const own = async (req: FastifyRequest) => { const u = need(req); return { u, b: must(await one('SELECT id,code FROM check_bookings WHERE id=$1 AND user_id=$2', [idOf(req), u.id])) } }
  const quiet = (reply: FastifyReply) => reply.header('x-robots-tag', 'noindex, nofollow').header('cache-control', 'private, no-store').header('referrer-policy', 'no-referrer')
  app.get('/api/check/bookings/:id/report.pdf', async (req, reply) => {
    const { lang } = z.object({ lang: z.enum(['ko', 'vi']).optional() }).parse(req.query)
    const { u, b } = await own(req)
    const pdf = await reportPdf(await reportFor(b.id, editionOf(req)), lang ?? u.lang, b.code)
    await track(pool, 'check_report_pdf', u, b.id)
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="mobiro-check-${b.code}.pdf"`).header('cache-control', 'private, no-store').send(pdf)
  })
  app.get('/api/check/bookings/:id/share-preview', async (req) => sharedView((await own(req)).b.id))
  app.get('/api/check/bookings/:id/shares', async (req) => {
    const { b } = await own(req)
    return (await q(`SELECT id,edition,expires_at,created_at,cardinality(photos) AS photos,edition<(SELECT max(edition) FROM check_reports WHERE booking_id=$1) AS stale FROM check_shares WHERE booking_id=$1 AND ${LIVE} ORDER BY created_at DESC`, [b.id])).map((s) => ({ ...s, token: tokenOf(s.id) }))
  })
  app.post('/api/check/bookings/:id/shares', async (req) => {
    const x = z.object({ days: z.literal([1, 7, 30]), photos: z.array(uuid).max(200) }).parse(req.body)
    const { u, b } = await own(req)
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
  // 로그인 없이 여는 주소. 닫힌 이유는 구분해 알리지 않는다
  app.get('/api/check/shared/:token', async (req, reply) => {
    quiet(reply)
    const s = await open((req.params as any).token), { photos, ...v } = await sharedView(s.booking_id, s.photos)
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
