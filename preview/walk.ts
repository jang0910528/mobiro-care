// 미리보기 점검: BASE_URL=http://localhost:4400 SHOTS=폴더 node preview/walk.ts
import { createRequire } from 'node:module'
const { chromium, devices } = createRequire(import.meta.url)('playwright')
const B = process.env.BASE_URL, OUT = process.env.SHOTS || '.', b = await chromium.launch(), bad: string[] = []
const { defaultBrowserType, ...phone } = devices['iPhone 13']
const open = async (o: any = phone, url = '/') => { const p = await (await b.newContext(o)).newPage(); p.setDefaultTimeout(7000); p.on('pageerror', (e: Error) => bad.push(e.message)); await p.goto(B + url); return p }
const wide = async (p: any, n: string) => { const d = await p.evaluate(() => { const e = document.querySelector('.pv-box')!; return e.scrollWidth - e.clientWidth }); if (d > 0) bad.push(`가로 넘침 ${n} ${d}`) }
async function flow(opts: number[], url: string) {
  const p = await open(phone, url), f = url === '/' ? p : p.frameLocator('iframe')
  const btn = (n: string | RegExp) => f.locator('.pv-box').getByRole('button', { name: n }).filter({ visible: true }).last()
  const jump = () => f.locator('.pv-step').click()
  const at = (n: number) => f.locator('.pv-step b').getByText(`${n}/12`).waitFor()
  const shot = (n: string) => url === '/' && !opts.length ? p.screenshot({ path: `${OUT}/${n}.png` }) : null
  await f.locator('.tabs').waitFor(); await shot('1-home'); await jump()
  await f.locator('.shopbar').waitFor(); await f.locator('.pv-box .rows a').filter({ hasText: 'Phú Mỹ Hưng' }).first().click(); await f.locator('a[href*="/book/"]').first().click()
  for (const i of opts) await f.locator('.check.row input').nth(i).check()
  await f.locator('.days button').nth(2).click(); await f.locator('.slots button:not([disabled])').nth(3).click(); await shot('2-book'); await f.locator('.dock button').click(); await at(2)
  await jump(); await btn('예약 확정').click(); await at(3); await shot('3-garage')
  const code = /확인번호 (\d{6})/.exec(await f.locator('.pv-step').innerText())![1]
  await btn('차량 입고').click(); await f.locator('dialog input').fill(code); await f.locator('dialog button[type=submit]').click(); await at(4)
  await btn('점검 시작').click(); await at(5); await btn('추가 정비 요청').click(); await f.locator('dialog textarea').fill('앞 브레이크 패드 마모'); await f.locator('dialog input').nth(0).fill('450000'); await f.locator('dialog input').nth(1).fill('100000'); await f.locator('dialog button[type=submit]').click(); await at(6)
  await jump(); await f.getByText('앞 브레이크 패드 마모').first().waitFor(); await shot('4-extra'); await f.locator('.approve .btn').last().click(); await at(7)
  await jump(); await btn('정비 완료').click(); await at(8); await btn('결제 등록').click(); await f.locator('dialog button[type=submit]').click(); await at(9)
  await jump(); await f.locator('.approve .btn').last().click(); await at(10); await btn(/^후기/).click()
  const n = await f.locator('dialog .rate fieldset').count(); for (let i = 0; i < n; i++) await f.locator('dialog .rate fieldset').nth(i).locator('label').last().click()
  await f.locator('dialog textarea').fill('설명이 친절했습니다'); await f.locator('dialog button[type=submit]').click(); await at(11)
  await jump(); await f.locator('tbody .link').first().waitFor()
  const rows = f.locator('tbody tr'), all = await rows.count(); let hit = 0
  const total = (await f.locator('tbody').innerText()); if (!/B-/.test(total)) bad.push('수수료 목록에 예시 거래 없음')
  for (let i = 0; i < all; i++) if ((await rows.nth(i).innerText()).includes('B-')) hit = i
  await rows.nth(hit).locator('.link').click(); await f.locator('dialog button[type=submit]').click(); await at(12)
  await jump(); await f.locator('.funnel').waitFor(); await shot('5-admin'); console.log('거래 완료 옵션', opts.join() || '없음', url)
}
async function tour(role: number, o: any, tag: string) {
  const p = await open(o); await p.locator('.pv-tabs button').nth(role).click(); const nav = p.locator(role ? '.desk nav a' : '.tabs a'); await nav.first().waitFor()
  const n = await nav.count()
  for (let i = 0; i < n; i++) { const name = await nav.nth(i).innerText(); await nav.nth(i).click(); await p.waitForTimeout(450); if (await p.getByRole('alert').count() || await p.locator('.spinner').count()) bad.push(`${tag} ${role} ${name} 오류 화면`); await wide(p, `${tag} ${role} ${name}`) }
  if (tag === 'pc') await p.screenshot({ path: `${OUT}/pc-${role}.png` })
}
const jobs = [flow([], '/'), flow([0], '/'), flow([1], '/'), flow([0, 1], '/host.html'), ...[0, 1, 2].flatMap((r) => [tour(r, phone, '폰'), tour(r, { viewport: { width: 1280, height: 800 } }, 'pc')])]
for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') bad.push(String(r.reason).slice(0, 500))
await b.close(); console.log(bad.length ? '문제:\n' + [...new Set(bad)].join('\n') : '문제 없음'); process.exit(bad.length ? 1 : 0)
