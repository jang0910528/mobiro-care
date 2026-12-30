// MOBIRO CHECK 전문가 앱의 Zalo 로그인(OAuth v4, PKCE). ZALO_APP_ID와 ZALO_APP_SECRET을 넣기 전에는 꺼져 있다.
// Zalo는 전화번호를 주지 않는다. 처음 보는 Zalo 계정은 본인이 쓰던 계정으로 로그인하거나 가입한 뒤에만 연결한다.
import type { FastifyInstance, FastifyReply } from 'fastify'
import { createHash, createHmac } from 'node:crypto'
import { z } from 'zod'
import { startSession } from './auth.ts'
import { audit, cfg, fail, one, q, safeEq, sha, token, tx } from './core.ts'
import { isCheck, need } from './http.ts'

const STATE = 'zalo_state', LINK = 'zalo_link', MINUTES = 15
const put = (reply: FastifyReply, name: string, value: string) => reply.setCookie(name, value, { httpOnly: true, sameSite: 'lax', secure: cfg.origin.startsWith('https'), path: '/api/auth', maxAge: MINUTES * 60 })
const drop = (reply: FastifyReply, name: string) => reply.clearCookie(name, { path: '/api/auth' })
export const zaloOn = () => !!cfg.zalo.id && !!cfg.zalo.secret
const back = () => cfg.checkOrigin + '/api/auth/zalo/callback'
const isAdmin = (role: string) => ['admin', 'super_admin'].includes(role)

/** 코드를 Zalo 계정으로 바꾼다. Zalo는 실패해도 200과 error 번호를 준다 */
async function whoIs(code: string, verifier: string) {
  const call = (url: string, init: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null)
  const t = z.object({ access_token: z.string().min(1) }).safeParse(await call(cfg.zalo.oauth + '/v4/access_token', {
    method: 'POST', headers: { secret_key: cfg.zalo.secret, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ app_id: cfg.zalo.id, grant_type: 'authorization_code', code, code_verifier: verifier }) }))
  if (!t.success) return null
  const u = z.object({ id: z.coerce.string().regex(/^\d{1,40}$/), name: z.string().trim().catch('') }).safeParse(await call(cfg.zalo.graph + '/v2.0/me?fields=id,name', {
    headers: { access_token: t.data.access_token, appsecret_proof: createHmac('sha256', cfg.zalo.secret).update(t.data.access_token).digest('hex') } }))
  return u.success ? { id: u.data.id, name: u.data.name.slice(0, 60) || 'Zalo' } : null
}
const pending = (t = '') => one('SELECT zalo_id, name FROM zalo_links WHERE ticket_hash=$1 AND expires_at>now()', [sha(t)])

export default async function (app: FastifyInstance) {
  app.get('/api/auth/zalo', async (req, reply) => {
    if (!isCheck(req) || !zaloOn()) return reply.redirect('/pro?zalo=off')
    const state = token(), verifier = token()
    put(reply, STATE, `${state}.${verifier}`)
    return reply.redirect(cfg.zalo.oauth + '/v4/permission?' + new URLSearchParams({ app_id: cfg.zalo.id, redirect_uri: back(), state, code_challenge: createHash('sha256').update(verifier).digest('base64url') }))
  })

  app.get('/api/auth/zalo/callback', async (req, reply) => {
    if (!isCheck(req) || !zaloOn()) return reply.redirect('/pro?zalo=off')
    const b = z.object({ code: z.string().min(1).max(2000), state: z.string().max(200) }).safeParse(req.query)
    const [state = '', verifier = ''] = (req.cookies[STATE] ?? '').split('.')
    drop(reply, STATE)
    // 이 브라우저가 시작한 로그인만 받는다. 남이 보낸 주소로 남의 Zalo 계정이 이어지는 일을 막는다
    if (!b.success || !state || !safeEq(state, b.data.state)) return reply.redirect('/pro?zalo=failed')
    const who = await whoIs(b.data.code, verifier)
    if (!who) return reply.redirect('/pro?zalo=failed')
    const u = await one('SELECT * FROM users WHERE zalo_user_id=$1', [who.id])
    if (u) {
      if (u.status !== 'active' || isAdmin(u.role)) return reply.redirect('/pro?zalo=blocked')
      await tx((db) => startSession(db, reply, u))
      return reply.redirect('/pro')
    }
    const t = token()
    await q('DELETE FROM zalo_links WHERE expires_at<now() OR zalo_id=$1', [who.id])
    await q(`INSERT INTO zalo_links (ticket_hash,zalo_id,name,expires_at) VALUES ($1,$2,$3,now()+$4*interval '1 minute')`, [sha(t), who.id, who.name, MINUTES])
    put(reply, LINK, t)
    return reply.redirect('/pro')
  })

  app.get('/api/auth/zalo/link', async (req) => ({ name: (await pending(req.cookies[LINK]))?.name ?? null }))
  app.delete('/api/auth/zalo/link', async (req, reply) => {
    await q('DELETE FROM zalo_links WHERE ticket_hash=$1', [sha(req.cookies[LINK] ?? '')])
    drop(reply, LINK)
    return { ok: true }
  })
  app.post('/api/auth/zalo/link', async (req, reply) => {
    const u = need(req)
    if (isAdmin(u.role)) fail(403, 'forbidden')
    await tx(async (db) => {
      const p = await one('DELETE FROM zalo_links WHERE ticket_hash=$1 AND expires_at>now() RETURNING zalo_id', [sha(req.cookies[LINK] ?? '')], db)
      if (!p) return fail(400, 'ticket_expired')
      if (!(await one('UPDATE users SET zalo_user_id=$2 WHERE id=$1 AND zalo_user_id IS NULL RETURNING id', [u.id, p.zalo_id], db))) return fail(409, 'zalo_taken')
      await audit(db, u.id, 'user.link_zalo', u.id, {}, req.ip)
    })
    drop(reply, LINK)
    return { ok: true }
  })
}
