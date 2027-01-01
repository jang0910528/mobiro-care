// 운영자: 초대, 링크로 가입, 운영자에게 보이는 메뉴, 사용 중지
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', PW = 'mat-khau-dai-12', mail = `op${Date.now()}@that.vn`
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const b = await chromium.launch()
const open = async (width: number, lang = 'ko') => { const c = await b.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await c.addInitScript((l: string) => localStorage.setItem('lang', l), lang); const p = await c.newPage(); p.setDefaultTimeout(12_000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); return p }
const login = async (p: any, email: string, pw: string) => { await p.locator('input[type=email]').fill(email); await p.locator('input[type=password]').fill(pw); await p.locator('form button[type=submit]').click() }
const check = async (p: any, name: string) => { const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); need(w <= 0, `${name}: 가로 스크롤 ${w}`); need(!/\b(op|ops|c|f|err|setup)\.[a-z_]+\b/.test((await p.evaluate(() => document.body.innerText)).replaceAll(mail, '')), name + ': 번역 누락'); await p.screenshot({ path: `${OUT}/op-${name}.png` }) }
const run = async (n: string, f: () => Promise<void>) => { try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 400)) } console.log('✔', n) }
const a = await open(390), o = await open(320, 'vi'); let link = ''
await run('최고 관리자: 휴대폰에서 운영자를 초대한다', async () => {
  await a.goto(CHECK + '/admin'); await login(a, 'admin@demo.care', process.env.DEMO_PASSWORD!); await a.locator('.atabs a').nth(4).click(); await a.locator('.asubs button', { hasText: '공통' }).click(); await a.locator('.amenu a', { hasText: '운영자' }).click(); await a.locator('.grid tbody tr').first().waitFor()
  await a.getByRole('button', { name: '운영자 추가' }).click(); const s = a.locator('dialog.sheet'); await s.getByLabel(/^이름/).fill('Lan'); await s.getByLabel(/^이메일/).fill(mail); await check(a, 'add'); await s.locator('button[type=submit]').click()
  await a.locator('dialog input[type=password]').fill(process.env.DEMO_PASSWORD!); await a.locator('dialog', { has: a.locator('input[type=password]') }).last().locator('button[type=submit]').click()
  await a.locator('.oplink code').waitFor(); link = await a.locator('.oplink code').innerText(); await check(a, 'sent'); await a.keyboard.press('Escape'); need(/초대함/.test(await a.locator('.grid tbody tr', { hasText: mail }).innerText()), '초대함으로 나오지 않음'); await check(a, 'list')
})
await run('운영자: 링크로 비밀번호를 정하고 들어간다', async () => {
  await o.goto(link); const pw = o.locator('input[type=password]'); await pw.nth(1).waitFor(); await check(o, 'join'); await pw.nth(0).fill(PW); await pw.nth(1).fill(PW + 'x'); await o.locator('form button[type=submit]').click(); await o.locator('.error').first().waitFor(); await pw.nth(1).fill(PW); await o.locator('form button[type=submit]').click(); await o.locator('.atabs').waitFor(); need(!o.url().includes('invite'), '주소에 링크의 열쇠가 남음')
  await o.locator('.atabs a').nth(4).click(); await o.locator('.amenu').first().waitFor(); need(await o.locator('.amenu a').count() === 30 && !(await o.locator('.amenu a[href$="/operators"]').count()), '운영자에게 운영자 메뉴가 보임'); await o.goto(CHECK + '/admin/check/bookings'); await o.locator('.grid tbody tr').first().waitFor(); await o.goto(CHECK + '/admin/operators'); await o.waitForURL((u: URL) => !u.pathname.includes('operators'))
  const again = await open(390); await again.goto(link); await again.locator('.note.warn').waitFor(); await check(again, 'closed'); await again.context().close()
})
await run('최고 관리자: 사용 중지하면 운영자가 바로 막힌다', async () => {
  await a.reload(); await a.locator('.grid tbody tr', { hasText: mail }).getByRole('button', { name: '상세' }).click(); await a.locator('dialog .opact').waitFor(); await check(a, 'stop'); await a.locator('dialog .opact button').click(); await a.locator('.grid tbody tr', { hasText: mail }).getByText('사용 중지').waitFor()
  await o.goto(CHECK + '/admin/check'); await o.locator('input[type=email]').waitFor(); await login(o, mail, PW); await o.locator('.error').first().waitFor()
  await a.setViewportSize({ width: 1280, height: 800 }); await check(a, 'pc')
})
await b.close(); if (problems.length) { console.log('\n문제 ' + problems.length); problems.forEach((x) => console.log(' -', x)); process.exit(1) } console.log('\n모두 통과')
