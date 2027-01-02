import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import statics from '@fastify/static'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { ZodError } from 'zod'
import { trialGate } from './trial.ts'
import { AppError, cfg, fail, one, q, sha } from './core.ts'
import type { User } from './bookings.ts'
import { COOKIE, isCheck, moved } from './http.ts'
import authRoutes from './auth.ts'
import zaloRoutes from './zalo.ts'
import publicRoutes from './public.ts'
import customerRoutes from './customer.ts'
import partnerRoutes from './partner.ts'
import adminRoutes from './admin.ts'
import operatorRoutes from './operators.ts'
import fileRoutes from './files.ts'
import checkPublicRoutes from './check/public.ts'
import checkCustomerRoutes from './check/customer.ts'
import checkExpertRoutes from './check/expert.ts'
import checkAfterRoutes from './check/after.ts'
import checkChecklistRoutes from './check/checklist.ts'
import checkInspectionRoutes from './check/inspection.ts'
import checkAdminRoutes from './check/admin.ts'
import checkPayoutRoutes from './check/payouts.ts'
import checkAnalysisRoutes from './check/analysis.ts'
import checkShareRoutes from './check/share.ts'
import checkConsultRoutes from './check/consult.ts'
import checkStatsRoutes from './check/stats.ts'
import checkSummaryRoutes from './check/summary.ts'
import checkVisitRoutes from './check/visits.ts'
import checkMemberRoutes from './check/members.ts'
import checkPeopleRoutes from './check/people.ts'
import check3dRoutes from './check/models3d.ts'
import checkShowroomRoutes from './check/showrooms.ts'
import checkTermsRoutes from './check/terms.ts'
import { keepAlive } from './keep-alive.ts'
import pushRoutes, { pushDue } from './push.ts'

export async function build(opts: { logger?: boolean; stream?: { write: (line: string) => void } } = {}) {
  // 프록시 1단 뒤에서만 X-Forwarded-For를 신뢰
  // 공유 링크의 주소는 그 자체가 열쇠이므로 기록에 남기지 않는다
  const req = (r: any) => ({ method: r.method, url: r.url.replace(/(\/shared\/|\/s\/)[^/?]+/, '$1***').replace(/(\/zalo\/callback)\?.*/, '$1?***'), host: r.host, remoteAddress: r.ip })
  const app = Fastify({ logger: opts.logger ? { serializers: { req }, ...(opts.stream && { stream: opts.stream }) } : false, // 숫자 1은 이 버전에서 아무도 믿지 않는 것과 같으므로 함수로 적는다. 바로 앞 서버가 적은 마지막 IP만 쓴다
    trustProxy: cfg.prod ? (_ip: string, hop: number) => hop < 1 : false, bodyLimit: 256 * 1024 })
  await app.register(cookie)
  await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } })
  const tileHost = new URL(cfg.mapTiles.replace('{s}', 'a').replace(/\{.\}/g, '0')).origin
  await app.register(helmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'blob:', tileHost], mediaSrc: ["'self'", 'blob:'], styleSrc: ["'self'", "'unsafe-inline'"], scriptSrc: ["'self'"], connectSrc: ["'self'", 'blob:'], frameAncestors: ["'none'"], upgradeInsecureRequests: cfg.prod ? [] : null } },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, crossOriginEmbedderPolicy: false,
    hsts: cfg.prod,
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

  // 무언가 바꾼 요청이 끝나면 새로 생긴 알림을 기기로 보낸다. 응답은 기다리지 않는다
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/') && req.url !== '/api/check/visit' && !['GET', 'HEAD'].includes(req.method) && reply.statusCode < 400) keepAlive(pushDue((e, m) => req.log.error(e, m)).catch((e) => req.log.error(e, 'push job failed')))
  })

  app.get('/api/health', async () => ({ ok: !!(await one('SELECT 1')) }))
  for (const r of [authRoutes, zaloRoutes, publicRoutes, customerRoutes, partnerRoutes, adminRoutes, operatorRoutes, fileRoutes, checkPublicRoutes, checkCustomerRoutes, checkExpertRoutes, checkInspectionRoutes, checkAnalysisRoutes, checkAfterRoutes, checkChecklistRoutes, checkAdminRoutes, checkPayoutRoutes, checkShareRoutes, checkStatsRoutes, checkSummaryRoutes, checkVisitRoutes, checkMemberRoutes, checkPeopleRoutes, checkConsultRoutes, check3dRoutes, checkShowroomRoutes, checkTermsRoutes, pushRoutes]) await app.register(r)

  const dist = resolve(import.meta.dirname, '../dist')
  if (existsSync(dist)) {
    // 크기와 날짜로 만든 표시(ETag, Last-Modified)를 쓰지 않는다. 배포한 파일은 날짜가 모두 같고, 새 버전도 크기가 같으면 '바뀐 것 없음'이라고 답해 옛 화면이 남는다
    await app.register(statics, { root: dist, index: false, preCompressed: true, etag: false, lastModified: false, setHeaders: (res: any, path) => void (res.setHeader ?? res.header).call(res, 'cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') })
    const page = (req: FastifyRequest, reply: FastifyReply) => {
      // 관리자는 CHECK과 Care를 함께 보므로 두 주소에서 모두 열린다
      const url = req.url, check = isCheck(req), area = /^\/(partner|admin|expert)(?=\/|\?|$)/.exec(url)?.[1]
      if (url.startsWith('/api/') || !['GET', 'HEAD'].includes(req.method) || /\.\w+$/.test(url.split('?')[0])) return reply.code(404).send({ error: 'not_found' })
      if (!check) return reply.sendFile(area === 'partner' || area === 'admin' ? `${area}.html` : 'index.html')
      const now = moved(url)
      if (now) return reply.redirect(now)
      if (area === 'partner') return reply.code(404).send({ error: 'not_found' })
      // 공유 링크의 주소가 검색이나 다른 사이트에 남지 않게 한다
      if (url.startsWith('/s/')) reply.header('x-robots-tag', 'noindex, nofollow').header('referrer-policy', 'no-referrer')
      return reply.sendFile(area === 'expert' ? 'check-pro.html' : area === 'admin' ? 'admin.html' : 'check.html')
    }
    app.get('/', page)
    // 두 앱의 일꾼(서비스 워커)은 하는 일이 달라 주소에 맞는 것을 준다
    app.get('/sw.js', (req, reply) => reply.sendFile(isCheck(req) ? 'check-sw.js' : 'sw.js'))
    app.setNotFoundHandler(page)
  }
  return app
}
