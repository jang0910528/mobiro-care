import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { audit, must, fail, notify, one, pool, q, tx } from '../core.ts'
import { filesOf } from '../files.ts'
import { idOf, need, text } from '../http.ts'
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
}
