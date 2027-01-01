// 목록의 필터: 고객(전문가 찾기, 내 예약, 후기), 전문가(정산), 관리자(예약, 전문가, 회원, 후기, 지급 내역). 데모 서버 필요: DATABASE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', PW = process.env.DEMO_PASSWORD || 'demo-pass-1'
mkdirSync(OUT, { recursive: true })
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }, browser = await chromium.launch()
const stateOf = async (email: string) => { const x = await browser.newContext({ serviceWorkers: 'block' }), p = await x.newPage(); await p.goto(CHECK + '/guide'); need(await p.evaluate(([email, password]: string[]) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email, password }) }).then((r) => r.ok), [email, PW]), email + ' 로그인'); const s = await x.storageState(); await x.close(); return s }
const [guest, pro, adm] = [await stateOf('khach2@demo.care'), await stateOf('chuyengia3@demo.care'), await stateOf('admin@demo.care')]
const run = async (w: number, lang: string, state: unknown, who: string, f: (p: any, shot: (k: string) => Promise<void>, ko: boolean) => Promise<void>) => {
  const c = await browser.newContext({ viewport: { width: w, height: 844 }, serviceWorkers: 'block', storageState: state }), p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const shot = async (k: string) => { await p.waitForLoadState('networkidle').catch(() => {}); const bad = await p.evaluate(() => { const out: string[] = []; if (document.documentElement.scrollWidth > innerWidth) out.push('가로 넘침'); for (const e of document.querySelectorAll<HTMLElement>('.picks > *, .afbox > *, .rfilter > *, .pspan, .pdays, .pseg button')) { const r = e.getBoundingClientRect(); if (r.width && (r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2)) out.push(`${e.className || e.tagName} 넘침 ${e.innerText.slice(0, 20)}`) } if (/\b(af|per|ck|cv|cpo)\.[a-z]\w+/.test(document.body.innerText)) out.push('번역 없음'); return out }); for (const b of bad) problems.push(`${who} ${w} ${k}: ${b}`); await p.screenshot({ path: `${OUT}/flt-${who}-${w}-${k}.png`, fullPage: true }) }
  try { await f(p, shot, lang === 'ko') } catch (e) { problems.push(`${who} ${w}: ${(e as Error).message.slice(0, 400)}`) } await c.close()
}
const SIZES = [[390, 'ko'], [320, 'vi'], [1280, 'ko']] as const, soon = new Date(Date.now() + 5 * 864e5 + 7 * 3600e3).toISOString().slice(0, 10)
const review = (rating: number, make: string) => ({ id: crypto.randomUUID(), rating, keywords: [], body: 'Tốt ' + make, reply: null, created_at: new Date().toISOString(), author: 'A**', make, model: make + ' X', year: 2020, grade: null, defects: null })
await Promise.all(SIZES.flatMap(([w, lang]) => [
  run(w, lang, guest, 'user', async (p, shot, ko) => {
    await p.goto(CHECK + '/experts?all=1'); await p.locator('.expert').first().waitFor(); await shot('experts')
    await p.locator('.picks input[type=date]').fill(soon); await p.waitForURL(/date=/); await p.locator('.chosen button').waitFor(); await p.locator('.freebtn').click(); await p.waitForURL(/free=1/); await p.locator('.sorts select').selectOption('rating'); await p.waitForURL(/sort=rating/); await p.locator('.expert, .state').first().waitFor(); await shot('experts-on'); need(await p.locator('.freebtn').getAttribute('aria-pressed') === 'true', `${w} 무료 단추`)
    await p.goto(CHECK + '/bookings'); await p.locator('.mcard').first().waitFor(); const all = await p.locator('.mcard').count(), tabs = p.locator('.pseg button'); need(await tabs.count() === 4, `${w} 내 예약 탭`); let sum = 0
    for (const i of [1, 2, 3]) { const n = Number(await tabs.nth(i).locator('small').innerText()); await tabs.nth(i).click(); await p.waitForURL(/show=/); await p.waitForFunction((n: number) => document.querySelectorAll('.mcard').length === n, n); sum += n } need(sum === all, `${w} 나눈 예약 ${sum}/${all}`); await shot('mine')
    await p.route('**/api/check/reviews**', (r: any) => { const u = new URL(r.request().url()), list = [review(5, 'Toyota'), review(2, 'Kia')].filter((x) => (u.searchParams.get('stars') ?? '5') === (x.rating === 5 ? '5' : 'low') || !u.searchParams.get('stars')).filter((x) => !u.searchParams.get('make') || x.make === u.searchParams.get('make')); return r.fulfill({ json: { reviews: list, makes: ['Kia', 'Toyota'] } }) })
    await p.goto(CHECK + '/reviews'); await p.locator('.rfilter select').first().waitFor(); await shot('reviews'); await p.locator('.rfilter select').first().selectOption('5'); await p.waitForURL(/stars=5/); await p.waitForFunction(() => !document.body.innerText.includes('Tốt Kia')); await p.locator('.rfilter select').nth(1).selectOption('Kia'); await p.locator('.state .btn').click(); await p.getByText('Tốt Kia').waitFor(); void ko
  }),
  run(w, lang, pro, 'pro', async (p, shot) => {
    await p.goto(CHECK + '/expert/payouts'); const pick = p.locator('.pspan select'); await pick.waitFor(); const before = await p.locator('.pjob').count(); await shot('pay')
    await pick.selectOption('own'); await p.locator('.pdays input').first().waitFor(); await p.locator('.pdays input').nth(1).fill('2030-01-31'); await p.locator('.pdays input').first().fill('2030-01-01'); await p.locator('.pnone').waitFor(); need(await p.locator('.pjob').count() === 0, `${w} 없는 기간에 정산이 나옴`); await shot('pay-own')
    await p.locator('.pseg button').nth(1).click(); await p.waitForURL((u: URL) => u.searchParams.get('tab') === 'before' && u.searchParams.get('from') === '2030-01-01'); await p.locator('.pseg button').first().click(); await pick.selectOption(''); await p.waitForFunction((n: number) => document.querySelectorAll('.pjob').length === n, before)
  }),
  run(w, lang, adm, 'admin', async (p, shot, ko) => {
    const open = async (u: string) => { await p.goto(CHECK + '/admin/check/' + u); await p.locator('.afmore').waitFor(); const on = await p.locator('.afmore').evaluate((e: HTMLDetailsElement) => e.open); need(on === (w > 860), `${u} ${w} 펼침 ${on}`); if (!on) await p.locator('.afmore summary').click() }
    const pick = async (k: string, v: string) => { await p.locator(`.afbox select[name=${k}]`).selectOption(v); await p.waitForURL((x: URL) => x.searchParams.get(k) === v) }
    await open('bookings'); await p.locator('.grid tbody tr').first().waitFor(); const all = await p.locator('.grid tbody tr').count(); await shot('bookings')
    await p.locator('.afbox select[name=region] option').nth(1).waitFor({ state: 'attached' }); await p.locator('.afbox select[name=expert] option').nth(1).waitFor({ state: 'attached' })
    await pick('pay', 'refund_due'); await p.waitForFunction((n: number) => { const c = document.querySelectorAll('.grid tbody tr').length; return c > 0 && c < n }, all); if (ko) need((await p.locator('.grid tbody').innerText()).includes('환불 예정'), `${w} 입금 상태가 표에 없음`); need(await p.locator('.afmore summary b').innerText() === '1', `${w} 고른 수`)
    await p.locator('.afdays .ppick select').selectOption('own'); await p.locator('.pdays input').first().waitFor(); await shot('bookings-on'); await p.locator('.afbox > .link').click(); await p.waitForFunction((n: number) => document.querySelectorAll('.grid tbody tr').length === n, all); await pick('real', '1'); await p.waitForFunction((n: number) => document.querySelectorAll('.grid tbody tr').length < n, all)
    await open('experts'); await pick('ev', '0'); await shot('experts'); await open('members'); await pick('seen', 'd7'); await pick('booked', 'yes'); await p.locator('.mblist tbody tr').first().waitFor(); await shot('members'); await open('reviews'); await pick('rating', '5'); await shot('reviews')
    await p.goto(CHECK + '/admin/check/payouts'); await p.locator('.asubs button').nth(1).click(); await p.locator('.afmore').waitFor(); if (w <= 860) await p.locator('.afmore summary').click(); await p.locator('.ppick select').selectOption('last'); await p.waitForURL(/from=/); await shot('history')
  }),
]))
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
