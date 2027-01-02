// 관리자: PC 화면(왼쪽 메뉴, 표, 옆에서 열리는 상세)과 휴대폰 화면(아래 탭, 전체 메뉴, 카드)
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots'
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const b = await chromium.launch()
const open = async (width: number, lang = 'ko') => {
  const c = await b.newContext({ viewport: { width, height: width < 861 ? 844 : 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await c.addInitScript((l: string) => sessionStorage.getItem('set') || (localStorage.setItem('lang', l), sessionStorage.setItem('set', '1')), lang)
  const p = await c.newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', (e: Error) => problems.push(`${width} JS 오류: ${e.message}`)); p.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 200)))
  await p.goto(CHECK + '/admin'); await p.locator('input[type=email]').fill('admin@demo.care'); await p.locator('input[type=password]').fill(process.env.DEMO_PASSWORD!); await p.locator('form button[type=submit]').click(); await p.locator('.adm h1').waitFor(); return p
}
const settle = async (p: any) => { await p.locator('.adm h1').waitFor(); await p.waitForFunction(() => !document.querySelector('.adm main .skeleton, .adm main [aria-busy=true]')); await p.waitForLoadState('networkidle') }
const check = async (p: any, name: string) => {
  const r = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, keys: document.body.innerText.match(/\b(an|cka|cpo|f|c|sa|ckst|csa|tm)\.[a-z_]+\b/)?.[0], out: innerWidth < 861 ? [...document.querySelectorAll('.adm main .grid td')].filter((x) => x.getClientRects().length && x.getBoundingClientRect().right > innerWidth + 1).length : 0 }))
  need(r.over <= 0, `${name}: 가로 스크롤 ${r.over}`); need(!r.out, `${name}: 화면 밖으로 나간 칸 ${r.out}`); need(!r.keys || /translations/.test(p.url()), `${name}: 번역 누락 ${r.keys}`)
  await p.screenshot({ path: `${OUT}/admin-${name}.png` })
}
const run = async (n: string, f: () => Promise<void>) => { try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 400)) } console.log('✔', n) }
const row = (p: any) => p.locator('.xbcard', { hasText: 'K-DEMO2' }).first()
let menu: string[] = []

const pc = () => run('PC: 왼쪽 메뉴와 표, 옆에서 열리는 상세', async () => {
  const p = await open(1440); await p.goto(CHECK + '/admin/check'); await settle(p)
  need(!(await p.locator('.atabs').isVisible()), 'PC에 아래 탭이 보임'); need(await p.locator('aside .agroups').isVisible(), 'PC에 왼쪽 메뉴가 없음'); need(Number(await p.locator('aside .acount').innerText()) > 0, '할 일의 수가 없음')
  menu = await p.locator('aside .gitems a').evaluateAll((x: any[]) => x.map((y) => y.getAttribute('href'))); need(menu.length === 32, `PC 메뉴가 32개가 아님: ${menu.length}`)
  need(await p.locator('aside .group:not(.shut)').count() === 1 && await p.locator('aside .group:not(.shut) .gpart h2').count() === 6, '대분류가 하나만 펴지고 중분류가 여섯 개여야 함'); need(/모비로 체크/.test(await p.locator('.acrumb').innerText()), '제목 위에 위치가 없음'); await check(p, 'pc-todo'); await p.locator('.xbcard').nth(2).click({ position: { x: 20, y: 20 } }); await p.locator('.xbhero').waitFor(); await p.locator('.xback').click(); await p.locator('.todo').first().waitFor(); need(new URL(p.url()).pathname === '/admin/check', '최근 예약에서 돌아오면 할 일이 아님')
  await p.goto(CHECK + '/admin/check/bookings'); await settle(p); await row(p).waitFor(); await check(p, 'pc-bookings')
  await row(p).click({ position: { x: 20, y: 20 } }); await p.locator('.xbhero').waitFor(); need(await p.locator('dialog').count() === 0, '예약 상세가 화면이 아니라 창으로 열림'); const [l, r] = await p.locator('.xsplit > div').evaluateAll((x: any[]) => x.map((y) => y.getBoundingClientRect().left)); need(r > l + 300, 'PC의 상세가 두 줄이 아님'); await check(p, 'pc-detail'); await p.context().close()
})
const phone = (w: number, lang: string) => run(`휴대폰 ${w} ${lang}: 아래 탭, 전체 메뉴, 카드`, async () => {
  const p = await open(w, lang); await p.goto(CHECK + '/admin/check'); await settle(p)
  need(!(await p.locator('aside .agroups').isVisible()), '휴대폰에 왼쪽 메뉴가 보임'); const tabs = p.locator('.atabs a'); need(await tabs.count() === 5, '아래 탭이 다섯 개가 아님')
  const box = await tabs.evaluateAll((x: any[]) => x.map((y) => { const r = y.getBoundingClientRect(); return [r.left, r.right, r.height] })); need(box[0][0] < 10 && box[4][1] > w - 10 && box.every((x: number[]) => x[1] - x[0] >= 55 && x[2] >= 48), `아래 탭이 고르게 놓이지 않음 ${JSON.stringify(box)}`); await check(p, `m${w}-todo`)
  for (const [i, u] of [[1, 'bookings'], [2, 'experts'], [3, 'payouts']] as const) { await tabs.nth(i).click(); await p.waitForURL(RegExp(`/check/${u}`)); await p.locator(`.atabs a.active[href$="/${u}"]`).waitFor(); await settle(p); await check(p, `m${w}-${u}`) }
  await tabs.nth(1).click(); await row(p).waitFor(); const card = await row(p).boundingBox(); need(card!.width <= w - 20 && card!.height < 150, `예약 카드 크기 ${JSON.stringify(card)}`)
  await row(p).click({ position: { x: 20, y: 20 } }); await p.locator('.xbhero').waitFor(); await check(p, `m${w}-detail`); await p.locator('.xback').click(); await row(p).waitFor()
  await tabs.nth(4).click(); await p.locator('.amenu').first().waitFor(); const all = await p.locator('.amenu a').evaluateAll((x: any[]) => x.map((y) => y.getAttribute('href'))); await check(p, `m${w}-menu`); need(all.length === 32, `전체 메뉴가 32개가 아님: ${all.length}`)
  need(await p.locator('.amenus:not([hidden])').count() === 1, '전체 메뉴에 대분류가 하나만 보여야 함'); await p.locator('.asubs button').nth(1).click(); await p.locator('.amenus:not([hidden]) a[href$="/shops"]').waitFor(); await check(p, `m${w}-menu2`)
  for (const u of all) { await p.goto(CHECK + u); await settle(p); await check(p, `m${w}${u.replace(/\W+/g, '_')}`) }
  if (w === 390) {
    need(JSON.stringify(all) === JSON.stringify(menu), 'PC와 휴대폰의 메뉴가 다름')
    await p.goto(CHECK + '/admin/policies'); await settle(p); await p.locator('.grid tbody tr').nth(1).click({ position: { x: 20, y: 20 } }); need(!(await p.locator('dialog').count()), '정책 카드를 누르면 정책이 끝남')
    await p.goto(CHECK + '/admin/menu'); await p.locator('.amore .lang button', { hasText: 'Tiếng Việt' }).click(); await p.getByRole('heading', { name: 'Tất cả menu' }).waitFor(); await p.locator('.amore > button').click(); await p.locator('input[type=email]').waitFor()
  }
  await p.context().close()
})
await pc(); await Promise.all([phone(390, 'ko'), phone(320, 'vi')])
await b.close(); if (problems.length) { console.log('\n문제 ' + problems.length); problems.forEach((x) => console.log(' -', x)); process.exit(1) } console.log('\n모두 통과')
