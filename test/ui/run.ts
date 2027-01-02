// 실제 브라우저 종단 테스트. 데모 데이터가 들어간 서버가 필요: BASE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const BASE = process.env.BASE_URL || 'http://localhost:4000'
const PW = process.env.DEMO_PASSWORD!
const OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const problems: string[] = []
const open = async (width: number, height: number, lang: string, scale = 2) => {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, locale: 'vi-VN', serviceWorkers: 'block' })
  await ctx.addInitScript((l: string) => localStorage.getItem('lang') || localStorage.setItem('lang', l), lang)
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  page.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 300)))
  page.on('dialog', (d: any) => d.accept())
  return page
}
const login = async (p: any, path: string, email: string) => {
  await p.goto(BASE + path)
  const byMail = p.getByRole('button', { name: /이메일로 로그인|bằng email/ })
  await p.locator('input[type=tel], input[type=email], .wbtn').first().waitFor()
  if (await byMail.count()) await byMail.click()
  await p.locator('input[type=email]').fill(email)
  await p.locator('input[type=password]').fill(PW)
  await p.locator('form button[type=submit]').click()
  await p.locator('input[type=password]').waitFor({ state: 'detached' })
}
const check = async (p: any, name: string, shot = true) => {
  await p.waitForLoadState('networkidle').catch(() => {})
  const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  if (w[0] > w[1]) problems.push(`${name}: 가로 스크롤 ${w[0]} > ${w[1]}`)
  const raw = await p.evaluate(() => document.body.innerText.match(/\b(?:st|qs|nt|err|f|c|pa|pd|kpi|ss|shop|quote|bid|rt|rd|cm|ok)\.[a-z_]+\b/g))
  if (raw) problems.push(`${name}: 번역 누락 ${raw}`)
  if (shot) await p.screenshot({ path: `${OUT}/${name}.png` })
}
const step = async (n: string, f: () => Promise<void>) => { const t = Date.now(); await f(); console.log('✔', n, Date.now() - t + 'ms') }

try {
  const c = await open(390, 844, 'vi'), g = await open(1280, 860, 'ko', 1), a = await open(1360, 900, 'ko', 1)
  let code = ''
  await step('고객: 로그인, 홈(베트남어)', async () => { await login(c, '/me', 'khach@demo.care'); await c.goto(BASE + '/'); await c.locator('.quotecta').waitFor(); await check(c, 'c1-home-vi') })
  await step('고객: 검색·지도', async () => { await c.goto(BASE + '/gara?category=1'); await c.locator('.region select').selectOption('5'); await c.locator('.shoprow', { hasText: 'Phú Mỹ Hưng' }).first().waitFor(); await check(c, 'c2-shops'); await c.locator('.bar .icon').click(); await c.locator('.pin').first().waitFor(); await check(c, 'c3-map') })
  await step('고객: 업체 상세 → 예약', async () => {
    await c.locator('.shoprow', { hasText: 'Phú Mỹ Hưng' }).click(); await c.locator('.product').first().waitFor(); await check(c, 'c4-shop')
    await c.locator('.product .btn').first().click(); await c.locator('.slots').waitFor()
    await c.locator('.days button').nth(1).click(); await c.locator('.slots button:not(:disabled)').nth(3).click()
    await c.locator('.check.row input').first().check(); await check(c, 'c5-book')
    const cars = await c.locator('.carpick input').count(); await c.locator('.carpick + .btn').click(); await c.locator('dialog form').waitFor(); await check(c, 'c5b-car')
    for (const [i, x] of ['51K-777.77', 'Honda', 'City', '2022', '12000'].entries()) await c.locator('dialog form input:not([type=checkbox])').nth(i).fill(x)
    await c.locator('dialog form button[type=submit]').click(); await c.locator('dialog').waitFor({ state: 'detached' }); await c.locator('.carpick input').nth(cars).waitFor()
    if (!(await c.locator('.carpick label', { hasText: '777.77' }).locator('input').isChecked())) problems.push('새 차량이 선택되지 않음')
    if (!(await c.locator('.slots [aria-pressed=true]').count())) problems.push('차량 입력 후 예약 시간이 사라짐')
    await c.locator('.carpick button').nth(cars).click(); await c.locator('dialog .btn.line').last().click(); await c.locator('dialog').waitFor({ state: 'detached' }); await c.locator('.carpick input').nth(cars).waitFor({ state: 'detached' })
    await c.locator('.dock button').dblclick(); await c.waitForURL(/bookings\/[0-9a-f-]{36}/); await c.locator('.jobhead').waitFor(); await check(c, 'c6-requested')
  })
  const bookingUrl = c.url()
  await step('업체: 예약 확정', async () => {
    await login(g, '/partner', 'gara1@demo.care'); await g.locator('.todo').waitFor(); await check(g, 'p1-home')
    await g.goto(BASE + '/partner/bookings/' + bookingUrl.split('/').pop()); await g.getByRole('button', { name: '예약 확정' }).click(); await g.getByRole('button', { name: '차량 입고' }).waitFor()
    await c.reload(); await c.locator('.pass strong').waitFor(); code = (await c.locator('.pass strong').innerText()).replace(/\s/g, ''); await check(c, 'c7-confirmed')
  })
  await step('업체: 입고 → 점검 → 추가 견적', async () => {
    await g.getByRole('button', { name: '차량 입고' }).click(); await g.locator('dialog input').fill(code); await g.locator('dialog button[type=submit]').click()
    await g.getByRole('button', { name: '점검 시작' }).click(); await g.getByRole('button', { name: '추가 정비 요청' }).click()
    await g.locator('dialog textarea').fill('Má phanh trước mòn, cần thay'); await g.locator('dialog input[inputmode=numeric]').nth(0).fill('450000'); await g.locator('dialog input[inputmode=numeric]').nth(1).fill('100000'); await g.locator('dialog button[type=submit]').click()
    await g.locator('dialog').waitFor({ state: 'detached' }); await check(g, 'p2-booking')
  })
  await step('고객: 추가 견적 승인', async () => { await c.reload(); await c.locator('.approve').waitFor(); await check(c, 'c8-extra'); await c.getByRole('button', { name: 'Duyệt', exact: true }).click(); await c.locator('.approve').waitFor({ state: 'detached' }) })
  await step('업체: 완료·결제 등록', async () => {
    await g.reload(); await g.getByRole('button', { name: '정비 완료' }).click(); await g.getByRole('button', { name: '결제 등록' }).click(); await g.locator('dialog button[type=submit]').click(); await g.locator('dialog').waitFor({ state: 'detached' })
  })
  await step('고객: 결제 확인·후기', async () => {
    await c.reload(); await c.getByRole('button', { name: 'Đúng rồi' }).click(); await c.getByRole('button', { name: 'Viết đánh giá' }).click()
    for (const f of await c.locator('.rate fieldset').all()) await f.locator('label').nth(4).click()
    await c.locator('dialog textarea').fill('Đúng hẹn, giá rõ ràng.'); await check(c, 'c9-review'); await c.locator('dialog button[type=submit]').click(); await c.locator('dialog').waitFor({ state: 'detached' }); await c.locator('.status.ok').first().waitFor(); await check(c, 'c10-closed')
  })
  await step('비교견적: 요청 → 입찰 → 비교', async () => {
    await c.goto(BASE + '/quotes/new?category=8'); await c.locator('form').waitFor(); await c.locator('select').last().selectOption('5')
    await c.locator('form input:not([type])').first().or(c.locator('form input[type=text]').first()).fill('Trầy cản trước bên phải'); await check(c, 'c11-quote-new'); await c.locator('form button[type=submit]').click(); await c.waitForURL(/quotes\/[0-9a-f-]{36}/)
    const id = c.url().split('/').pop()
    const g2 = await open(390, 844, 'vi'); await login(g2, '/partner', 'gara2@demo.care')
    for (const [p, parts, labor] of [[g, 900000, 1600000], [g2, 700000, 1500000]] as const) {
      await p.goto(BASE + '/partner/requests/' + id); await p.locator('form').waitFor(); const m = p.locator('form input[inputmode=numeric][type=text]')
      await m.nth(0).fill(String(parts)); await m.nth(1).fill(String(labor)); await p.locator('form input[type=number]').fill('24'); await p.locator('form button[type=submit]').click(); await p.locator('.toast').waitFor()
    }
    await check(g, 'p3-bid'); await check(g2, 'p4-bid-mobile')
    await c.reload(); await c.locator('.bid').nth(1).waitFor(); await check(c, 'c12-compare')
    await c.locator('.bid .btn').first().click(); await c.locator('dialog .days button').nth(1).click(); await c.locator('dialog .slots button:not(:disabled)').first().click(); await check(c, 'c13-pick'); await c.locator('dialog .dock .btn').click(); await c.waitForURL(/bookings/)
  })
  await step('업체: 상품·정산·설정', async () => { for (const [u, n] of [['products', 'p5-products'], ['settlement', 'p6-settlement'], ['settings', 'p7-settings'], ['customers', 'p8'], ['reviews', 'p9'], ['notifications', 'p10']]) { await g.goto(`${BASE}/partner/${u}`); await g.locator('h1').waitFor(); await check(g, n) } })
  await step('관리자: 현황, 납부 확인(비밀번호 재확인)', async () => {
    await login(a, '/admin', 'admin@demo.care'); await a.locator('.head .check').click(); await a.locator('.funnel').waitFor(); await a.waitForTimeout(400); await check(a, 'a1-dashboard', false); await a.screenshot({ path: `${OUT}/a1-dashboard.png`, fullPage: true })
    await a.goto(BASE + '/admin/commissions?status=due'); await a.locator('tbody .link').first().click(); await a.locator('dialog button[type=submit]').click()
    await a.locator('dialog input[type=password]').fill(PW); await a.locator('dialog button[type=submit]').last().click(); await a.locator('dialog').first().waitFor({ state: 'detached' }); await check(a, 'a2-commissions')
    // 메뉴 묶음: 지금 묶음은 펴져 있고, 다른 묶음은 눌러서 편다
    const grp = (x: string) => a.locator('.ghead', { hasText: x }); if (await grp('정비예약').getAttribute('aria-expanded') !== 'true' || await grp('공통').getAttribute('aria-expanded') !== 'false') problems.push('관리자 메뉴 묶음이 잘못 펴짐')
    await grp('모비로 체크').click(); await a.locator('.group', { hasText: '모비로 체크' }).getByRole('link', { name: '전문가', exact: true }).click(); await a.waitForURL(/check\/experts/); await grp('공통').click(); await a.getByRole('link', { name: '회원', exact: true }).click(); await a.waitForURL(/admin\/users/); await check(a, 'a1-menu', false)
    for (const u of ['shops', 'bookings', 'requests', 'policies', 'users', 'inquiries', 'reviews', 'banners', 'notices', 'categories', 'regions', 'translations', 'settings', 'audit']) { await a.goto(`${BASE}/admin/${u}`); await a.locator('h1').waitFor(); await check(a, 'a-' + u) }
    await a.goto(BASE + '/admin/shops'); await a.locator('tbody .link').first().click(); await a.locator('dialog .flags').waitFor(); await check(a, 'a3-shop')
  })
  await step('화면 크기·한국어', async () => {
    const urls = ['/', '/gara', '/bookings', '/bookings?tab=quotes', '/me', '/support', '/notifications', '/notices', '/legal', bookingUrl.replace(BASE, '')]
    await c.evaluate(() => localStorage.setItem('lang', 'ko'))
    // 폭마다 새 탭을 열어 동시에 검사한다(같은 로그인 세션)
    const tab = async (from: any, width: number, list: string[], ready: string, name: (u: string) => string, shot: (u: string) => boolean) => {
      const p = await from.context().newPage()
      await p.setViewportSize({ width, height: 800 })
      p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
      for (const u of list) { await p.goto(BASE + u); await p.locator(ready).first().waitFor(); await check(p, name(u), shot(u)) }
      await p.close()
    }
    await Promise.all([
      ...[320, 390, 768, 1280].map((w) => tab(c, w, urls, '.tabs', (u) => `ko-${w}-${u.replace(/\W+/g, '_').slice(0, 14)}`, (u) => w < 500 || (w === 1280 && u === '/'))),
      tab(g, 360, ['/partner', '/partner/bookings', '/partner/settlement', '/partner/settings', '/partner/products'], 'h1', (u) => `m-${u.replace(/\W+/g, '_')}`, () => true),
      tab(a, 360, ['/admin', '/admin/bookings', '/admin/policies'], 'h1', (u) => `m-${u.replace(/\W+/g, '_')}`, () => true),
    ])
  })
  await step('통신 실패 표시와 재시도', async () => {
    await c.setViewportSize({ width: 390, height: 844 }); await c.goto(BASE + '/me'); await c.locator('.tabs').waitFor(); await c.route('**/api/bookings', (r: any) => r.abort()); await c.locator('.tabs a').nth(2).click(); await c.getByRole('alert').waitFor(); await check(c, 'x-offline'); await c.unroute('**/api/bookings'); await c.getByRole('button', { name: '다시 시도' }).click(); await c.locator('.job').first().waitFor()
  })
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 700)); for (const [i, x] of browser.contexts().entries()) await x.pages()[0]?.screenshot({ path: `${OUT}/fail-${i}.png` }) }
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
