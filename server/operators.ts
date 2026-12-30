// 운영자 지정. 최고 관리자가 이름과 이메일을 넣으면 초대 링크가 만들어지고, 받은 사람이 비밀번호를 정하면 운영자로 로그인한다
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { profile, startSession, strike, throttle } from './auth.ts'
import { audit, cfg, fail, hashPassword, must, one, q, sha, token, tx, type Db } from './core.ts'
import { idOf, isCheck, need, needElevated } from './http.ts'
import { inviteMail, mailOn, sendMail } from './mail.ts'

const DAYS = 3
const lang = z.enum(['vi', 'ko'])
/** 새 링크를 만든다. 전에 보낸 링크는 이때부터 쓸 수 없다 */
async function invite(db: Db, req: FastifyRequest, id: string) {
  const key = token()
  await db.query(`INSERT INTO admin_invites VALUES ($1,$2,now()+$3*interval '1 day') ON CONFLICT (user_id) DO UPDATE SET token_hash=EXCLUDED.token_hash, expires_at=EXCLUDED.expires_at`, [id, sha(key), DAYS])
  return (isCheck(req) ? cfg.checkOrigin : cfg.origin) + '/admin?invite=' + key
}
/** 메일이 가지 않아도 링크는 화면에서 복사할 수 있으므로 실패로 보지 않는다 */
const post = async (req: FastifyRequest, to: string, l: string, link: string) => mailOn() && await sendMail('MOBIRO Admin', to, ...inviteMail(l, link, DAYS)).then(() => true, (e) => { req.log.error(e, 'invite mail failed'); return false })
/** 아직 비밀번호를 정하지 않은 운영자의 링크만 살아 있다 */
const INVITED = `SELECT u.* FROM admin_invites i JOIN users u ON u.id=i.user_id WHERE i.token_hash=$1 AND i.expires_at>now() AND u.role='admin' AND u.status='active' AND u.password_hash IS NULL`

export default async function (app: FastifyInstance) {
  app.get('/api/admin/operators', async (req) => {
    need(req, 'super_admin')
    return q(`SELECT u.id,u.name,u.email,u.role,u.lang,u.created_at,u.is_test,CASE WHEN u.password_hash IS NOT NULL THEN u.last_active_at END AS last_active_at,
        CASE WHEN u.status='blocked' THEN 'stopped' WHEN u.password_hash IS NOT NULL THEN 'active' WHEN i.expires_at>now() THEN 'invited' ELSE 'expired' END AS state
      FROM users u LEFT JOIN admin_invites i ON i.user_id=u.id WHERE u.role IN ('admin','super_admin') AND u.status<>'deleted' ORDER BY u.role DESC, u.created_at`)
  })
  app.post('/api/admin/operators', async (req) => {
    const u = needElevated(req, 'super_admin')
    const b = z.object({ name: profile.name, email: z.email().toLowerCase(), lang: lang.default('vi') }).parse(req.body)
    const link = await tx(async (db) => {
      // 고객이나 전문가 계정을 올리지 않는다. 그 이메일의 주인인지 확인한 적이 없고, 자기 예약과 정산을 스스로 처리하게 되기 때문이다
      const n = must(await one(`INSERT INTO users (name,email,lang,role,is_test) VALUES ($1,$2,$3,'admin',$4) RETURNING id`, [b.name, b.email, b.lang, (u as any).is_test], db))
      await audit(db, u.id, 'operator.invite', n.id, { name: b.name }, req.ip)
      return invite(db, req, n.id)
    }).catch((e) => e.code === '23505' ? fail(409, 'operator_email') : Promise.reject(e))
    return { link, mailed: await post(req, b.email, b.lang, link) }
  })
  app.post('/api/admin/operators/:id', async (req) => {
    const u = needElevated(req, 'super_admin')
    const { do: act } = z.object({ do: z.enum(['invite', 'cancel', 'stop', 'resume']) }).parse(req.body)
    const r = await tx(async (db) => {
      const o = must(await one(`SELECT * FROM users WHERE id=$1 AND role='admin' AND status<>'deleted' FOR UPDATE`, [idOf(req)], db))
      const joined = !!o.password_hash
      if ((act === 'invite' || act === 'cancel') === joined || (act === 'stop' && o.status !== 'active') || (act === 'resume' && o.status !== 'blocked')) fail(409, 'operator_changed')
      await audit(db, u.id, 'operator.' + act, o.id, { name: o.name }, req.ip)
      if (act === 'invite') { await db.query(`UPDATE users SET status='active' WHERE id=$1`, [o.id]); return { o, link: await invite(db, req, o.id) } }
      if (act === 'cancel') await db.query('DELETE FROM users WHERE id=$1', [o.id])
      else await db.query('UPDATE users SET status=$2 WHERE id=$1', [o.id, act === 'stop' ? 'blocked' : 'active'])
      if (act === 'stop') await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [o.id])
      return null
    })
    return r ? { link: r.link, mailed: await post(req, r.o.email, r.o.lang, r.link) } : { ok: true }
  })

  app.get('/api/auth/admin/invite', async (req, reply) => {
    reply.header('cache-control', 'no-store')
    await throttle('invite:' + req.ip, 20)
    const u = await one(INVITED, [sha(z.object({ key: z.string().max(100) }).parse(req.query).key)])
    if (!u) await strike('invite:' + req.ip)
    return u ? { open: true, name: u.name, email: u.email } : { open: false }
  })
  app.post('/api/auth/admin/invite', async (req, reply) => {
    await throttle('invite:' + req.ip, 20)
    const b = z.object({ key: z.string().max(100), password: z.string().min(12).max(128) }).parse(req.body)
    const hash = await hashPassword(b.password)
    const ok = await tx(async (db) => {
      const u = await one(INVITED + ' FOR UPDATE', [sha(b.key)], db)
      if (!u) return false
      await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [u.id, hash])
      await db.query('DELETE FROM admin_invites WHERE user_id=$1', [u.id])
      await audit(db, u.id, 'operator.join', u.id, {}, req.ip)
      await startSession(db, reply, u)
      return true
    })
    if (!ok) { await strike('invite:' + req.ip); fail(404, 'invite_closed') }
    return { ok: true }
  })
}
