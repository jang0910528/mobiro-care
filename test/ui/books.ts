// 관리자 예약: 상태별 건수, 카드, 필터와 찾기, 화면으로 열리는 상세와 돌아오기. 바꾸는 것이 없다. 데모 서버 필요: DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', PW = process.env.DEMO_PASSWORD || 'demo-pass-1', URL_ = CHECK + '/admin/check/bookings'
mkdirSync(OUT, { recursive: true })
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }, b = await chromium.launch()
try {
  const first = await b.newContext({ serviceWorkers: 'block' }), l = await first.newPage(); await l.goto(CHECK + '/admin'); need(await l.evaluate((password: string) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email: 'admin@demo.care', password }) }).then((r) => r.ok), PW), '로그인 실패'); const state = await first.storageState()
  for (const [w, lang] of [[390, 'ko'], [1440, 'ko'], [320, 'vi'], [768, 'vi'], [900, 'vi']] as const) {
    const c = await b.newContext({ viewport: { width: w, height: w > 860 ? 900 : 844 }, serviceWorkers: 'block', storageState: state, reducedMotion: 'reduce' }), p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((x: string) => localStorage.setItem('lang', x), lang)
    const look = async (k: string) => { await p.waitForLoadState('networkidle'); const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); need(over <= 0, `${w} ${k} 넘침 ${over}`); const miss = (await p.locator('body').innerText()).match(/\b(bk|cx|ck|cka|cst|cpo|af)\.[a-z_]+\b/); need(!miss, `${w} ${k} 번역 없음 ${miss?.[0]}`); await p.screenshot({ path: `${OUT}/bk-${w}-${k}.png`, fullPage: k !== 'list' }) }
    const cards = p.locator('.xbcard'), box = async (k: string) => Number(await p.locator(`.xcount .${k} b`).innerText()), until = (n: number) => p.waitForFunction((n: number) => document.querySelectorAll('.xbcard').length === n, n)
    await p.goto(URL_); await cards.first().waitFor(); await p.waitForFunction(() => /\d/.test(document.querySelector('.xcount b')!.textContent!)); await look('list')
    const all = await box('all'); await until(all); let sum = 0
    for (const k of ['new', 'work', 'done', 'off']) { await p.locator(`.xcount .${k}`).click(); await p.waitForURL(/status=/); const n = await box(k); sum += n; await until(n); need(await p.locator('.xcount [aria-pressed=true]').count() === 1, `${w} 고른 칸이 하나가 아님`) }
    need(sum === all, `${w} 건수의 합 ${sum} 전체 ${all}`)
    await p.locator('.xcount .all').click(); await until(all); await p.locator('.xfind .btn').click(); await p.locator('select[name=status]').selectOption('completed'); await until(await box('done')); await look('filter'); await p.locator('.xfilter > .link').click(); await until(all)
    await p.locator('.xfind input').fill('K-DEMO7'); await until(1); await cards.first().click({ position: { x: 8, y: 8 } }); await p.locator('.xbhero').waitFor(); need(await p.locator('dialog').count() === 0, `${w} 상세가 창으로 열림`); await look('done'); await p.locator('.xback').click(); await until(1); need(/q=K-DEMO7/.test(p.url()) && !/id=/.test(p.url()), `${w} 돌아오면 찾은 말이 풀림`)
    for (const s of ['accepted', 'confirmed', 'disputed', 'cancelled']) { await p.goto(`${URL_}?status=${s}`); await cards.first().click(); await p.locator('.xbhero').waitFor(); need(await p.evaluate(() => scrollY) === 0, `${w} 상세가 맨 위가 아님`); await look(s) }
    // 할 일에서 온 조건은 칩으로 보이고, 위의 칸을 누르면 풀린다
    await p.goto(URL_ + '?todo=refunds'); await p.locator('.xtodo').waitFor(); need(!await p.locator('.xcount [aria-pressed=true]').count(), `${w} 할 일 조건인데 칸이 골라져 있음`); await p.locator('.xcount .all').click(); await p.locator('.xtodo').waitFor({ state: 'detached' }); await until(all)
    // 목록 아래쪽을 보다가 상세에 다녀오면 보던 자리다
    await cards.last().scrollIntoViewIfNeeded(); const y = await p.evaluate(() => scrollY); await cards.last().click(); await p.locator('.xbhero').waitFor(); await p.locator('.xback').click(); await cards.last().waitFor(); need(Math.abs(await p.evaluate(() => scrollY) - y) < 5, `${w} 보던 자리로 돌아오지 않음`)
    await c.close(); console.log('✔', w, lang)
  }
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 600)) }
await b.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
