// 푸시 알림: 켜기, 진짜 일꾼이 알림을 띄우기, 시험 알림, 끄기, 켤 수 없는 창의 안내. 데모 서버 필요
// 브라우저 회사의 푸시 서버에는 닿을 수 없어 등록 주소만 이 시험이 여는 서버로 바꾸고, 받은 내용을 풀어 일꾼에게 그대로 건넨다
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', password = process.env.DEMO_PASSWORD!
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const ua = createECDH('prime256v1'), auth = randomBytes(16); ua.generateKeys(); const got: { path: string; text: string }[] = []
const srv = createServer(async (req, res) => {
  const l: Buffer[] = []; for await (const c of req) l.push(c as Buffer)
  const b = Buffer.concat(l), salt = b.subarray(0, 16), as = b.subarray(21, 86), data = b.subarray(86), h = (i: Buffer, s: Buffer, info: any, n: number) => Buffer.from(hkdfSync('sha256', i, s, info, n))
  const ikm = h(ua.computeSecret(as), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), as]), 32), d = createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(data.subarray(-16))
  got.push({ path: req.url!, text: Buffer.concat([d.update(data.subarray(0, -16)), d.final()]).subarray(0, -1).toString() }); res.writeHead(201).end()
})
await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); const PUSH = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`
// 간이판(headless shell)은 알림을 늘 막으므로 정식판을 쓴다
const browser = await chromium.launch({ channel: 'chromium' }), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const open = async (email: string, path: string, o: { width?: number; lang?: string; ua?: string; grant?: boolean; stub?: boolean } = {}) => {
  const c = await browser.newContext({ viewport: { width: o.width ?? 390, height: 844 }, userAgent: o.ua }); if (o.grant !== false) await c.grantPermissions(['notifications'], { origin: CHECK })
  const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  await p.addInitScript(([l, push, p256dh, a, stub]: any[]) => {
    localStorage.setItem('lang', l)
    if (!stub) { delete (window as any).PushManager; return }
    const make = (reg: string, key: string) => ({ endpoint: push + btoa(reg).replace(/\W/g, ''), options: { applicationServerKey: Uint8Array.from(JSON.parse(key)).buffer }, toJSON() { return { endpoint: this.endpoint, keys: { p256dh, auth: a } } }, async unsubscribe() { localStorage.removeItem('fake' + reg); return true } })
    ;(PushManager.prototype as any).getSubscription = async function () { const r = (await navigator.serviceWorker.getRegistrations()).find((x) => x.pushManager === this)?.scope ?? 'x', k = localStorage.getItem('fake' + r); return k ? make(r, k) : null }
    ;(PushManager.prototype as any).subscribe = async function (o: any) { const r = (await navigator.serviceWorker.getRegistrations()).find((x) => x.pushManager === this)?.scope ?? 'x', k = JSON.stringify([...o.applicationServerKey]); localStorage.setItem('fake' + r, k); return make(r, k) }
  }, [o.lang ?? 'ko', PUSH, ua.getPublicKey('base64url'), auth.toString('base64url'), o.stub !== false])
  await p.goto(CHECK + '/guide'); need(await p.evaluate(async (b: string) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b })).ok, JSON.stringify({ email, password })), email + ' 로그인')
  await p.goto(CHECK + path); return p
}
const until = async (f: () => unknown, m: string) => { for (let i = 0; i < 60; i++) { if (await f()) return; await new Promise((ok) => setTimeout(ok, 100)) } problems.push(m) }
try {
  for (const [app, email, path, scope] of [['admin', 'admin@demo.care', '/admin/alerts', '/admin/push/'], ['expert', 'chuyengia1@demo.care', '/expert/notifications', '/expert/push/'], ['customer', 'khach@demo.care', '/notifications', '/push/']] as const) {
    const p = await open(email, path), card = p.locator('.pushcard'); await card.getByRole('button', { name: '알림 켜기' }).waitFor(); await p.screenshot({ path: `${OUT}/push-off-${app}.png` })
    await card.getByRole('button', { name: '알림 켜기' }).click(); await p.locator('.pushcard.on').waitFor(); await p.screenshot({ path: `${OUT}/push-on-${app}.png` })
    const regs = await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname)); need(regs.length === 1 && regs[0] === scope, `${app}: 일꾼 ${regs}`)
    await p.reload(); await p.locator('.pushcard.on').waitFor(); need(!await p.evaluate(() => !!navigator.serviceWorker.controller), app + ': 푸시 일꾼이 화면을 가로챔')
    got.length = 0; await card.getByRole('button', { name: '시험 알림 보내기' }).click(); await until(() => got.length, app + ': 시험 알림이 오지 않음')
    // 받은 내용을 진짜 일꾼에게 건네면 알림이 뜬다
    const cdp = await p.context().newCDPSession(p); let id = ''; cdp.on('ServiceWorker.workerRegistrationUpdated', (e: any) => { for (const r of e.registrations) if (r.scopeURL.endsWith(scope)) id = r.registrationId }); await cdp.send('ServiceWorker.enable'); await until(() => id, app + ': 일꾼 번호를 못 찾음')
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: CHECK, registrationId: id, data: got[0]!.text })
    const shown = () => p.evaluate(async (s: string) => (await (await navigator.serviceWorker.getRegistration(s))!.getNotifications()).map((n) => ({ title: n.title, body: n.body, icon: n.icon, url: n.data.url })), scope)
    await until(async () => (await shown()).length, app + ': 알림이 뜨지 않음'); const [n] = await shown(); need(n && n.body === '알림이 잘 도착했습니다.' && n.url === path && await p.evaluate(async (u: string) => (await fetch(u)).ok, n.icon), app + ': 알림 내용 ' + JSON.stringify(n))
    if (app === 'expert') {
      // 다른 사람이 로그인하면 이어받지 않는다
      await p.evaluate(async () => { await fetch('/api/auth/logout', { method: 'POST' }) }); await p.evaluate(async (b: string) => { await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b }) }, JSON.stringify({ email: 'chuyengia2@demo.care', password })); await p.reload(); await p.locator('.pushcard.off').waitFor()
      need(!(await db.query(`SELECT 1 FROM push_subs p JOIN users u ON u.id=p.user_id WHERE u.email='chuyengia2@demo.care'`)).rowCount, '다른 사람에게 이어짐')
    } else { await card.getByRole('button', { name: '끄기' }).click(); await p.locator('.pushcard.off').waitFor(); need(!(await db.query('SELECT 1 FROM push_subs WHERE app=$1', [app])).rowCount, app + ': 꺼도 서버에 남음') }
    await p.context().close()
  }
  const IP = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
  for (const [name, agent, want] of [['safari', IP, 'install'], ['kakao', IP.replace('Safari/604.1', 'KAKAOTALK 25.1.0'), 'browser']] as const) for (const lang of ['ko', 'vi', 'en']) {
    const p = await open('chuyengia1@demo.care', '/expert/notifications', { width: 320, lang, ua: agent, stub: false }); await p.locator('.pushcard.' + want).waitFor(); need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + lang + ': 옆으로 넘침'); need(!/\bpu\.[a-z_0-9]+/.test(await p.locator('body').innerText()), name + lang + ': 번역 누락'); need(!await p.locator('.pushcard .btn').count(), name + ': 켤 수 없는데 버튼이 보임')
    if (lang !== 'en') await p.screenshot({ path: `${OUT}/push-${name}-${lang}.png` }); await p.context().close()
  }
  const care = await open('khach@demo.care', '/guide'); await care.goto(CHECK.replace('check.', '') + '/notifications'); need(!await care.locator('.pushcard').count(), 'Care에 푸시 카드가 보임')
} catch (e) { problems.push((e as Error).message.slice(0, 500)) }
await browser.close(); await db.end(); srv.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
