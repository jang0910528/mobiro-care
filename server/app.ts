import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import statics from '@fastify/static'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ZodError } from 'zod'
import { trialGate } from './trial.ts'
import { AppError, cfg, fail, one, q, sha } from './core.ts'
import type { User } from './bookings.ts'
import { BASE, forwarded, mountOf, moved, COOKIE, oldCheck, rewriteUrl, underCheck } from './http.ts'
import authRoutes from './auth.ts'
import zaloRoutes from './zalo.ts'
import publicRoutes from './public.ts'
import customerRoutes from './customer.ts'
import partnerRoutes from './partner.ts'
import adminRoutes from './admin.ts'
import fileRoutes from './files.ts'
import checkPublicRoutes from './check/public.ts'
import checkCustomerRoutes from './check/customer.ts'
import checkExpertRoutes from './check/expert.ts'
import checkAfterRoutes from './check/after.ts'
import checkChecklistRoutes from './check/checklist.ts'
import checkInspectionRoutes from './check/inspection.ts'
import checkAdminRoutes from './check/admin.ts'
import checkPayoutRoutes from './check/payouts.ts'
import checkShareRoutes from './check/share.ts'
import checkConsultRoutes from './check/consult.ts'
import checkStatsRoutes from './check/stats.ts'

export async function build(opts: { logger?: boolean; stream?: { write: (line: string) => void } } = {}) {
  // 프록시 1단 뒤에서만 X-Forwarded-For를 신뢰
  // 공유 링크의 주소는 그 자체가 열쇠이므로 기록에 남기지 않는다
  const req = (r: any) => ({ method: r.method, url: r.url.replace(/(\/shared\/|\/s\/)[^/?]+/, '$1***').replace(/(\/zalo\/callback)\?.*/, '$1?***'), host: r.host, remoteAddress: r.ip })
  // 넘겨준 서버를 확인한 때에만 그 서버가 알려 준 접속자 IP를 쓴다. 로그인 횟수 제한이 사람마다 따로 걸리게 한다
  const incoming = (r: any) => { if (forwarded(r.headers) && r.headers['x-mobiro-ip']) r.headers['x-forwarded-for'] = r.headers['x-mobiro-ip']; return rewriteUrl(r) }
  const app = Fastify({ rewriteUrl: incoming, logger: opts.logger ? { serializers: { req }, ...(opts.stream && { stream: opts.stream }) } : false, // 숫자 1은 이 버전에서 아무도 믿지 않는 것과 같으므로 함수로 적는다. 바로 앞 서버가 적은 마지막 IP만 쓴다
    trustProxy: cfg.prod || cfg.proxyKey ? (_ip: string, hop: number) => hop < 1 : false, bodyLimit: 256 * 1024 })
  await app.register(cookie)
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } })
  const tileHost = new URL(cfg.mapTiles.replace('{s}', 'a').replace(/\{.\}/g, '0')).origin
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'blob:', tileHost], mediaSrc: ["'self'", 'blob:'], styleSrc: ["'self'", "'unsafe-inline'"], scriptSrc: ["'self'"], connectSrc: ["'self'"], frameAncestors: ["'none'"], upgradeInsecureRequests: cfg.prod ? [] : null } },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, crossOriginEmbedderPolicy: false,
    hsts: cfg.prod,
  })

  if (cfg.proxyKey && cfg.checkOrigin) app.addHook('onRequest', async (req, reply) => {
    // 앱 주소로 바로 들어온 화면은 mobiro.co의 /check나 /care로 보낸다. Care와 관리자는 제 주소에서 그대로 연다
    const url = req.originalUrl, mounted = mountOf(url)
    if (forwarded(req.headers) || (!mounted && req.host === new URL(cfg.origin).host) || req.method !== 'GET' || /^(\/check|\/care)?\/(api|assets)\/|^[^?]*\.\w+(\?|$)/.test(url)) return
    return reply.header('cache-control', 'no-store').redirect(cfg.checkOrigin + (mounted ? url : moved(url)))
  })
  trialGate(app)
  const origins = [cfg.origin, cfg.checkOrigin].filter(Boolean)
  app.decorateRequest('user', null)
  app.decorateRequest('tokenHash', '')
  app.decorateRequest('elevated', false)
  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return
    // 쿠키 인증이므로 다른 출처에서 온 변경 요청을 거부(CSRF)
    if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin && !origins.includes(req.headers.origin)) fail(403, 'bad_origin')
    const t = req.cookies[COOKIE]
    if (!t) return
    req.tokenHash = sha(t)
    const s = await one(`SELECT u.*, s.elevated_until > now() AS elevated FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND s.revoked_at IS NULL AND u.status='active'`, [req.tokenHash])
    if (!s) return
    req.elevated = !!s.elevated
    req.user = s as User
    if (Date.now() - s.last_active_at.getTime() > 10 * 60e3) await q('UPDATE users SET last_active_at=now() WHERE id=$1', [s.id])
  })
  app.setErrorHandler((e: any, req, reply) => {
    if (e instanceof AppError) return reply.code(e.status).send({ error: e.code })
    if (e instanceof ZodError) return reply.code(400).send({ error: 'invalid_input', fields: e.issues.map((i) => i.path.join('.')) })
    if (e.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ error: 'file_too_large' })
    if (e.code === '23505') return reply.code(409).send({ error: 'duplicate' })
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: 'invalid_input' })
    req.log.error(e)
    if (!opts.logger) console.error(e)
    return reply.code(500).send({ error: 'server_error' })
  })

  app.get('/api/health', async () => ({ ok: !!(await one('SELECT 1')) }))
  for (const r of [authRoutes, zaloRoutes, publicRoutes, customerRoutes, partnerRoutes, adminRoutes, fileRoutes, checkPublicRoutes, checkCustomerRoutes, checkExpertRoutes, checkInspectionRoutes, checkAfterRoutes, checkChecklistRoutes, checkAdminRoutes, checkPayoutRoutes, checkShareRoutes, checkStatsRoutes, checkConsultRoutes]) await app.register(r)

  const dist = resolve(import.meta.dirname, '../dist')
  if (existsSync(dist)) {
    await app.register(statics, { root: dist, index: false, setHeaders: (res: any, path) => void (res.setHeader ?? res.header).call(res, 'cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') })
    /** Care와 관리자 화면이 부르는 파일도 그 자리 아래에서 찾게 한다 */
    const under = (mount: string, file: string) => readFileSync(resolve(dist, file), 'utf8').replace(/((?:src|href)=")\/(?=[\w])/g, `$1${mount}/`)
    const page = (req: FastifyRequest, reply: FastifyReply) => {
      // 관리자는 CHECK과 Care를 함께 보므로 /check/admin 한 곳에 둔다
      const url = req.url, mount = mountOf(url), area = /^(?:\/care)?\/(partner)(?=\/|\?|$)|^(?:\/check)?\/(admin)(?=\/|\?|$)/.exec(url)?.slice(1).find(Boolean), check = underCheck(req), old = oldCheck(req)
      if (url.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method) || /\.\w+$/.test(url.split('?')[0]) || (check && !cfg.checkOrigin) || (old && area)) return reply.code(404).send({ error: 'not_found' })
      // 공유 링크의 주소가 검색이나 다른 사이트에 남지 않게 한다
      if (/^(\/check)?\/s\//.test(url)) reply.header('x-robots-tag', 'noindex, nofollow').header('referrer-policy', 'no-referrer')
      if (old) {
        // 열어 둔 옛 창이 새 버전을 살피는 요청이다. 모르는 파일을 하나 보여 주면 그 창이 스스로 다시 열려 새 주소로 온다
        if ((req.headers['sec-fetch-mode'] ?? 'navigate') !== 'navigate') return reply.type('text/html').send('<script src="/assets/moved.js"></script>')
        return reply.redirect(moved(url))
      }
      if (/^\/care\/admin(\/|\?|$)/.test(url)) return reply.redirect(url.replace('/care', BASE))
      if (mount && (area || !check)) return reply.type('text/html').header('cache-control', 'no-cache').send(under(mount, `${area ?? 'index'}.html`))
      return reply.sendFile(check ? (/^\/check\/expert(\/|\?|$)/.test(url) ? 'check-pro.html' : 'check.html') : `${area ?? 'index'}.html`)
    }
    app.get('/', page)
    // 옛 주소에 깔린 일꾼(서비스 워커)은 스스로 치우게 한다. 새 일꾼은 /check/sw.js에 있다
    const retire = (reply: FastifyReply) => reply.type('text/javascript').header('cache-control', 'no-cache').send("self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('check-')).map((k) => caches.delete(k)))).then(() => self.registration.unregister())))")
    app.get('/sw.js', (req, reply) => oldCheck(req) ? retire(reply) : reply.sendFile('sw.js'))
    app.get('/check-sw.js', (req, reply) => underCheck(req) ? reply.sendFile('check-sw.js') : retire(reply))
    app.setNotFoundHandler(page)
  }
  return app
}
