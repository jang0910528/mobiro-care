import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { audit, must, fail, notify, one, pool, q, tx } from '../core.ts'
import { CHECK_CLASSES } from '../../shared/check.ts'
import { filesOf } from '../files.ts'
import { idOf, money, need, needElevated, text } from '../http.ts'
import { CHECK_ROW, checkEvents, viewFor } from './bookings.ts'
import { expertRegions } from './expert.ts'

const A = ['admin', 'super_admin']
const filters = z.object({ q: z.string().max(80).default(''), status: z.string().max(200).default('') })
const like = (s: string) => (s ? `%${s.replace(/[%_\\]/g, '\\$&')}%` : null)

export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/experts', async (req) => {
    need(req, ...A)
    const f = filters.parse(req.query)
    return q(`SELECT e.id,u.name,u.phone,e.status,e.career_years,e.is_test,e.created_at,
        (SELECT string_agg(g.name_vi, ', ' ORDER BY g.sort) FROM check_expert_regions r JOIN regions g ON g.id=r.region_id WHERE r.expert_id=e.id) AS regions
      FROM check_experts e JOIN users u ON u.id=e.user_id WHERE ($1::text IS NULL OR u.name ILIKE $1 OR u.phone ILIKE $1) AND ($2='' OR e.status=ANY(string_to_array($2,',')))
      ORDER BY (e.status IN ('applied','reviewing')) DESC, e.created_at DESC LIMIT 300`, [like(f.q), f.status])
  })
  app.get('/api/admin/check/experts/:id', async (req) => {
    const u = need(req, ...A)
    const e = must(await one('SELECT e.*, u.name, u.phone FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1', [idOf(req)]))
    await audit(pool, u.id, 'pii.read_expert', e.id, {}, req.ip)
    return {
      expert: e, regions: await expertRegions(e.id), docs: await filesOf('expert_doc', e.id), photos: await filesOf('expert_photo', e.id),
      history: await q(`SELECT a.action,a.detail,a.at,u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE target=$1 AND action LIKE 'check_expert.%' ORDER BY a.id DESC LIMIT 50`, [e.id]),
    }
  })
  app.post('/api/admin/check/experts/:id', async (req) => {
    const u = need(req, ...A)
    const b = z.object({ status: z.enum(['reviewing', 'needs_info', 'approved', 'rejected', 'suspended']), note: text(1000).default('') }).parse(req.body)
    if (['needs_info', 'rejected', 'suspended'].includes(b.status) && !b.note) fail(400, 'reason_required')
    await tx(async (db) => {
      const e = must(await one('SELECT * FROM check_experts WHERE id=$1 FOR UPDATE', [idOf(req)], db))
      await db.query(`UPDATE check_experts SET status=$2, review_note=$3, approved_at=CASE WHEN $2='approved' THEN COALESCE(approved_at,now()) ELSE approved_at END WHERE id=$1`, [e.id, b.status, b.note])
      await audit(db, u.id, 'check_expert.review', e.id, { before: e.status, after: b.status, note: b.note }, req.ip)
      if (b.status !== e.status) await notify(db, e.user_id, `check_expert_${b.status}`, { note: b.note }, '/pro')
    })
    return { ok: true }
  })

  // 가격과 차종
  app.get('/api/admin/check/prices', async (req) => {
    need(req, ...A)
    return { classes: await q('SELECT * FROM check_classes ORDER BY sort'), models: await q('SELECT * FROM check_models ORDER BY make, model') }
  })
  app.put('/api/admin/check/classes/:code', async (req) => {
    const u = needElevated(req, ...A)
    const code = z.enum(CHECK_CLASSES).parse((req.params as any).code)
    const { price } = z.object({ price: money.min(1).nullable() }).parse(req.body)
    await tx(async (db) => {
      const before = must(await one('SELECT price FROM check_classes WHERE code=$1 FOR UPDATE', [code], db)).price
      await db.query('UPDATE check_classes SET price=$2 WHERE code=$1', [code, price])
      await audit(db, u.id, 'check_price.update', code, { before, after: price }, req.ip)
    })
    return { ok: true }
  })
  const model = z.object({ make: text(40, 1), model: text(60, 1), class: z.enum(CHECK_CLASSES), ev: z.boolean(), active: z.boolean() })
  app.post('/api/admin/check/models', async (req) => {
    const u = need(req, ...A)
    const b = model.parse(req.body)
    const m = must(await one('INSERT INTO check_models (make,model,class,ev,active) VALUES ($1,$2,$3,$4,$5) RETURNING id', [b.make, b.model, b.class, b.ev, b.active]))
    await audit(pool, u.id, 'check_model.create', String(m.id), b, req.ip)
    return m
  })
  app.put('/api/admin/check/models/:id', async (req) => {
    const u = need(req, ...A)
    const id = z.coerce.number().int().parse((req.params as any).id)
    const b = model.parse(req.body)
    must(await one('UPDATE check_models SET make=$2,model=$3,class=$4,ev=$5,active=$6 WHERE id=$1 RETURNING id', [id, b.make, b.model, b.class, b.ev, b.active]))
    await audit(pool, u.id, 'check_model.update', String(id), b, req.ip)
    return { ok: true }
  })

  // 예약
  app.get('/api/admin/check/bookings', async (req) => {
    need(req, ...A)
    const f = filters.parse(req.query)
    return q(`SELECT b.id,b.code,b.status,b.slot_start,b.total,b.refund_due,b.transfer_reported_at,b.vehicle,b.is_test,cu.name AS customer,eu.name AS expert,e.status AS expert_status,g.name_vi AS region
      FROM check_bookings b JOIN users cu ON cu.id=b.user_id JOIN check_experts e ON e.id=b.expert_id JOIN users eu ON eu.id=e.user_id JOIN regions g ON g.id=b.region_id
      WHERE ($1::text IS NULL OR b.code ILIKE $1 OR cu.name ILIKE $1 OR eu.name ILIKE $1 OR cu.phone ILIKE $1) AND ($2='' OR b.status=ANY(string_to_array($2,','))) ORDER BY b.created_at DESC LIMIT 300`, [like(f.q), f.status])
  })
  app.get('/api/admin/check/bookings/:id', async (req) => {
    const u = need(req, ...A)
    const b = must(await one(`${CHECK_ROW} WHERE b.id=$1`, [idOf(req)]))
    await audit(pool, u.id, 'pii.read_check_booking', b.id, {}, req.ip)
    return { booking: viewFor(b, 'admin'), events: await checkEvents(b.id) }
  })
}
