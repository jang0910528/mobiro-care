// CHECK 주소(check.mobiro.co)와 고객 로그인(잘로·이메일, 전화번호 인증 없음)
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { fakeZalo } from './fake-zalo.ts'
const who = { id: '7001', name: 'Khách Zalo' }, zalo = fakeZalo('zalo-secret', who), ids: Record<string, any> = {}
/** 모비로 서버를 흉내 낸다. 코드마다 정해 둔 회원을 준다 */
const mobiro = createServer((q, r) => { let b = ''; q.on('data', (x) => b += x).on('end', () => { const id = ids[JSON.parse(b).code]; r.writeHead(id ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(id ?? {})) }) })
const up = async (s: any) => { await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok)); return 'http://127.0.0.1:' + (s.address() as AddressInfo).port }
const at = await up(zalo), sso = await up(mobiro)
const { app, cfg, one, pool, q } = await import('./helpers.ts')
after(async () => { zalo.close(); mobiro.close(); await app.close(); await pool.end() })
Object.assign(cfg.zalo, { id: '123', secret: 'zalo-secret', oauth: at, graph: at }); Object.assign(cfg, { ssoUrl: sso, ssoId: 'x', ssoSecret: 'y' })
const HOST = new URL(cfg.checkOrigin).host
let ip = 1
class Browser {
  jar: Record<string, string> = {}
  ip = `10.9.0.${ip++}`
  async go(method: string, url: string, body?: any, headers: Record<string, string> = {}) {
    const r = await app.inject({ method: method as any, url, payload: body, remoteAddress: this.ip, headers: { host: HOST, ...headers }, cookies: this.jar })
    for (const c of r.cookies) if (c.value) this.jar[c.name] = c.value; else delete this.jar[c.name]
    return r
  }
  me = async () => (await this.go('GET', '/api/me')).json().user
  async zalo(to: string) {
    const go = (await this.go('GET', '/api/auth/zalo?to=' + encodeURIComponent(to))).headers.location as string
    return (await this.go('GET', (await fetch(go, { redirect: 'manual' })).headers.get('location')!.replace(cfg.checkOrigin, ''))).headers.location
  }
}
const form = { name: 'Nguyễn An', phone: '0901 777 888', lang: 'vi', terms: true, privacy: true, marketing: false }
const title = (r: any) => /<title>(.*?)</.exec(r.body)?.[1]

describe('CHECK 주소', () => {
  const skip = !existsSync('dist/check.html') && '빌드가 필요', CARE = { host: new URL(cfg.origin).host }
  it('주소마다 제 화면이 열리고, 부르는 파일이 모두 있다', { skip }, async () => {
    const b = new Browser()
    for (const [url, name, h] of [['/', 'MOBIRO CHECK'], ['/?utm_source=x', 'MOBIRO CHECK'], ['/bookings', 'MOBIRO CHECK'], ['/reports', 'MOBIRO CHECK'], ['/experts', 'MOBIRO CHECK'], ['/profile', 'MOBIRO CHECK'], ['/expert', 'MOBIRO CHECK Partners'], ['/expert/apply', 'MOBIRO CHECK Partners'], ['/admin/check', 'MOBIRO Admin'],
      ['/', 'MOBIRO Care', CARE], ['/bookings', 'MOBIRO Care', CARE], ['/partner/settings', 'MOBIRO Care Partner', CARE], ['/admin', 'MOBIRO Admin', CARE]] as [string, string, any?][]) {
      const r = await b.go('GET', url, undefined, h); assert.equal(title(r), name, url)
      const files = [...r.body.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!); assert.ok(files.length > 3)
      for (const f of files) assert.equal((await b.go('GET', f, undefined, h)).statusCode, 200, f)
    }
    assert.match((await b.go('GET', '/sw.js')).body, /check-v/); assert.match((await b.go('GET', '/sw.js', undefined, CARE)).body, /care-v/)
    for (const u of ['/none.js', '/partner']) assert.equal((await b.go('GET', u)).statusCode, 404)
    assert.equal((await b.go('GET', '/s/abc')).headers['referrer-policy'], 'no-referrer')
    for (const f of ['/check.webmanifest', '/pro.webmanifest', '/admin.webmanifest']) { const k = f.slice(1).split('.')[0]!; const m = (await b.go('GET', f)).json(); for (const x of [m.scope, m.start_url]) assert.match(title(await b.go('GET', x))!, k === 'admin' ? /Admin/ : /CHECK/); assert.equal(m.short_name, k === 'admin' ? 'CHECK Admin' : k === 'pro' ? 'CHECK Partners' : 'MOBIRO CHECK'); assert.ok((await b.go('GET', m.start_url)).body.includes(`apple-mobile-web-app-title" content="${m.short_name}"`)); assert.ok(m.icons.some((i: any) => i.purpose === 'maskable')); assert.match((await b.go('GET', m.start_url)).body, new RegExp(`apple-touch-icon" sizes="180x180" href="/${k}-icon-180.png`))
      for (const i of m.icons) { assert.ok(i.src.startsWith(`/${k}-icon-`), i.src); const r = await b.go('GET', i.src); assert.equal(r.statusCode, 200); assert.equal(`${r.rawPayload.readUInt32BE(16)}x${r.rawPayload.readUInt32BE(20)}`, i.sizes) } }
  })
  it('CHECK 주소로 온 요청은 CHECK으로 보고, 다른 사이트의 요청은 막는다', async () => {
    const b = new Browser(); assert.equal((await b.go('GET', '/api/bootstrap')).json().check.url, cfg.checkOrigin)
    assert.equal((await b.go('POST', '/api/auth/logout', {}, { origin: 'https://evil.test' })).statusCode, 403)
    assert.equal((await b.go('POST', '/api/auth/logout', {}, { origin: cfg.checkOrigin })).statusCode, 200)
  })
  it('/check와 /pro 아래에 있던 옛 주소는 지금 주소로 넘기고, 다른 사이트로는 보내지 않는다', { skip }, async () => {
    const b = new Browser()
    for (const [a, z] of [['/check', '/'], ['/check?a=1', '/?a=1'], ['/check/bookings/9/report', '/bookings/9/report'], ['/check/expert/apply', '/expert/apply'], ['/check/admin', '/admin'], ['/check/s/tok', '/s/tok'], ['/pro', '/expert'], ['/pro/bookings/3', '/expert/bookings/3']]) assert.equal((await b.go('GET', a!)).headers.location, z, a)
    for (const u of ['/check//evil.test', '/check/\\evil.test', '/pro//evil.test']) assert.doesNotMatch(String((await b.go('GET', u)).headers.location), /^[/\\]{2}/, u)
    assert.equal(await b.zalo('/.//evil.test'), '/evil.test?zalo=new')
  })
  it('CHECK 주소를 정하지 않으면 꺼진다', { skip }, async () => {
    const was = cfg.checkOrigin; cfg.checkOrigin = ''
    try { assert.equal(title(await new Browser().go('GET', '/')), 'MOBIRO Care'); assert.equal((await new Browser().go('GET', '/api/bootstrap')).json().check.url, '') } finally { cfg.checkOrigin = was }
  })
})
describe('고객 로그인', () => {
  const mail = { ...form, email: 'An@khach.test', password: 'mat-khau-1' }
  it('이메일로 가입하면 바로 로그인되고, 적은 연락처는 로그인용 번호가 아니다', async () => {
    const b = new Browser(), join = (x: any = {}) => b.go('POST', '/api/auth/email/signup', { ...mail, ...x })
    assert.equal((await b.go('POST', '/api/auth/email/signup', mail, { host: new URL(cfg.origin).host })).statusCode, 404, 'Care에는 없다')
    for (const x of [{ terms: false }, { password: 'ngan' }, { email: 'x' }, { name: '' }]) assert.equal((await join(x)).statusCode, 400)
    assert.equal((await join({ phone: '12345678' })).json().error, 'invalid_phone')
    assert.equal((await join()).statusCode, 200)
    const me = await b.me(); assert.equal(me.email, 'an@khach.test'); assert.equal(me.phone, null); assert.equal(me.contactPhone, '+84901777888')
    assert.equal((await q('SELECT 1 FROM consents WHERE user_id=$1', [me.id])).length, 3)
    assert.equal((await new Browser().go('POST', '/api/auth/email/signup', { ...mail, name: 'Khác' })).json().error, 'email_taken')
    const c = new Browser(); assert.equal((await c.go('POST', '/api/auth/login', { email: 'an@khach.test', password: 'mat-khau-1' })).statusCode, 200)
    assert.equal((await c.go('PATCH', '/api/me', { contact_phone: '1' })).statusCode, 400)
    assert.equal((await c.go('PATCH', '/api/me', { contact_phone: '0902 000 111' })).statusCode, 200); assert.equal((await c.me()).contactPhone, '+84902000111')
  })
  it('한곳에서 계정을 마구 만들 수 없다', async () => {
    const b = new Browser(); let n = 0
    for (; n < 40; n++) if ((await b.go('POST', '/api/auth/email/signup', { ...mail, email: `m${n}@khach.test` })).statusCode === 429) break
    assert.equal(n, 20)
  })
  it('잘로로 로그인하면 보던 화면으로 돌아온다', async () => {
    const b = new Browser()
    assert.equal(await b.zalo('/book/12?step=4'), '/book/12?step=4&zalo=new'); assert.equal(await b.me(), null)
    assert.equal((await b.go('GET', '/api/auth/zalo/link')).json().name, 'Khách Zalo')
    assert.equal((await b.go('POST', '/api/auth/zalo/signup', form)).statusCode, 200)
    const id = (await b.me()).id, c = new Browser(); assert.equal(await c.zalo('/bookings?login'), '/bookings?login'); assert.equal((await c.me()).id, id)
    await q(`UPDATE users SET status='blocked' WHERE id=$1`, [id]); assert.equal(await new Browser().zalo('/me'), '/me?zalo=blocked')
    for (const bad of ['//evil.test', 'https://evil.test', '/\\evil.test', '/a\r\nx: y', '/' + 'a'.repeat(400)]) assert.match(await new Browser().zalo(bad) as string, /^\/(me)?\?zalo=blocked$/, bad)
    const off = cfg.zalo.id; cfg.zalo.id = ''; assert.equal((await b.go('GET', '/api/auth/zalo?to=/me')).headers.location, '/me?zalo=off'); cfg.zalo.id = off
  })
  it('모비로 회원은 동의만 하면 가입되고, 다음부터 바로 들어온다', async () => {
    ids['code-aaaaaaaaaaaaaaa'] = { userId: 'm1', name: 'Mobi', phone: '0903111222', phoneVerified: true, lang: 'vi', country: 'VN' }
    const enter = (b: Browser, code = 'code-aaaaaaaaaaaaaaa', h = HOST) => b.go('POST', '/api/auth/mobiro', { code }, { host: h }), ok = { name: 'Mobi', terms: true, privacy: true, marketing: false, lang: 'vi' }
    const b = new Browser(); assert.equal((await b.go('POST', '/api/auth/mobiro/signup', ok)).json().error, 'ticket_expired')
    assert.equal((await enter(b)).json().error, 'signup_required'); assert.equal((await b.go('GET', '/api/auth/mobiro/join')).json().name, 'Mobi')
    assert.equal((await b.go('POST', '/api/auth/mobiro/signup', { ...ok, privacy: false })).statusCode, 400)
    assert.equal((await b.go('POST', '/api/auth/mobiro/signup', ok)).statusCode, 200)
    const me = await b.me(); assert.equal(me.phone, '+84903111222'); assert.equal((await b.go('GET', '/api/auth/mobiro/join')).json().name, null)
    const c = new Browser(); assert.equal((await enter(c)).statusCode, 200); assert.equal((await c.me()).id, me.id)
    // 확인되지 않은 번호로는 남의 계정에 이어지지 않고, 연락처로만 남는다
    ids['code-bbbbbbbbbbbbbbb'] = { ...ids['code-aaaaaaaaaaaaaaa'], userId: 'm2', phoneVerified: false }
    const d = new Browser(); await enter(d, 'code-bbbbbbbbbbbbbbb'); assert.equal((await d.go('POST', '/api/auth/mobiro/signup', ok)).statusCode, 200)
    const other = await d.me(); assert.notEqual(other.id, me.id); assert.equal(other.phone, null); assert.equal(other.contactPhone, '+84903111222')
    // Care는 전처럼 안내만 한다
    ids['code-ccccccccccccccc'] = { ...ids['code-aaaaaaaaaaaaaaa'], userId: 'm3', phone: '0903111999' }
    const e = new Browser(); assert.equal((await enter(e, 'code-ccccccccccccccc', new URL(cfg.origin).host)).json().error, 'signup_required'); assert.equal((await one('SELECT count(*) n FROM mobiro_joins'))!.n, 0)
  })
})
