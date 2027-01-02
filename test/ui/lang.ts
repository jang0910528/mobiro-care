// 언어: 처음에는 베트남어, 마이(내 정보)에서만 바꾸고, 영어 화면에 다른 언어의 화면 문구가 섞이지 않는다
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', LOGIN = !!process.env.DEMO_PASSWORD
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const read = (l: string) => JSON.parse(readFileSync(`shared/i18n/${l}.json`, 'utf8')) as Record<string, string>, vi = read('vi'), en = read('en'), names = read('names.en')
// 화면에 그대로 나오면 안 되는 베트남어: 영어와 다른 문구와 항목 이름
const bad = new Set([...Object.keys(en).filter((k) => vi[k] !== en[k] && /[^\x00-\x7f]/.test(vi[k]!)).map((k) => vi[k]!), ...Object.keys(names).filter((k) => names[k] !== k)])
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const open = async (width: number, height = 844) => { const c = await b.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' }), p = await c.newPage(); p.setDefaultTimeout(20_000); await c.route('**/showroom-events', (r: any) => r.abort()); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); return p }
const run = async (n: string, f: () => Promise<void>) => { try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 300)) } console.log('✔', n) }
const english = async (p: any, name: string) => {
  await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(250)
  const got = await p.evaluate(() => { const out: string[] = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const e = w.currentNode.parentElement!; if (!e.closest('script,style,.lang,.orig,option[value=ko]')) out.push(w.currentNode.textContent!.trim()) } return { text: out.filter(Boolean), over: document.documentElement.scrollWidth - innerWidth } })
  need(got.over <= 0, `${name}: 가로 스크롤 ${got.over}`); const mixed = got.text.filter((x: string) => bad.has(x)); need(!mixed.length, `${name}: 베트남어가 남음 ${mixed.slice(0, 5).join(' / ')}`)
  const ko = got.text.filter((x: string) => /[가-힣]/.test(x) && !/데모/.test(x)); need(!ko.length, `${name}: 한국어가 남음 ${ko.slice(0, 5).join(' / ')}`); need(!got.text.some((x: string) => /^(ck|cp|ci|cr|sr|f|err|cpo|sh)\.[a-z_0-9]+$/.test(x)), name + ': 번역 누락')
  await p.screenshot({ path: `${OUT}/lang-${name}.png`, fullPage: true })
}
await run('처음에는 베트남어이고 홈에는 언어 대신 로그인이 있다', async () => {
  for (const w of [390, 320, 1360]) { const p = await open(w); await p.goto(CHECK + '/'); await p.locator('.finder').waitFor(); need(await p.evaluate(() => document.documentElement.lang) === 'vi', w + ': 기본 언어가 베트남어가 아님'); need(!await p.locator('.lang').count(), w + ': 홈에 언어 버튼이 있음'); need(await p.locator(w > 1000 ? '.pctop .pcacct' : '.top .topacct').innerText() === vi.login, w + ': 로그인 버튼이 없음'); await p.screenshot({ path: `${OUT}/lang-home-${w}.png` })
    await p.goto(CHECK + '/bookings'); await p.waitForTimeout(400); need(!await p.locator('.lang').count(), w + ': 내 예약에 언어 버튼이 있음'); await p.goto(CHECK + '/expert'); await p.locator('.welcome').waitFor(); need(!await p.locator('.lang').count(), w + ': 전문가 첫 화면에 언어 버튼이 있음'); await p.context().close() }
})
const pick = async (p: any) => { await p.goto(CHECK + '/me'); await p.locator('.langrow').waitFor(); need((await p.locator('.langrow .lang button').allInnerTexts()).join() === 'Tiếng Việt,English,한국어', '마이의 언어가 셋이 아님'); await p.locator('.lang button', { hasText: 'English' }).click(); await p.locator('h1', { hasText: LOGIN ? /Account|Log in/ : 'Log in' }).waitFor() }
await run('로그인 전 영어 화면', async () => {
  const p = await open(390); await pick(p); await english(p, 'me-out'); for (const u of ['/', '/price', '/guide', '/experts', '/example', '/showroom', '/legal', '/bookings', '/reports', '/support', '/expert', '/expert/apply']) { await p.goto(CHECK + u); await p.locator('main, .page, .welcome').first().waitFor(); await english(p, 'out' + u.replaceAll('/', '-')) }
  await p.setViewportSize({ width: 1360, height: 900 }); for (const u of ['/', '/example', '/showroom', '/expert']) { await p.goto(CHECK + u); await p.locator('main, .page, .welcome').first().waitFor(); await english(p, 'pc' + u.replaceAll('/', '-')) }
})
if (LOGIN) {
  const enter = async (mail: string) => { const p = await open(390); await p.goto(CHECK + '/'); await p.evaluate(async ([email, password]: string[]) => { const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }); if (!r.ok) throw new Error('login ' + r.status) }, [mail, process.env.DEMO_PASSWORD!]); return p }
  const links = async (p: any, sel: string) => [...new Set(await p.locator(sel).evaluateAll((l: HTMLAnchorElement[]) => l.map((a) => a.getAttribute('href')!)))] as string[]
  await run('고객 영어 화면과 저장', async () => {
    const p = await enter('khach2@demo.care'), was = await p.evaluate(async () => (await (await fetch('/api/me')).json()).user.lang); await pick(p); await p.locator('h1', { hasText: 'Account' }).waitFor(); await p.waitForTimeout(300)
    need(await p.evaluate(async () => (await (await fetch('/api/me')).json()).user.lang) === 'en', '계정에 언어가 저장되지 않음'); await english(p, 'me'); await p.goto(CHECK + '/'); await p.locator('.top .topacct', { hasText: 'Logged in' }).waitFor(); await english(p, 'home-in'); await p.goto(CHECK + '/bookings'); await p.locator('.mcard').first().waitFor(); await english(p, 'bookings')
    const list = await p.evaluate(async () => (await (await fetch('/api/check/bookings')).json()).map((x: any) => [x.id, x.status])) as string[][], seen = new Set<string>()
    for (const [id, st] of list) { if (seen.has(st!)) continue; seen.add(st!); await p.goto(CHECK + '/bookings/' + id); await english(p, 'b-' + st); if (st === 'completed') for (const u of ['report', 'showroom']) { await p.goto(`${CHECK}/bookings/${id}/${u}`); await p.locator('.report, .showroom').first().waitFor(); await english(p, u) } }
    await p.goto(CHECK + '/notifications'); await english(p, 'alerts'); await p.goto(CHECK + '/me'); await p.locator('.lang button', { hasText: was === 'ko' ? '한국어' : 'Tiếng Việt' }).click(); await p.waitForTimeout(400)
  })
  await run('전문가 영어 화면', async () => {
    const p = await enter('chuyengia3@demo.care'); await p.goto(CHECK + '/expert/profile'); await p.locator('.pset .lang button', { hasText: 'English' }).click(); await p.locator('h1', { hasText: 'Account' }).waitFor(); await p.waitForTimeout(300); await english(p, 'pro-me')
    for (const u of ['', '/jobs', '/work', '/payouts', '/profile/edit', '/profile/schedule', '/profile/bank']) { await p.goto(CHECK + '/expert' + u); await p.locator('main').waitFor(); await english(p, 'pro' + u.replaceAll('/', '-')) }
    await p.goto(CHECK + '/expert/work'); await p.waitForTimeout(500); for (const h of (await links(p, 'main a[href*="/expert/"]')).slice(0, 3)) { await p.goto(CHECK + h); await english(p, 'pro-job-' + h.slice(-4)) }
    await p.goto(CHECK + '/expert/profile'); await p.locator('.pset .lang button', { hasText: 'Tiếng Việt' }).click(); await p.waitForTimeout(400)
  })
}
console.log(problems.length ? '문제:\n' + problems.join('\n') : '문제 없음'); await b.close(); process.exit(problems.length ? 1 : 0)
