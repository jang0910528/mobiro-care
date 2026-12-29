// 전문가 앱의 확정된 탭 구성(docs/SCREENS.md)과, 옛 화면이 남지 않는지 보는 시험
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', PW = process.env.DEMO_PASSWORD!
const TABS = { ko: '홈 예약 진행 정산 내 정보', vi: 'Trang chủ Lịch hẹn Tiến độ Thanh toán Hồ sơ' }, WORK = '진행 완료 취소 전체 이력', HOME = '접수 진행 완료 취소'
const browser = await chromium.launch(), problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
const words = async (l: any) => (await l.allInnerTexts()).join(' ').replace(/[\d-]+/g, '').replace(/\s+/g, ' ').trim()
const login = (p: any, email: string) => p.evaluate(async ([email, password]: string[]) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email, password }) })).ok, [email, PW])
const open = async (width: number, lang = 'ko', workers = 'block') => {
  const ctx = await browser.newContext({ viewport: { width, height: 780 }, locale: 'vi-VN', serviceWorkers: workers })
  await ctx.addInitScript((l: string) => { try { localStorage.setItem('lang', l) } catch {} }, lang)
  const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); return p
}
const run = async (n: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 300)) } console.log('✔', n, Date.now() - t + 'ms') }
/** 옛 버전을 흉내 낸다: 같은 앱이지만 파일 이름이 달라 서버의 새 버전과 구별된다 */
const old = (html: string) => html.replace(/(\/assets\/pro-)[\w-]+\.js/g, '$1old.js')
const script = async (p: any) => (await p.locator('script[src*="/assets/pro-"]').getAttribute('src')) as string

const first = await open(390); await first.goto(CHECK + '/pro')
const now = await script(first), [html, code] = await first.evaluate((x: string) => Promise.all(['/pro', x].map(async (u) => (await fetch(u)).text())), now); await first.context().close()

await Promise.all([
  ...([['chuyengia3@demo.care', 390, 'ko'], ['chuyengia3@demo.care', 320, 'vi'], ['chuyengia3@demo.care', 1280, 'ko'], ['chuyengia1@demo.care', 390, 'ko'], ['khach@demo.care', 390, 'ko']] as const).map(([mail, w, lang]) => run(`탭 구성 ${mail} ${w}`, async () => {
    const p = await open(w, lang); await p.goto(CHECK + '/pro'); need(await login(p, mail), mail + ' 로그인')
    for (const u of ['', '/bookings', '/working', '/payouts', '/profile', '/profile/schedule', '/profile/bank']) {
      await p.goto(CHECK + '/pro' + u); await p.locator('.tabs').waitFor(); const got = await words(p.locator('.tabs a'))
      need(got === TABS[lang], `${mail} ${w} ${u || '/'} 아래 탭이 다름: ${got}`)
      need(await p.locator('.tabs a').evaluateAll((l: Element[]) => l.every((a) => { const r = a.getBoundingClientRect(); return r.width > 40 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight })), `${mail} ${w} ${u || '/'} 아래 탭이 화면 밖`)
    }
    if (lang === 'ko' && mail.startsWith('chuyengia3')) {
      await p.locator('.tabs a').nth(2).click(); await p.locator('.pseg').waitFor(); let got = await words(p.locator('.pseg button')); need(got === WORK, '진행 탭 안의 구성이 다름: ' + got)
      await p.locator('.tabs a').nth(0).click(); await p.locator('.pcount').waitFor(); got = await words(p.locator('.pcount button')); need(got === HOME, '홈의 단계가 다름: ' + got)
      await p.locator('.tabs a').nth(1).click(); await p.waitForURL(/bookings/); need(!(await p.locator('.pseg').count()), '예약 탭에 접수 말고 다른 단계가 있음')
    }
    await p.context().close()
  })),
  run('단추를 누른 적이 있는 옛 창도 탭을 옮기면 새 버전이 된다', async () => {
    const p = await open(390); let stale = true
    await p.route('**/assets/pro-old.js', (r: any) => r.fulfill({ contentType: 'text/javascript', body: code }))
    await p.route(/:\/\/[^/]+\/pro(\/[\w/]*)?$/, (r: any) => (stale ? r.fulfill({ contentType: 'text/html', body: old(html) }) : r.continue()))
    await p.goto(CHECK + '/pro'); await login(p, 'chuyengia3@demo.care'); await p.reload(); await p.locator('.pcount button').nth(2).click()
    need((await script(p)).includes('old'), '옛 창을 흉내 내지 못함'); stale = false
    await p.evaluate(() => { const n = Date.now; Date.now = () => n() + 120_000 }) // 확인 간격 1분이 지난 셈
    await p.locator('.tabs a').nth(3).click(); await p.locator('script[src*="pro-old"]').waitFor({ state: 'detached' }).catch(() => problems.push('옛 창이 그대로 남음')); need(p.url().endsWith('/payouts'), '누른 탭이 아닌 곳으로 감'); await p.context().close()
  }),
  run('느린 통신에서도 저장된 옛 화면이 새 버전으로 바뀐다', async () => {
    const p = await open(390, 'ko', 'allow'); await p.goto(CHECK + '/pro'); await login(p, 'chuyengia3@demo.care'); await p.evaluate(() => localStorage.setItem('field-ready', '1')); await p.reload(); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.locator('.tabs').waitFor()
    await p.waitForTimeout(500); await p.evaluate(async ([html, now]: string[]) => { const c = await caches.open('check-v6'); await c.put('/assets/pro-old.js', (await fetch(now)).clone()); await c.put('/pro', new Response(html, { headers: { 'content-type': 'text/html' } })) }, [old(html), now])
    await p.context().route(/\/pro$/, async (r: any) => { const doc = r.request().isNavigationRequest() || !!r.request().serviceWorker(); if (doc) { await new Promise((ok) => setTimeout(ok, 12_000)); return r.abort().catch(() => {}) } return r.continue() })
    await p.reload({ timeout: 20_000 }); await p.locator('.tabs').waitFor(); await p.locator('script[src*="pro-old"]').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => problems.push('느린 통신에서 옛 화면이 남음'))
    await p.locator('.tabs').waitFor(); await p.waitForTimeout(500); need(!(await script(p)).includes('old'), '느린 통신에서 옛 화면으로 돌아감'); await p.context().close()
  }),
])
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
