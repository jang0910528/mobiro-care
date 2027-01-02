// 잘로 로그인 버튼이 여는 곳에 맞게 움직이는지(docs/SCREENS.md). 가짜 Zalo를 연결한 서버가 필요하다: CHECK_URL, SHOTS
// 실제 휴대폰과 실제 Zalo는 쓰지 않는다. 브라우저 이름만 흉내 낸다
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS
const browser = await chromium.launch(), problems: string[] = [], stamp = Date.now(), need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)', DROID = 'Mozilla/5.0 (Linux; Android 15; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
const UA = { safari: IOS + ' Version/18.5 Mobile/15E148 Safari/604.1', home: IOS + ' Mobile/15E148', kakao: IOS + ' Mobile/15E148 KAKAOTALK 25.1.0', zalo: IOS + ' Mobile/15E148 Zalo iOS/600 ZaloLanguage/vi', chrome: DROID, fb: DROID + ' [FBAN/EMA;FBAV/400.0]', desk: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15' }
const open = async (who: keyof typeof UA, lang = 'ko', width = 390, id = '') => {
  const c = await browser.newContext({ viewport: { width, height: 800 }, screen: { width, height: 800 }, hasTouch: true, isMobile: true, userAgent: UA[who], locale: 'vi-VN', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'], ...(id && { extraHTTPHeaders: { 'x-zalo-id': id } }) })
  await c.addInitScript(([l, home]: [string, boolean]) => { if (l && !localStorage.getItem('lang')) localStorage.setItem('lang', l); if (home) Object.defineProperty(navigator, 'standalone', { value: true }) }, [lang, who === 'home'])
  const p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e: Error) => problems.push(who + ' JS 오류: ' + e.message)); return p
}
const shot = async (p: any, n: string) => {
  const [w, max, raw] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.body.innerText.match(/\b(?:zb|ck|cp|err)\.[a-z_]+\b/g)])
  need(w <= max, `${n}: 가로 스크롤 ${w} > ${max}`); need(!raw, `${n}: 번역 누락 ${raw}`); if (OUT) await p.screenshot({ path: `${OUT}/zb-${n}.png`, fullPage: true })
}
const run = async (n: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 400)) } console.log('✔', n, Date.now() - t + 'ms') }
const href = (p: any) => p.locator('.wbtn.zalo').getAttribute('href')
await Promise.all([
  run('Safari와 Chrome은 안내 없이 바로 간다', async () => {
    for (const [who, lang, w] of [['safari', 'ko', 390], ['chrome', 'vi', 320]] as const) { const p = await open(who, lang, w); await p.goto(CHECK + '/me'); need(await href(p) === '/api/auth/zalo?to=%2Fme', '주소가 다름: ' + await href(p)); need(!await p.locator('.zhint, .zbox').count(), '잘로 버튼 아래에 안내가 있음'); await shot(p, who); await p.context().close() }
    const d = await open('desk'); await d.goto(CHECK + '/me'); await d.locator('.zhint', { hasText: '데스크탑' }).waitFor(); await shot(d, 'desk'); await d.context().close()
  }),
  run('카카오톡, 잘로, 페이스북 안에서는 밖의 브라우저로 연다', async () => {
    const want = { kakao: /^kakaotalk:\/\/web\/openExternal\?url=http%3A%2F%2Fcheck\./, zalo: /^x-safari-http:\/\/check\.[^?]*\/api\/auth\/zalo\?to=%2Fme$/, fb: /^intent:\/\/check\.[^?]*\/api\/auth\/zalo\?to=%2Fme#Intent;scheme=http;package=com\.android\.chrome;end$/ }
    for (const [who, lang, w] of [['kakao', 'ko', 390], ['zalo', 'vi', 320], ['fb', 'en', 390]] as const) {
      const p = await open(who, lang, w); await p.goto(CHECK + '/me'); await p.locator('.wbtn.zalo').waitFor(); need(want[who].test(await href(p)), who + ' 주소가 다름: ' + await href(p))
      await p.locator('.wbtn.zalo').evaluate((a: HTMLAnchorElement) => a.addEventListener('click', (e) => e.preventDefault())); await p.locator('.wbtn.zalo').click(); await p.locator('.zstuck').waitFor(); await shot(p, who)
      await p.locator('.zstuck .btn').click(); need((await p.evaluate(() => navigator.clipboard.readText())).endsWith('/api/auth/zalo?to=%2Fme'), '복사한 링크가 다름'); need(await p.locator('.zstuck .link').getAttribute('href') === '/api/auth/zalo?to=%2Fme', '이 화면에서 계속할 길이 없음'); await p.context().close()
    }
  }),
  ...([['고객', '/me', 'ko', 390, '.mecard'], ['전문가', '/expert/apply', 'vi', 320, '.wform > .note']] as const).map(([side, path, lang, w, end], i) => run(`iPhone 홈 화면 앱: Safari의 번호로 가입하고 다음에는 바로 로그인한다 (${side})`, async () => {
    const id = String(stamp + 100 + i), go = async () => {
      const p = await open('home', lang, w); await p.goto(CHECK + path); const b = p.locator('.wbtn.zalo[href^="x-safari-"]'); await b.waitFor(); const url = (await href(p)).replace('x-safari-', ''); await shot(p, 'home-' + i)
      await b.evaluate((a: HTMLAnchorElement) => a.addEventListener('click', (e) => e.preventDefault())); await b.click(); await p.locator('.zcode input').waitFor(); await shot(p, 'code-' + i)
      const s = await open('safari', '', w, id); await s.goto(url); await s.locator('.zdone2 output').waitFor(); const code = (await s.locator('.zdone2 output').innerText()).replace(/\s/g, ''); need(/^\d{6}$/.test(code), '번호가 이상함: ' + code); need(await s.evaluate(() => document.documentElement.lang) === lang, '앱의 언어로 나오지 않음'); need(!await s.evaluate(async () => (await (await fetch('/api/me')).json()).user), 'Safari도 로그인됨'); await shot(s, 'done-' + i); await s.context().close()
      await p.reload(); await p.locator('.zcode input').waitFor() // 앱이 꺼졌다 켜져도 번호 칸이 남는다
      await p.locator('.zcode input').fill(code === '000000' ? '111111' : '000000'); await p.locator('.zcode button[type=submit]').click(); await p.locator('.zcode .error').waitFor(); await shot(p, 'wrong-' + i)
      await p.locator('.zcode input').fill(code.slice(0, 3) + ' ' + code.slice(3)); await p.locator('.zcode button[type=submit]').click(); return p
    }
    const p = await go(); await p.locator('.zdone').waitFor(); await p.locator('input[type=tel]').fill('0905 222 333'); const all = p.locator('.agree .all input'); await all.check(); for (const x of await p.locator('.pledge input').all()) await x.check(); await p.locator('form button[type=submit]').click()
    await p.waitForFunction(async () => (await (await fetch('/api/me')).json()).user); await p.context().close()
    const n = await go(); await n.locator(end).first().waitFor(); need(await n.evaluate(async () => (await (await fetch('/api/me')).json()).user?.name) === 'Thợ Zalo', '다시 로그인되지 않음'); await n.context().close()
  })),
  run('앱 안에서 그대로 돌아오면 번호 없이 들어오고, 실패하면 알린다', async () => {
    const p = await open('home', 'ko', 390, String(stamp + 200)); await p.goto(CHECK + '/me'); const b = p.locator('.wbtn.zalo[href^="x-safari-"]'); await b.waitFor(); const url = (await href(p)).replace('x-safari-', '')
    await b.evaluate((a: HTMLAnchorElement) => a.addEventListener('click', (e) => e.preventDefault())); await b.click(); await p.goto(url); await p.locator('.zdone').waitFor(); need(new URL(p.url()).pathname === '/me', '하던 곳으로 돌아오지 않음: ' + p.url()); await p.context().close()
    const s = await open('safari', ''); await s.goto(CHECK + '/app-login?lang=ko&zalo=failed'); await s.locator('.note.warn').waitFor(); await shot(s, 'failed'); await s.context().close()
  }),
])
await browser.close()
if (problems.length) { console.log('문제:\n' + problems.join('\n')); process.exit(1) }
console.log('모두 통과')
