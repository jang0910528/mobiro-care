import { LANGS } from '../shared/lang.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { COOKIE, isCheck, need, text, uuid } from './http.ts'
import { forgetCustomer } from './check/inspection.ts'
import { forgetConsults } from './check/consult.ts'
import { closeShares } from './check/share.ts'
import { attach, dropFiles, filesOf, unlinkAll } from './files.ts'
import { AppError, audit, cfg, checkPassword, digits, fail, hashPassword, hmac, must, one, pool, q, safeEq, sha, token, track, tx, type Db, type Row, NOTICE_HERE, NOTICE_APP, NOTICE_FOR } from './core.ts'
import { seen } from './check/members.ts'
import { agreePro, termsVersion } from './check/terms.ts'
import { keepAlive } from './keep-alive.ts'
import { mailOn, resetMail, sendMail } from './mail.ts'
import { CHECK_ACTIVE } from '../shared/check.ts'
import { ACTIVE } from '../shared/status.ts'

const SESSION_DAYS = 30, CHECK_DAYS = 180
const sessionCookie = (reply: FastifyReply, t: string, hours: number) => reply.setCookie(COOKIE, t, { httpOnly: true, sameSite: 'lax', secure: cfg.origin.startsWith('https'), path: '/', maxAge: hours * 3600 })
export async function startSession(db: Db, reply: FastifyReply, user: Row) {
  const t = token()
  const hours = ['admin', 'super_admin'].includes(user.role) ? 12 : SESSION_DAYS * 24
  await db.query(`INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+$3*interval '1 hour')`, [sha(t), user.id, hours])
  sessionCookie(reply, t, hours)
}
/** 가입한 사람을 만들고 동의를 남긴 뒤 로그인시킨다. who에는 본인을 알아볼 값만 준다 */
export async function enroll(db: Db, reply: FastifyReply, b: { name: string; lang: string; country: string; marketing: boolean; source?: string; as?: 'expert'; pledge?: true }, who: Partial<Record<'phone' | 'contact_phone' | 'email' | 'password_hash' | 'zalo_user_id' | 'mobiro_user_id', string | null>>) {
  const row = { ...who, name: b.name, lang: b.lang, country: b.country, marketing_consent: b.marketing, source: b.source || null }, keys = Object.keys(row)
  const u = must(await one(`INSERT INTO users (${keys}) VALUES (${keys.map((_, i) => '$' + (i + 1))}) RETURNING *`, Object.values(row), db)) as any
  // 전문가 앱에서 가입하면 전문가용 글에 동의한 것이다
  const check = isCheck(reply.request), pro = check && b.as === 'expert'
  if (pro && !b.pledge) fail(400, 'pro_agree_required')
  if (pro) await agreePro(db, u.id)
  for (const [type, granted] of [...(pro ? [] : [['terms', true], ['privacy', true]]), ['marketing', b.marketing]]) await db.query('INSERT INTO consents (user_id,type,version,granted) VALUES ($1,$2,$3,$4)', [u.id, type, await termsVersion(type as 'terms', check, db), granted])
  await track(db, 'signup', u, '', { source: b.source })
  await startSession(db, reply, u)
}
export async function normalizePhone(raw: string, country: string) {
  const c = must(await one('SELECT * FROM countries WHERE code=$1 AND active', [country]), 'invalid_phone')
  let p = raw.replace(/[\s().-]/g, '')
  p = p.startsWith('+') ? p : c.dial_code + p.replace(/^0/, '')
  if (!new RegExp(c.phone_pattern).test(p)) fail(400, 'invalid_phone')
  return p
}
async function sendSms(phone: string, message: string) {
  const r = await fetch(cfg.smsUrl, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.smsToken}` }, body: JSON.stringify({ to: phone, message }), signal: AbortSignal.timeout(8000) }).catch(() => null)
  if (!r?.ok) fail(502, 'sms_failed')
}
export async function throttle(key: string, max: number) {
  const r = await one(`SELECT count(*) n FROM login_attempts WHERE key=$1 AND at>now()-interval '15 minutes'`, [key])
  if (r!.n >= max) fail(429, 'too_many_requests')
}
export const strike = (key: string) => q('INSERT INTO login_attempts (key) VALUES ($1)', [key])

export const profile = { name: text(60, 1), lang: z.enum(LANGS) }
export const consents = { ...profile, terms: z.literal(true), privacy: z.literal(true), marketing: z.boolean(), country: z.string().default('VN'), source: text(60).optional(), as: z.literal('expert').optional(), pledge: z.literal(true).optional() }
const password = z.string().min(8).max(128)
const JOIN = 'mobiro_join'
const joining = (t = '') => one('SELECT * FROM mobiro_joins WHERE ticket_hash=$1 AND expires_at>now()', [sha(t)])

export async function me(req: FastifyRequest) {
  const u = req.user
  if (!u) return { user: null }
  const shop = await one('SELECT s.id, s.name, s.status, m.role FROM shop_members m JOIN shops s ON s.id=m.shop_id WHERE m.user_id=$1', [u.id])
  const expert = (await one(`SELECT id, status, EXISTS (SELECT 1 FROM consents c WHERE c.user_id=$1 AND c.type='pro_pledge' AND c.granted) AS pledged FROM check_experts WHERE user_id=$1`, [u.id])) ?? null
  const unread = (await one(`SELECT count(*) n FROM notifications WHERE user_id=$1 AND read_at IS NULL AND ${NOTICE_HERE('$2')} AND ${NOTICE_FOR('$3')}`, [u.id, isCheck(req), NOTICE_APP.parse((req.query as any)?.app) ?? null]))!.n
  return { user: { id: u.id, name: u.name, phone: u.phone, contactPhone: (u as any).contact_phone, email: u.email, lang: u.lang, country: u.country, role: u.role, marketing: u.marketing_consent, hasPassword: !!u.password_hash, photo: (await one(`SELECT id FROM files WHERE kind='user_photo' AND ref_id=$1`, [u.id]))?.id ?? null }, shop, expert, unread }
}

export default async function (app: FastifyInstance) {
  app.post('/api/auth/otp/request', async (req) => {
    const b = z.object({ phone: text(20, 8), country: z.string().default('VN'), lang: z.enum(LANGS).default('vi') }).parse(req.body)
    const phone = await normalizePhone(b.phone, b.country)
    if (!cfg.smsUrl && !cfg.otpEcho) fail(503, 'otp_unavailable')
    const code = digits(6)
    await tx(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['otp:' + phone])
      const n = must(await one(`SELECT count(*) FILTER (WHERE phone=$1) n, count(*) FILTER (WHERE phone=$1 AND created_at>now()-interval '45 seconds') recent, count(*) FILTER (WHERE ip=$2) by_ip
        FROM otp_codes WHERE created_at>now()-interval '1 hour' AND (phone=$1 OR ip=$2)`, [phone, req.ip], db))
      if (n.recent > 0 || n.n >= 5 || n.by_ip >= 100) fail(429, 'too_many_requests')
      await db.query(`INSERT INTO otp_codes (phone,code_hash,ip,expires_at) VALUES ($1,$2,$3,now()+interval '5 minutes')`, [phone, hmac(phone + code), req.ip])
    })
    if (cfg.smsUrl) await sendSms(phone, b.lang === 'en' ? `[MOBIRO Care] Your code is ${code}. Valid for 5 minutes.` : b.lang === 'ko' ? `[MOBIRO Care] 인증번호 ${code} (5분 이내 입력)` : `[MOBIRO Care] Ma xac thuc ${code}, hieu luc 5 phut.`)
    return { ok: true, ...(cfg.otpEcho && !cfg.smsUrl ? { devCode: code } : {}) }
  })

  app.post('/api/auth/otp/verify', async (req, reply) => {
    const b = z.object({ phone: text(20, 8), country: z.string().default('VN'), code: z.string().regex(/^\d{6}$/) }).parse(req.body)
    const phone = await normalizePhone(b.phone, b.country)
    // 시도 횟수를 먼저 올리고 커밋하므로 병렬 추측으로 제한을 우회할 수 없다
    const otp = await one(`UPDATE otp_codes SET attempts=attempts+1 WHERE id=(SELECT id FROM otp_codes WHERE phone=$1 ORDER BY created_at DESC LIMIT 1) AND expires_at>now() AND verified_at IS NULL AND attempts<5 RETURNING *`, [phone])
    if (!otp || !safeEq(otp.code_hash, hmac(phone + b.code))) return fail(400, 'otp_wrong')
    const claimed = await one('UPDATE otp_codes SET verified_at=now() WHERE id=$1 AND verified_at IS NULL RETURNING id', [otp.id])
    if (!claimed) fail(400, 'otp_wrong')
    const user = await one('SELECT * FROM users WHERE phone=$1', [phone])
    if (user) {
      if (user.status !== 'active') fail(403, 'account_blocked')
      await startSession({ query: (s, p) => q(s, p).then((rows) => ({ rows, rowCount: rows.length })) }, reply, user)
      return { ok: true }
    }
    const ticket = token()
    await q(`UPDATE otp_codes SET ticket_hash=$2, expires_at=now()+interval '15 minutes' WHERE id=$1`, [otp.id, sha(ticket)])
    return { signupTicket: ticket }
  })

  app.post('/api/auth/signup', async (req, reply) => {
    const b = z.object({ ticket: z.string(), ...consents, email: z.email().toLowerCase().optional(), password: password.optional() }).refine((v) => !v.email === !v.password, { path: ['password'] }).parse(req.body)
    const hash = b.password ? await hashPassword(b.password) : null
    await tx(async (db) => {
      const otp = await one('UPDATE otp_codes SET used_at=now() WHERE ticket_hash=$1 AND used_at IS NULL AND expires_at>now() RETURNING phone', [sha(b.ticket)], db)
      if (!otp) return fail(400, 'ticket_expired')
      await enroll(db, reply, b, { phone: otp.phone, email: b.email ?? null, password_hash: hash })
    })
    return { ok: true }
  })
  /** CHECK 고객의 이메일 가입. 전화번호는 인증하지 않으므로 연락처로만 두고 로그인에는 쓰지 않는다 */
  app.post('/api/auth/email/signup', async (req, reply) => {
    if (!isCheck(req)) return fail(404, 'not_found')
    const b = z.object({ ...consents, email: z.email().toLowerCase(), password, phone: text(20, 8) }).parse(req.body)
    const phone = await normalizePhone(b.phone, b.country)
    await throttle('join:' + req.ip, 20)
    await strike('join:' + req.ip)
    const hash = await hashPassword(b.password)
    await tx((db) => enroll(db, reply, b, { email: b.email, password_hash: hash, contact_phone: phone })).catch((e) => e.code === '23505' ? fail(409, 'email_taken') : Promise.reject(e))
    return { ok: true }
  })

  // 비밀번호 찾기. 가입한 이메일인지 알 수 없도록 언제나 같은 답을 하고, 메일은 답한 뒤에 보낸다
  app.post('/api/auth/password/forgot', async (req) => {
    const b = z.object({ email: z.email().toLowerCase(), lang: profile.lang.default('vi') }).parse(req.body)
    if (!mailOn()) fail(503, 'mail_unavailable')
    await throttle('forgot:' + b.email, 3)
    await throttle('forgot-ip:' + req.ip, 20)
    await Promise.all([strike('forgot:' + b.email), strike('forgot-ip:' + req.ip)])
    const brand = isCheck(req) ? 'MOBIRO CHECK' : 'MOBIRO Care'
    keepAlive((async () => {
      const u = await one(`SELECT id FROM users WHERE email=$1 AND status='active'`, [b.email])
      if (!u) return
      const code = digits(6)
      await q(`DELETE FROM email_codes WHERE created_at<now()-interval '1 day'`)
      await q(`INSERT INTO email_codes (user_id,email,code_hash,expires_at) VALUES ($1,$2,$3,now()+interval '10 minutes')`, [u.id, b.email, hmac('reset:' + b.email + code)])
      await sendMail(brand, b.email, ...resetMail(brand, b.lang, code))
    })().catch((e) => req.log.error(e, 'reset mail failed')))
    return { ok: true }
  })
  app.post('/api/auth/password/reset', async (req, reply) => {
    const b = z.object({ email: z.email().toLowerCase(), code: z.string().trim().regex(/^\d{6}$/), password }).parse(req.body)
    await throttle('reset-ip:' + req.ip, 40)
    // 시도 횟수를 먼저 올리고 커밋한다. 다섯 번 틀리면 그 번호는 쓸 수 없다
    const c = await one(`UPDATE email_codes SET attempts=attempts+1 WHERE id=(SELECT id FROM email_codes WHERE email=$1 ORDER BY created_at DESC LIMIT 1) AND expires_at>now() AND used_at IS NULL AND attempts<5 RETURNING *`, [b.email])
    if (!c || !safeEq(c.code_hash, hmac('reset:' + b.email + b.code))) { await strike('reset-ip:' + req.ip); return fail(400, 'reset_wrong') }
    const hash = await hashPassword(b.password)
    await tx(async (db) => {
      const u = await one(`SELECT * FROM users WHERE id=$1 AND email=$2 AND status='active' FOR UPDATE`, [c.user_id, b.email], db)
      if (!u) return fail(400, 'reset_wrong')
      const admin = ['admin', 'super_admin'].includes(u.role)
      if (admin && b.password.length < 12) fail(400, 'password_short')
      if (!await one('UPDATE email_codes SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id', [c.id], db)) fail(400, 'reset_wrong')
      await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [u.id, hash])
      // 다른 기기는 모두 로그아웃시킨다
      await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [u.id])
      if (admin) await audit(db, u.id, 'password.reset', u.id, {}, req.ip)
      await startSession(db, reply, u)
    })
    await q('DELETE FROM login_attempts WHERE key=$1', ['login:' + b.email])
    return { ok: true }
  })
  // 관리자 첫 가입. 열쇠가 맞고 실제 최고 관리자가 아직 없을 때만 열린다
  const setupOpen = async (key: unknown, db: Db = pool) => cfg.adminSetupKey.length >= 32 && typeof key === 'string' && safeEq(sha(key), sha(cfg.adminSetupKey))
    && !await one(`SELECT 1 FROM users WHERE NOT is_test AND role='super_admin' AND status='active' AND password_hash IS NOT NULL`, [], db)
  app.get('/api/auth/admin/setup', async (req, reply) => { reply.header('cache-control', 'no-store'); return { open: await setupOpen((req.query as Row).key) } })
  app.post('/api/auth/admin/setup', async (req, reply) => {
    const { key } = (req.body ?? {}) as Row
    await throttle('setup:' + req.ip, 10)
    if (!await setupOpen(key)) { await strike('setup:' + req.ip); return fail(404, 'setup_closed') }
    const b = z.object({ name: profile.name, lang: profile.lang.default('ko'), email: z.email().toLowerCase(), password: z.string().min(12).max(128) }).parse(req.body)
    const hash = await hashPassword(b.password)
    await tx(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(7003)')
      if (!await setupOpen(key, db)) fail(404, 'setup_closed')
      const u = must(await one(`INSERT INTO users (email,password_hash,name,lang,role) VALUES ($1,$2,$3,$4,'super_admin') RETURNING *`, [b.email, hash, b.name, b.lang], db))
      await audit(db, u.id, 'admin.setup', u.id, {}, req.ip)
      await startSession(db, reply, u)
    }).catch((e) => e.code === '23505' ? fail(409, 'email_taken') : Promise.reject(e))
    return { ok: true }
  })
  app.post('/api/auth/login', async (req, reply) => {
    const b = z.object({ email: z.email().toLowerCase(), password: z.string().max(128) }).parse(req.body)
    await throttle('login:' + b.email, 8)
    await throttle('ip:' + req.ip, 40)
    const u = await one('SELECT * FROM users WHERE email=$1', [b.email])
    if (!(await checkPassword(b.password, u?.password_hash))) {
      await Promise.all([strike('login:' + b.email), strike('ip:' + req.ip)])
      return fail(400, 'login_wrong')
    }
    if (u!.status !== 'active') fail(403, 'account_blocked')
    await tx((db) => startSession(db, reply, u!))
    return { ok: true }
  })
  app.post('/api/auth/elevate', async (req) => {
    const u = need(req)
    const b = z.object({ password: z.string().max(128) }).parse(req.body)
    await throttle('elevate:' + u.id, 5)
    if (!(await checkPassword(b.password, u.password_hash))) {
      await strike('elevate:' + u.id)
      fail(400, 'login_wrong')
    }
    await q(`UPDATE sessions SET elevated_until=now()+interval '10 minutes' WHERE token_hash=$1`, [req.tokenHash])
    return { ok: true }
  })
  app.post('/api/auth/logout', async (req, reply) => {
    if (req.tokenHash) await q('UPDATE sessions SET revoked_at=now() WHERE token_hash=$1', [req.tokenHash])
    reply.clearCookie(COOKIE, { path: '/' })
    return { ok: true }
  })

  // 2단계 기존 MOBIRO 통합 로그인. 일회용 코드를 서버 간 통신으로 교환하며, 설정 전에는 꺼져 있다.
  app.post('/api/auth/mobiro', async (req, reply) => {
    if (!cfg.ssoUrl || !cfg.ssoSecret) fail(503, 'integration_disabled')
    const b = z.object({ code: z.string().min(16).max(256) }).parse(req.body)
    const r = await fetch(cfg.ssoUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_id: cfg.ssoId, client_secret: cfg.ssoSecret, code: b.code }), signal: AbortSignal.timeout(5000) }).catch(() => null)
    if (!r?.ok) return fail(502, 'integration_failed')
    const id = z.object({ userId: z.string().min(1).max(100), name: text(60, 1), phone: z.string(), phoneVerified: z.boolean(), lang: z.enum(LANGS).default('vi'), country: z.string().default('VN') }).parse(await r.json())
    const phone = id.phoneVerified ? await normalizePhone(id.phone, id.country) : null
    const known = await tx(async (db) => {
      let u = await one('SELECT * FROM users WHERE mobiro_user_id=$1 FOR UPDATE', [id.userId], db)
      // 인증된 전화번호가 같고 아직 다른 MOBIRO 계정에 연결되지 않은 경우에만 연결
      if (!u && phone) u = await one('UPDATE users SET mobiro_user_id=$1 WHERE phone=$2 AND mobiro_user_id IS NULL RETURNING *', [id.userId, phone], db)
      // 동의 없이 신규 회원을 만들지 않는다: 약관 동의가 포함된 일반 가입으로 안내
      if (!u) return false
      if (u.status !== 'active') fail(403, 'account_blocked')
      await startSession(db, reply, u)
      return true
    })
    if (known) return { ok: true }
    // CHECK은 모비로가 확인한 정보로 가입할 수 있게 동의를 받을 때까지 맡아 둔다. 전화번호를 다시 인증하지 않는다
    if (isCheck(req)) {
      const t = token(), contact = phone ?? await normalizePhone(id.phone, id.country).catch(() => null)
      await q('DELETE FROM mobiro_joins WHERE expires_at<now() OR mobiro_id=$1', [id.userId])
      await q(`INSERT INTO mobiro_joins (ticket_hash,mobiro_id,name,phone,contact_phone,country,expires_at) VALUES ($1,$2,$3,$4,$5,$6,now()+interval '15 minutes')`, [sha(t), id.userId, id.name, phone, contact, id.country])
      reply.setCookie(JOIN, t, { httpOnly: true, sameSite: 'lax', secure: cfg.origin.startsWith('https'), path: '/api/auth', maxAge: 900 })
    }
    return fail(409, 'signup_required')
  })
  app.get('/api/auth/mobiro/join', async (req) => ({ name: (await joining(req.cookies[JOIN]))?.name ?? null }))
  app.post('/api/auth/mobiro/signup', async (req, reply) => {
    const b = z.object({ ...consents, country: z.string().optional() }).parse(req.body)
    await tx(async (db) => {
      const p = await one('DELETE FROM mobiro_joins WHERE ticket_hash=$1 AND expires_at>now() RETURNING *', [sha(req.cookies[JOIN] ?? '')], db)
      if (!p) return fail(400, 'ticket_expired')
      // 그 번호를 이미 다른 회원이 쓰면 연락처로만 둔다
      const taken = p.phone && await one('SELECT 1 FROM users WHERE phone=$1', [p.phone], db)
      await enroll(db, reply, { ...b, country: p.country }, { mobiro_user_id: p.mobiro_id, phone: taken ? null : p.phone, contact_phone: p.contact_phone })
    })
    reply.clearCookie(JOIN, { path: '/api/auth' })
    return { ok: true }
  })

  app.get('/api/me', async (req, reply) => {
    // CHECK은 앱을 열 때마다 로그인 기간을 늘려 고객이 다시 인증하지 않게 한다. 하루에 한 번만 쓴다. 관리자는 늘리지 않는다
    if (req.user && isCheck(req) && !['admin', 'super_admin'].includes(req.user.role)
      && await one(`UPDATE sessions SET expires_at=now()+$2*interval '1 day' WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at<now()+($2-1)*interval '1 day' RETURNING 1`, [req.tokenHash, CHECK_DAYS])) sessionCookie(reply, req.cookies[COOKIE]!, CHECK_DAYS * 24)
    await seen(req)
    return me(req)
  })
  app.patch('/api/me', async (req) => {
    const u = need(req)
    const b = z.object({ name: profile.name.optional(), lang: profile.lang.optional(), marketing: z.boolean().optional(), contact_phone: text(20, 8).optional(), email: z.email().toLowerCase().optional(), password: password.optional(), currentPassword: z.string().optional(), photo: uuid.nullish() }).parse(req.body)
    const contact = b.contact_phone ? await normalizePhone(b.contact_phone, u.country) : null
    if ((b.email || b.password) && u.password_hash) {
      await throttle('elevate:' + u.id, 5)
      if (!(await checkPassword(b.currentPassword ?? '', u.password_hash))) {
        await strike('elevate:' + u.id)
        fail(400, 'login_wrong')
      }
    }
    const old = await tx(async (db) => {
      await db.query('UPDATE users SET name=COALESCE($2,name), lang=COALESCE($3,lang), marketing_consent=COALESCE($4,marketing_consent), email=COALESCE($5,email), password_hash=COALESCE($6,password_hash), contact_phone=COALESCE($7,contact_phone) WHERE id=$1',
        [u.id, b.name, b.lang, b.marketing, b.email, b.password ? await hashPassword(b.password) : null, contact])
      if (b.password) await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND token_hash<>$2 AND revoked_at IS NULL', [u.id, req.tokenHash])
      if (b.marketing !== undefined && b.marketing !== u.marketing_consent) await db.query(`INSERT INTO consents (user_id,type,version,granted) VALUES ($1,'marketing',$2,$3)`, [u.id, await termsVersion('marketing', isCheck(req), db), b.marketing])
      if (b.photo === undefined) return []
      const had = (await filesOf('user_photo', u.id, db)).map((f) => f.id)
      if (b.photo && !had.includes(b.photo)) await attach(db, [b.photo], u.id, 'user_photo', u.id)
      return dropFiles(db, had.filter((x) => x !== b.photo))
    })
    await unlinkAll(old)
    return { ok: true }
  })
  app.get('/api/me/export', async (req, reply) => {
    const u = need(req)
    const data = {
      profile: await one('SELECT name,phone,contact_phone,email,lang,country,marketing_consent,zalo_user_id,created_at FROM users WHERE id=$1', [u.id]),
      consents: await q('SELECT c.type,c.version,c.granted,c.at,b.code AS booking FROM consents c LEFT JOIN check_bookings b ON b.id=c.booking_id WHERE c.user_id=$1 ORDER BY c.id', [u.id]),
      vehicles: await q('SELECT * FROM vehicles WHERE user_id=$1 AND deleted_at IS NULL', [u.id]),
      quoteRequests: await q('SELECT code,items,symptom,notes,status,created_at FROM quote_requests WHERE user_id=$1', [u.id]),
      bookings: await q('SELECT code,title_ko,title_vi,status,slot_start,price_final,created_at FROM bookings WHERE user_id=$1', [u.id]),
      checkBookings: await q('SELECT code,vehicle,listing_url,address,seller_name,seller_phone,mode,contract,notes,slot_start,status,total,refund_account,created_at FROM check_bookings WHERE user_id=$1', [u.id]),
      checkReports: await q('SELECT b.code,r.edition,r.at,r.content,r.private FROM check_reports r JOIN check_bookings b ON b.id=r.booking_id WHERE b.user_id=$1', [u.id]),
      checkReviews: await q('SELECT rating,keywords,body,created_at FROM check_reviews WHERE user_id=$1', [u.id]),
      reviews: await q('SELECT overall,body,created_at FROM reviews WHERE user_id=$1', [u.id]),
      checkAccess: await q('SELECT app,at,device,os FROM check_access WHERE user_id=$1 ORDER BY id', [u.id]),
      inquiries: await q('SELECT ref_code,body,reply,created_at FROM inquiries WHERE user_id=$1', [u.id]),
    }
    await audit({ query: (s, p) => q(s, p).then((rows) => ({ rows, rowCount: rows.length })) }, u.id, 'pii.export_self', u.id, {}, req.ip)
    return reply.header('content-disposition', 'attachment; filename="mobiro-care-my-data.json"').send(data)
  })
  app.delete('/api/me', async (req, reply) => {
    const u = need(req)
    const paths = await tx(async (db) => {
      if (await one('SELECT 1 FROM shop_members WHERE user_id=$1', [u.id], db)) fail(409, 'partner_cannot_leave')
      if (await one('SELECT 1 FROM check_experts WHERE user_id=$1', [u.id], db)) fail(409, 'partner_cannot_leave')
      if (['admin', 'super_admin'].includes(u.role)) throw new AppError(409, 'forbidden')
      if (await one('SELECT 1 FROM bookings WHERE user_id=$1 AND status=ANY($2)', [u.id, ACTIVE], db)) fail(409, 'active_bookings')
      if (await one('SELECT 1 FROM check_bookings WHERE user_id=$1 AND (status=ANY($2) OR refund_due>0 OR transfer_reported_at IS NOT NULL)', [u.id, CHECK_ACTIVE], db)) fail(409, 'active_bookings')
      await forgetConsults(db, u.id)
      // 거래·정산 기록은 남기되 개인을 식별하는 값은 지운다
      await db.query(`UPDATE users SET phone=NULL,contact_phone=NULL,email=NULL,password_hash=NULL,name='—',mobiro_user_id=NULL,zalo_user_id=NULL,marketing_consent=false,status='deleted',deleted_at=now() WHERE id=$1`, [u.id])
      await db.query(`UPDATE vehicles SET plate='—',vin=NULL,mobiro_vehicle_id=NULL,is_primary=false,deleted_at=now() WHERE user_id=$1`, [u.id])
      await db.query(`UPDATE quote_requests SET symptom='',notes='',status=CASE WHEN status='open' THEN 'cancelled' ELSE status END WHERE user_id=$1`, [u.id])
      await db.query(`UPDATE check_bookings SET address='—',seller_name='',seller_phone='',notes='',listing_url=NULL,refund_account='' WHERE user_id=$1`, [u.id])
      await db.query('DELETE FROM notifications WHERE user_id=$1', [u.id])
      await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1', [u.id])
      await db.query('DELETE FROM push_subs WHERE user_id=$1', [u.id])
      await db.query('DELETE FROM check_access WHERE user_id=$1', [u.id])
      await db.query('DELETE FROM check_member_tests WHERE user_id=$1', [u.id])
      await audit(db, u.id, 'user.delete_self', u.id, {}, req.ip)
      await closeShares(db, u.id)
      return forgetCustomer(db, u.id)
    })
    await unlinkAll(paths)
    reply.clearCookie(COOKIE, { path: '/' })
    return { ok: true }
  })
}
