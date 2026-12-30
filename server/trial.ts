// 시험용 사이트의 접속 암호. ACCESS_CODE가 있을 때만 켜진다. 데모 데이터와 화면에 뜨는 인증번호를 아무나 보지 못하게 한다.
import type { FastifyInstance } from 'fastify'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strike, throttle } from './auth.ts'
import { cfg } from './core.ts'
import { isCheck } from './http.ts'

const COOKIE = 'care_trial'
const mark = (s: string) => createHmac('sha256', cfg.secret || 'dev').update('trial:' + s).digest('hex')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
/** 링크를 공유할 때 보이는 그림과 문구. CHECK 화면의 것을 그대로 쓴다 */
const share = (file: string) => {
  const at = ['dist', 'web'].map((d) => resolve(import.meta.dirname, '..', d, file)).find((p) => existsSync(p))
  return at ? (readFileSync(at, 'utf8').match(/<meta (?:property="og:|name="(?:description|twitter:))[^>]*>/g) ?? []).join('') : ''
}
/** 카카오톡, 잘로, 페이스북처럼 미리보기를 만드는 프로그램. 브라우저만 sec-fetch-mode를 보낸다 */
const robot = (h: Record<string, unknown>) => !h['sec-fetch-mode'] || /bot|externalhit|scrap|crawl|preview/i.test(String(h['user-agent'] ?? ''))
const page = (next: string, bad = '', meta = '') => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MOBIRO CHECK</title>${meta}
<style>body{font:16px/1.6 system-ui,sans-serif;color:#161b26;background:#f4f5fa;max-width:360px;margin:18vh auto 0;padding:0 20px}h1{font-size:22px;margin:0 0 4px}input,button{font:inherit;width:100%;min-height:48px;box-sizing:border-box;border-radius:14px}input{border:1px solid #9aa5a0;padding:0 12px;margin:4px 0 12px}button{border:0;background:#315ff2;color:#fff;font-weight:700}p{margin:0 0 20px}.bad{color:#b3261e}</style></head>
<body><h1>MOBIRO CHECK</h1><p>받은 접속 암호를 넣어 주세요. / Nhập mã truy cập.</p>${bad && `<p class="bad" role="alert">${bad}</p>`}
<form method="post" action="/trial"><input type="hidden" name="next" value="${esc(next)}"><label>접속 암호<input name="code" required autocomplete="off" autocapitalize="none" autofocus></label><button>들어가기</button></form></body></html>`

export function trialGate(app: FastifyInstance) {
  if (!cfg.accessCode) return
  const pass = mark(cfg.accessCode), user = share('check.html'), pro = share('check-pro.html')
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 4096 }, (_req, body, ok) => ok(null, Object.fromEntries(new URLSearchParams(body as string))))
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-robots-tag', 'noindex, nofollow')
    const path = req.url.split('?')[0]
    if (same(req.cookies[COOKIE] ?? '', pass) || (req.method === 'POST' && path === '/trial') || /^\/(icon-\d+\.png|og-check\.jpg|[\w-]+\.webmanifest|zalo_verifier[\w-]+\.html)$/.test(path)) return
    reply.code(401).header('cache-control', 'no-store')
    if (path.startsWith('/api/')) return reply.send({ error: 'access_code' })
    // 미리보기는 200인 화면만 읽는다. 브라우저에는 401로 두어 앱이 이 화면을 저장하지 않게 한다
    const meta = !isCheck(req) || !['GET', 'HEAD'].includes(req.method) || /^\/(admin|partner)(\/|$)|\.\w+$/.test(path) ? '' : /^\/expert(\/|$)/.test(path) ? pro : user
    if (meta && robot(req.headers)) reply.code(200)
    return reply.type('text/html').send(page(req.method === 'GET' ? req.url : '/', '', meta))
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
