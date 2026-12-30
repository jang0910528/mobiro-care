// MOBIRO CHECK 고객 앱과 전문가 앱의 Zalo 로그인(OAuth v4, PKCE). ZALO_APP_ID와 ZALO_APP_SECRET을 넣기 전에는 꺼져 있다.
// Zalo는 전화번호를 주지 않는다. 처음 보는 Zalo 계정은 본인이 쓰던 계정으로 로그인해 연결하거나, 이름·연락처·약관 동의를 받아 새로 가입한다.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { createHash, createHmac } from 'node:crypto'
import { z } from 'zod'
import { consents, enroll, normalizePhone, startSession } from './auth.ts'
import { audit, cfg, fail, one, q, safeEq, sha, token, tx } from './core.ts'
import { isCheck, need } from './http.ts'

const STATE = 'zalo_state', LINK = 'zalo_link', MINUTES = 15, PATH = '/api/auth'
const put = (reply: FastifyReply, name: string, value: string) => reply.setCookie(name, value, { httpOnly: true, sameSite: 'lax', secure: cfg.origin.startsWith('https'), path: PATH, maxAge: MINUTES * 60 })
const drop = (reply: FastifyReply, name: string) => reply.clearCookie(name, { path: PATH })
export const zaloOn = () => !!cfg.zalo.id && !!cfg.zalo.secret
const back = () => cfg.checkOrigin + PATH + '/zalo/callback'
const isAdmin = (role: string) => ['admin', 'super_admin'].includes(role)

/** 코드를 Zalo 계정으로 바꾼다. Zalo는 실패해도 200과 error 번호를 준다. 실패하면 단계와 번호만 기록에 남긴다(토큰은 남기지 않는다) */
async function whoIs(req: FastifyRequest, code: string, verifier: string) {
  const failed = (step: string, r: any) => { req.log.warn({ zalo: step, code: r?.error ?? null, detail: String(r?.error_name ?? r?.error_description ?? r?.message ?? 'no answer').slice(0, 160) }, 'zalo login failed'); return null }
  const call = (url: string, init: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null)
  const got = await call(cfg.zalo.oauth + '/v4/access_token', {
    method: 'POST', headers: { secret_key: cfg.zalo.secret, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ app_id: cfg.zalo.id, grant_type: 'authorization_code', code, code_verifier: verifier }) })
  const t = z.object({ access_token: z.string().min(1) }).safeParse(got)
  if (!t.success) return failed('token', got)
  const ask = async (fields: string) => { const r = await call(cfg.zalo.graph + '/v2.0/me?fields=' + fields, {
    headers: { access_token: t.data.access_token, appsecret_proof: createHmac('sha256', cfg.zalo.secret).update(t.data.access_token).digest('hex') } }); return { r, u: z.object({ id: z.coerce.string().regex(/^\d{1,40}$/), name: z.string().trim().catch('') }).safeParse(r) } }
  let me = await ask('id,name')
  // 베트남 밖의 서버에는 이름을 주지 않는다(-501). 로그인에는 번호만 있으면 된다
  if (!me.u.success) { failed('name', me.r); me = await ask('id') }
  return me.u.success ? { id: me.u.data.id, name: me.u.data.name.slice(0, 60) || 'Zalo' } : failed('profile', me.r)
}
/** 시작한 화면으로 돌려보낸다. from은 전문가 로그인이면 빈 값, 신규 전문가 신청이면 new, 고객이면 to와 보던 주소다 */
const home = (from: string, result: string) => {
  const u = new URL(from === 'new' ? '/expert/apply' : from.startsWith('to') ? Buffer.from(from.slice(2), 'base64url').toString() : '/expert', 'http://x')
  if (result) u.searchParams.set('zalo', result)
  return '/' + u.pathname.replace(/^\/+/, '') + u.search // 다른 사이트(//…)로 새지 않게
}
/** 고객이 보던 주소. 늘 이 사이트의 경로로만 쓰므로 다른 사이트로 가지 않는다 */
const place = (to: string) => 'to' + Buffer.from(/^\/(?![/\\])[\w\-/?=&%.~]{0,300}$/.test(to) ? to : '/me').toString('base64url')
const pending = (t = '') => one('SELECT zalo_id, name FROM zalo_links WHERE ticket_hash=$1 AND expires_at>now()', [sha(t)])

export default async function (app: FastifyInstance) {
  app.get('/api/auth/zalo', async (req, reply) => {
    const { for: why, to } = req.query as { for?: string; to?: string }, from = typeof to === 'string' ? place(to) : why === 'new' ? 'new' : ''
    if (!isCheck(req) || !zaloOn()) return reply.redirect(home(from, 'off'))
    const state = token(), verifier = token()
    put(reply, STATE, `${state}.${verifier}.${from}`)
    return reply.redirect(cfg.zalo.oauth + '/v4/permission?' + new URLSearchParams({ app_id: cfg.zalo.id, redirect_uri: back(), state, code_challenge: createHash('sha256').update(verifier).digest('base64url') }))
  })

  app.get('/api/auth/zalo/callback', async (req, reply) => {
    if (!isCheck(req) || !zaloOn()) return reply.redirect(home('', 'off'))
    const b = z.object({ code: z.string().min(1).max(2000), state: z.string().max(200) }).safeParse(req.query)
    const [state = '', verifier = '', from = ''] = (req.cookies[STATE] ?? '').split('.')
    drop(reply, STATE)
    // 이 브라우저가 시작한 로그인만 받는다. 남이 보낸 주소로 남의 Zalo 계정이 이어지는 일을 막는다
    const lost = !b.success ? 'no_code' : !state ? 'no_cookie' : !safeEq(state, b.data.state) ? 'state' : ''
    if (lost) req.log.warn({ zalo: lost, code: Number((req.query as any).error_code ?? (req.query as any).error) || null }, 'zalo login failed')
    if (!b.success || lost) return reply.redirect(home(from, 'failed'))
    const who = await whoIs(req, b.data.code, verifier)
    if (!who) return reply.redirect(home(from, 'failed'))
    const u = await one('SELECT * FROM users WHERE zalo_user_id=$1', [who.id])
    if (u) {
      if (u.status !== 'active' || isAdmin(u.role)) return reply.redirect(home(from, 'blocked'))
      await tx((db) => startSession(db, reply, u))
      return reply.redirect(home(from === 'new' && await one('SELECT 1 FROM check_experts WHERE user_id=$1', [u.id]) ? '' : from, ''))
    }
    const t = token()
    await q('DELETE FROM zalo_links WHERE expires_at<now() OR zalo_id=$1', [who.id])
    await q(`INSERT INTO zalo_links (ticket_hash,zalo_id,name,expires_at) VALUES ($1,$2,$3,now()+$4*interval '1 minute')`, [sha(t), who.id, who.name, MINUTES])
    put(reply, LINK, t)
    return reply.redirect(home(from, from.startsWith('to') ? 'new' : ''))
  })

  app.get('/api/auth/zalo/link', async (req) => ({ name: (await pending(req.cookies[LINK]))?.name ?? null }))
  app.delete('/api/auth/zalo/link', async (req, reply) => {
    await q('DELETE FROM zalo_links WHERE ticket_hash=$1', [sha(req.cookies[LINK] ?? '')])
    drop(reply, LINK)
    return { ok: true }
  })
  /** 고객과 신규 전문가의 가입. Zalo로 본인 확인을 마친 브라우저만 할 수 있다. 연락처는 인증하지 않으므로 로그인에는 쓰지 않는다 */
  app.post('/api/auth/zalo/signup', async (req, reply) => {
    const b = z.object({ ...consents, phone: z.string().min(8).max(20) }).parse(req.body)
    const phone = await normalizePhone(b.phone, b.country)
    await tx(async (db) => {
      const p = await one('DELETE FROM zalo_links WHERE ticket_hash=$1 AND expires_at>now() RETURNING zalo_id', [sha(req.cookies[LINK] ?? '')], db)
      if (!p) return fail(400, 'ticket_expired')
      await enroll(db, reply, b, { zalo_user_id: p.zalo_id, contact_phone: phone })
    })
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
