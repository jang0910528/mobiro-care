// 관리자 첫 가입 화면. 서버에 ADMIN_SETUP_KEY를 넣어야 한다: CHECK_URL, ADMIN_SETUP_KEY
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', KEY = process.env.ADMIN_SETUP_KEY!, OUT = process.env.SHOTS || 'test/ui/shots', problems: string[] = []
const browser = await chromium.launch()
try {
  for (const [w, lang] of [[320, 'vi'], [390, 'ko'], [1280, 'ko']] as const) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, serviceWorkers: 'block' }); await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
    const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
    await p.goto(`${CHECK}/admin?setup=${KEY}`); const pw = p.locator('input[type=password]'); await pw.nth(1).waitFor()
    if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(w + ': 가로 스크롤')
    await p.screenshot({ path: `${OUT}/setup-${w}.png`, fullPage: true })
    if (w === 390) {
      await p.locator('input[autocomplete=name]').fill('대표'); await p.locator('input[type=email]').fill('sep@that.vn'); await pw.nth(0).fill('ngan'); await pw.nth(1).fill('ngan'); await p.locator('button[type=submit]').click(); await p.getByText('12자 이상이어야').waitFor()
      await pw.nth(0).fill('mat-khau-dai-12'); await pw.nth(1).fill('mat-khau-dai-13'); await p.locator('button[type=submit]').click(); await p.getByText('서로 다릅니다').waitFor()
    }
    if (w === 1280) {
      await p.locator('input[autocomplete=name]').fill('대표'); await p.locator('input[type=email]').fill('sep@that.vn'); for (const n of [0, 1]) await pw.nth(n).fill('mat-khau-dai-12'); await p.locator('button[type=submit]').click(); await p.locator('.desk.adm').waitFor()
      if (p.url().includes('setup')) problems.push('주소에 열쇠가 남음')
      const q = await (await browser.newContext()).newPage(); await q.addInitScript(() => localStorage.setItem('lang', 'ko')); await q.goto(`${CHECK}/admin?setup=${KEY}`); await q.getByText('더 이상 쓸 수 없습니다').waitFor(); await q.locator('input[type=password]').waitFor()
      await q.locator('input[type=email]').fill('sep@that.vn'); await q.locator('input[type=password]').fill('mat-khau-dai-12'); await q.locator('button[type=submit]').click(); await q.locator('.desk.adm').waitFor()
    }
    await ctx.close()
  }
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 400)) }
await browser.close(); console.log(problems.length ? '문제:\n' + problems.join('\n') : '문제 없음'); process.exit(problems.length ? 1 : 0)
