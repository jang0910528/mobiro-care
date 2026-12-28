// MOBIRO CHECK 브라우저 시험. 데모 데이터가 들어간 서버가 필요: CHECK_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000'
const PW = process.env.DEMO_PASSWORD!
const OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const problems: string[] = []
const open = async (width: number, height = 844, lang = 'ko') => {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'vi-VN', serviceWorkers: 'block' })
  await ctx.addInitScript((l: string) => localStorage.getItem('lang') || localStorage.setItem('lang', l), lang)
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  page.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 300)))
  return page
}
const check = async (p: any, name: string, full = false) => {
  await p.waitForLoadState('networkidle').catch(() => {})
  const [w, max] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  if (w > max) problems.push(`${name}: 가로 스크롤 ${w} > ${max}`)
  const raw = await p.evaluate(() => document.body.innerText.match(/\b(?:st|cst|ck|cp|eq|nt|err|f|ok|note|actor|nav|es)\.[a-z_]+\b/g))
  if (raw) problems.push(`${name}: 번역 누락 ${raw}`)
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full })
}
const mailLogin = async (p: any, email: string) => {
  const byMail = p.getByRole('button', { name: /이메일로 로그인|bằng email/ })
  await p.locator('input[type=tel], input[type=email]').first().waitFor()
  if (await byMail.count()) await byMail.click()
  await p.locator('input[type=email]').fill(email)
  await p.locator('input[type=password]').fill(PW)
  await p.locator('form button[type=submit]').click()
  await p.locator('input[type=password]').waitFor({ state: 'detached' })
}
const step = async (n: string, f: () => Promise<void>) => { const t = Date.now(); await f(); console.log('✔', n, Date.now() - t + 'ms') }
let bookingPath = ''
const c = await open(390)
try {
  await step('고객: 조건을 골라 전문가를 찾는다', async () => {
    await c.goto(CHECK + '/'); await c.locator('.finder').waitFor(); await check(c, 'k1-home', true)
    await c.locator('.finder select[name=make]').selectOption('Toyota')
    await c.locator('.finder select[name=model]').selectOption({ label: 'Vios' })
    await c.locator('.finder select[name=region]').selectOption('5')
    await c.locator('.finder input[name=date]').fill(new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10))
    await c.locator('.finder button[type=submit]').click(); await c.locator('.expert').first().waitFor(); await check(c, 'k2-experts')
    await c.locator('.expert').first().click(); await c.locator('.dock').waitFor(); await check(c, 'k3-expert', true)
  })
  await step('고객: 비회원으로 4단계를 채우고 로그인해 신청한다', async () => {
    await c.locator('.dock .btn').click()
    await c.locator('input[name=year]').fill('2021'); await c.locator('input[name=mileage]').fill('46000'); await check(c, 'k4-vehicle'); await c.locator('.dock .btn').click()
    await c.locator('input[name=address]').fill('99 Nguyễn Thị Thập'); await c.locator('.map').click(); await c.locator('input[name=seller_agreed]').check(); await c.locator('input[name=contract]').check(); await check(c, 'k5-place', true); await c.locator('.dock .btn').click()
    await c.locator('.slots button:not(:disabled)').first().click(); await check(c, 'k6-time')
    await c.goBack(); if (await c.locator('input[name=address]').inputValue() !== '99 Nguyễn Thị Thập') problems.push('뒤로 가면 입력이 사라짐')
    await c.locator('.dock .btn').click(); await c.locator('.slots [aria-pressed=true]').waitFor(); await c.locator('.dock .btn').click()
    await c.locator('.breakdown').waitFor(); await check(c, 'k7-confirm', true)
    await mailLogin(c, 'khach@demo.care')
    await c.locator('.dock .btn').click(); await c.waitForURL(/bookings\/[0-9a-f-]{36}/); await c.getByText('전문가 응답 대기').first().waitFor(); await check(c, 'k8-requested', true)
    bookingPath = new URL(c.url()).pathname
  })
  await step('화면 크기와 두 언어', async () => {
    const urls = ['/', '/guide', '/experts', '/bookings', '/me', '/support', '/notifications', '/legal', bookingPath]
    const state = await c.context().storageState()
    await Promise.all(([[320, 'vi'], [390, 'vi'], [768, 'ko'], [1280, 'ko']] as const).map(async ([w, lang]) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, storageState: state, serviceWorkers: 'block' })
      await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
      const p = await ctx.newPage()
      p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
      for (const u of urls) { await p.goto(CHECK + u); await p.locator('.tabs').waitFor(); await check(p, `k-${w}-${u.replace(/\W+/g, '_').slice(0, 12)}`, u === '/') }
      await ctx.close()
    }))
  })
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 700)); await c.screenshot({ path: `${OUT}/fail-check.png` }) }
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
