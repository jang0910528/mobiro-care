// mobiro.co(Cloudflare)가 /check를 이 앱으로 넘기는 길. 실제 전달 코드를 앞에 세우고 진짜 연결로 시험한다
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, describe, it } from 'node:test'
// @ts-expect-error 형식 없는 배포용 파일
import worker from '../deploy/cloudflare-worker.js'
const { app: first, cfg, one, pool } = await import('./helpers.ts')
const { build } = await import('../server/app.ts')
await first.close()
const SITE = 'https://mobiro.test', KEY = 'k'.repeat(40), old = { checkOrigin: cfg.checkOrigin }
Object.assign(cfg, { checkOrigin: SITE, proxyKey: KEY })
const app = await build(); let APP = ''
before(async () => { APP = await app.listen({ port: 0, host: '127.0.0.1' }) })
after(async () => { Object.assign(cfg, old, { proxyKey: '' }); await app.close(); await pool.end() })
/** 브라우저가 mobiro.co에 보낸 요청 */
const visit = (path: string, init: any = {}, ip = '203.0.113.7', env: any = { APP, PROXY_KEY: KEY }): Promise<Response> => worker.fetch(new Request(SITE + path, { ...init, headers: { 'cf-connecting-ip': ip, ...init.headers } }), env)
const post = (path: string, body: any, headers = {}, ip?: string) => visit(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: SITE, ...headers } }, ip)
const skip = !existsSync('dist/check.html') && '빌드가 필요'

describe('mobiro.co에서 넘어온 요청', () => {
  it('화면이 mobiro.co 주소 그대로 열린다', { skip }, async () => {
    for (const p of ['/check', '/check/bookings', '/check/expert/apply']) { const r = await visit(p); assert.equal(r.status, 200, p); assert.match(await r.text(), /MOBIRO CHECK/) }
    assert.match((await visit('/check/sw.js')).headers.get('content-type')!, /javascript/)
  })
  it('경로 /check*, /care*에 함께 걸리는 모비로의 주소는 손대지 않고 모비로로 보낸다', { skip }, async (t) => {
    for (const p of ['/check?utm_source=pwa', '/care?x=1']) assert.match(await (await visit(p)).text(), /MOBIRO C(HECK|are)/, p)
    const sent: Request[] = []
    t.mock.method(globalThis, 'fetch', async (r: Request) => { sent.push(r); return new Response('모비로') })
    for (const p of ['/checkin?a=1', '/careers', '/check-up/x']) {
      const req = new Request(SITE + p, { headers: { cookie: 'mobiro_session=1' } })
      assert.equal(await (await worker.fetch(req, { APP, PROXY_KEY: KEY })).text(), '모비로'); assert.equal(sent.at(-1), req, p)
    }
  })
  it('관리자와 정비예약도 mobiro.co에서 열리고, 부르는 파일이 모두 그 아래에 있다', { skip }, async () => {
    for (const [p, name, at] of [['/check/admin', 'MOBIRO Admin', '/check/'], ['/check/admin/bookings', 'MOBIRO Admin', '/check/'], ['/care', 'MOBIRO Care', '/care/'], ['/care/gara?category=1', 'MOBIRO Care', '/care/'], ['/care/partner/settings', 'MOBIRO Care Partner', '/care/']]) {
      const r = await visit(p!), html = await r.text(); assert.equal(r.status, 200, p); assert.equal(/<title>(.*?)</.exec(html)?.[1], name, p)
      const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!); assert.ok(files.length > 3)
      for (const f of files) { assert.ok(f.startsWith(at!), `${p}: ${f}`); assert.equal((await visit(f)).status, 200, f) }
    }
    assert.equal((await visit('/care/admin/shops')).headers.get('location'), '/check/admin/shops')
    assert.equal((await visit('/care/api/bootstrap')).status, 200); assert.match(await (await visit('/care/sw.js')).text(), /care-v/)
    assert.equal((await visit('/care/none.js')).status, 404)
  })
  it('가입하면 쿠키가 전해지고, 기록에는 접속자의 IP가 남는다. 꾸민 IP는 쓰지 않는다', async () => {
    const r = await post('/check/api/auth/email/signup', { email: 'proxy@x.test', password: 'mat-khau-1', name: 'Khách', phone: '0901 222 333', country: 'VN', lang: 'vi', terms: true, privacy: true, marketing: false }, { 'x-forwarded-for': '1.1.1.1', 'x-mobiro-ip': '2.2.2.2' })
    assert.equal(r.status, 200, await r.clone().text())
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '); assert.match(cookie, /care_session=/)
    assert.equal((await (await visit('/check/api/me', { headers: { cookie: 'other=1; ' + cookie } })).json() as any).user.name, 'Khách')
    assert.equal((await visit('/check/api/me/export', { headers: { cookie } })).status, 200)
    assert.equal((await one(`SELECT ip FROM audit_logs WHERE action='pii.export_self' ORDER BY id DESC LIMIT 1`))!.ip, '203.0.113.7')
  })
  it('다른 사이트에서 온 변경은 막는다', async () => assert.equal((await post('/check/api/auth/login', { email: 'a@b.co', password: 'x' }, { origin: 'https://evil.test' })).status, 403))
  it('모비로 앱의 쿠키와 잘못된 열쇠는 통하지 않는다', async () => {
    const seen: any[] = [], s = createServer((q, r) => { seen.push(q.headers); r.end('ok') }); await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok))
    await visit('/check/api/me', { headers: { cookie: 'token=mobiro-secret; care_session=abc; zalo_state=1; mobiro_join=2' } }, '203.0.113.7', { APP: 'http://127.0.0.1:' + (s.address() as AddressInfo).port, PROXY_KEY: KEY }); s.close()
    assert.equal(seen[0].cookie, 'care_session=abc; zalo_state=1; mobiro_join=2')
    const bad = await visit('/check/bookings', {}, '203.0.113.7', { APP, PROXY_KEY: 'wrong' }); assert.equal(bad.status, 302)
  })
  it('앱이 멈추면 안내를 보여 준다', async () => { const r = await visit('/check', {}, '203.0.113.7', { APP: 'http://127.0.0.1:1', PROXY_KEY: KEY }); assert.equal(r.status, 502) })
})
describe('앱 주소로 바로 들어온 사람', () => {
  const go = async (host: string, url: string) => (await app.inject({ url, headers: { host } }))
  it('mobiro.co/check의 같은 화면으로 간다', async () => {
    for (const [a, z] of [['/', '/check'], ['/check', '/check'], ['/check/bookings?x=1', '/check/bookings?x=1'], ['/pro/working', '/check/expert/working'], ['/bookings', '/check/bookings'], ['/admin/shops', '/check/admin/shops'], ['/care/me', '/care/me']]) { const r = await go('mobiro-check.test', a!); assert.equal(r.headers.location, SITE + z, a) }
  })
  it('Care와 관리자는 제 주소에서 그대로 열린다', { skip }, async () => {
    const care = new URL(cfg.origin).host; for (const p of ['/', '/admin', '/partner']) assert.equal((await go(care, p)).statusCode, 200, p)
    assert.equal((await go(care, '/api/health')).statusCode, 200)
  })
})
