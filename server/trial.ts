// 아직 열지 않은 MOBIRO Care의 접속 암호. ACCESS_CODE가 있을 때만 켜진다. MOBIRO CHECK 주소에서는 묻지 않는다.
import type { FastifyInstance } from 'fastify'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { strike, throttle } from './auth.ts'
import { cfg } from './core.ts'
import { isCheck } from './http.ts'

const COOKIE = 'care_trial'
const mark = (s: string) => createHmac('sha256', cfg.secret || 'dev').update('trial:' + s).digest('hex')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const page = (next: string, bad = '') => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MOBIRO Care</title>
<style>body{font:16px/1.6 system-ui,sans-serif;color:#161b26;background:#f4f5fa;max-width:360px;margin:18vh auto 0;padding:0 20px}h1{font-size:22px;margin:0 0 4px}input,button{font:inherit;width:100%;min-height:48px;box-sizing:border-box;border-radius:14px}input{border:1px solid #9aa5a0;padding:0 12px;margin:4px 0 12px}button{border:0;background:#315ff2;color:#fff;font-weight:700}p{margin:0 0 20px}.bad{color:#b3261e}</style></head>
<body><h1>MOBIRO Care</h1><p>받은 접속 암호를 넣어 주세요. / Nhập mã truy cập.</p>${bad && `<p class="bad" role="alert">${bad}</p>`}
<form method="post" action="/trial"><input type="hidden" name="next" value="${esc(next)}"><label>접속 암호<input name="code" required autocomplete="off" autocapitalize="none" autofocus></label><button>들어가기</button></form></body></html>`

export function trialGate(app: FastifyInstance) {
  // 정식으로 열 때까지 두 주소 모두 검색에 나오지 않게 한다. 링크 미리보기에는 영향이 없다
  if (cfg.noindex) app.addHook('onRequest', async (_req, reply) => void reply.header('x-robots-tag', 'noindex, nofollow'))
  if (!cfg.accessCode) return
  const pass = mark(cfg.accessCode)
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 4096 }, (_req, body, ok) => ok(null, Object.fromEntries(new URLSearchParams(body as string))))
  app.addHook('onRequest', async (req, reply) => {
    if (isCheck(req)) return
    const path = req.url.split('?')[0]
    if (same(req.cookies[COOKIE] ?? '', pass) || (req.method === 'POST' && path === '/trial') || /^\/((?:check-|pro-|admin-)?icon-\w+\.png|[\w-]+\.webmanifest|zalo_verifier[\w-]+\.html)$/.test(path)) return
    reply.code(401).header('cache-control', 'no-store')
    return path.startsWith('/api/') ? reply.send({ error: 'access_code' }) : reply.type('text/html').send(page(req.method === 'GET' ? req.url : '/'))
  })
  app.post('/trial', async (req, reply) => {
    const { code = '', next = '/' } = (req.body ?? {}) as Record<string, string>
    const to = /^\/(?![/\\])/.test(next) ? next : '/'
    reply.header('cache-control', 'no-store')
    // 짧은 암호도 차례로 넣어 맞힐 수 없게 한다
    const key = 'trial:' + req.ip
    try { await throttle(key, 10) } catch { return reply.code(429).type('text/html').send(page(to, '너무 많이 틀렸습니다. 잠시 뒤에 다시 넣어 주세요. / Sai quá nhiều lần, vui lòng thử lại sau.')) }
    if (!same(mark(code.trim()), pass)) { await strike(key); return reply.code(401).type('text/html').send(page(to, '암호가 맞지 않습니다. / Mã không đúng.')) }
    return reply.setCookie(COOKIE, pass, { path: '/', httpOnly: true, sameSite: 'lax', secure: cfg.prod, maxAge: 90 * 86400 }).redirect(to, 303)
  })
}
