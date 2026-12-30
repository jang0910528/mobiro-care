// MOBIRO CHECK 전문가 앱의 Zalo 로그인(OAuth v4, PKCE). ZALO_APP_ID와 ZALO_APP_SECRET을 넣기 전에는 꺼져 있다.
// Zalo는 전화번호를 주지 않는다. 처음 보는 Zalo 계정은 본인이 쓰던 계정으로 로그인해 연결하거나, 이름·연락처·약관 동의를 받아 새로 가입한다.
import type { FastifyInstance, FastifyReply } from 'fastify'
import { createHash, createHmac } from 'node:crypto'
import { z } from 'zod'
import { normalizePhone, profile, startSession } from './auth.ts'
import { audit, cfg, fail, must, one, q, safeEq, sha, token, track, tx } from './core.ts'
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
/** 전문가 앱 첫 화면으로 돌려보낸다. 신규 전문가 신청에서 시작했으면 그 화면이 다시 열린다 */
const home = (result: string, fresh?: boolean) => { const p = new URLSearchParams({ ...(result && { zalo: result }), ...(fresh && { new: '1' }) }).toString(); return '/pro' + (p && '?' + p) }
const pending = (t = '') => one('SELECT zalo_id, name FROM zalo_links WHERE ticket_hash=$1 AND expires_at>now()', [sha(t)])

export default async function (app: FastifyInstance) {
  app.get('/api/auth/zalo', async (req, reply) => {
    const fresh = (req.query as { for?: string }).for === 'new'
    if (!isCheck(req) || !zaloOn()) return reply.redirect(home('off', fresh))
    const state = token(), verifier = token()
    put(reply, STATE, `${state}.${verifier}.${fresh ? 'new' : ''}`)
    return reply.redirect(cfg.zalo.oauth + '/v4/permission?' + new URLSearchParams({ app_id: cfg.zalo.id, redirect_uri: back(), state, code_challenge: createHash('sha256').update(verifier).digest('base64url') }))
  })

  app.get('/api/auth/zalo/callback', async (req, reply) => {
    if (!isCheck(req) || !zaloOn()) return reply.redirect('/pro?zalo=off')
    const b = z.object({ code: z.string().min(1).max(2000), state: z.string().max(200) }).safeParse(req.query)
    const [state = '', verifier = '', mode] = (req.cookies[STATE] ?? '').split('.')
    const fresh = mode === 'new'
    drop(reply, STATE)
    // 이 브라우저가 시작한 로그인만 받는다. 남이 보낸 주소로 남의 Zalo 계정이 이어지는 일을 막는다
    if (!b.success || !state || !safeEq(state, b.data.state)) return reply.redirect(home('failed', fresh))
    const who = await whoIs(b.data.code, verifier)
    if (!who) return reply.redirect(home('failed', fresh))
    const u = await one('SELECT * FROM users WHERE zalo_user_id=$1', [who.id])
    if (u) {
      if (u.status !== 'active' || isAdmin(u.role)) return reply.redirect(home('blocked', fresh))
      await tx((db) => startSession(db, reply, u))
      return reply.redirect(home('', fresh && !(await one('SELECT 1 FROM check_experts WHERE user_id=$1', [u.id]))))
    }
    const t = token()
    await q('DELETE FROM zalo_links WHERE expires_at<now() OR zalo_id=$1', [who.id])
    await q(`INSERT INTO zalo_links (ticket_hash,zalo_id,name,expires_at) VALUES ($1,$2,$3,now()+$4*interval '1 minute')`, [sha(t), who.id, who.name, MINUTES])
    put(reply, LINK, t)
    return reply.redirect(home('', fresh))
  })

  app.get('/api/auth/zalo/link', async (req) => ({ name: (await pending(req.cookies[LINK]))?.name ?? null }))
  app.delete('/api/auth/zalo/link', async (req, reply) => {
    await q('DELETE FROM zalo_links WHERE ticket_hash=$1', [sha(req.cookies[LINK] ?? '')])
    drop(reply, LINK)
    return { ok: true }
  })
  /** 신규 전문가의 가입. Zalo로 본인 확인을 마친 브라우저만 할 수 있다. 연락처는 인증하지 않으므로 로그인에는 쓰지 않는다 */
  app.post('/api/auth/zalo/signup', async (req, reply) => {
    const b = z.object({ ...profile, phone: z.string().min(8).max(20), terms: z.literal(true), privacy: z.literal(true), marketing: z.boolean(), country: z.string().default('VN'), source: z.string().max(60).optional() }).parse(req.body)
    const phone = await normalizePhone(b.phone, b.country)
    await tx(async (db) => {
      const p = await one('DELETE FROM zalo_links WHERE ticket_hash=$1 AND expires_at>now() RETURNING zalo_id', [sha(req.cookies[LINK] ?? '')], db)
      if (!p) return fail(400, 'ticket_expired')
      const u = must(await one('INSERT INTO users (zalo_user_id,contact_phone,name,lang,country,marketing_consent,source) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [p.zalo_id, phone, b.name, b.lang, b.country, b.marketing, b.source || null], db)) as any
      for (const [type, granted] of [['terms', true], ['privacy', true], ['marketing', b.marketing]]) await db.query('INSERT INTO consents (user_id,type,version,granted) VALUES ($1,$2,$3,$4)', [u.id, type, cfg.termsVersion, granted])
      await track(db, 'signup', u, '', { source: b.source })
      await startSession(db, reply, u)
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
