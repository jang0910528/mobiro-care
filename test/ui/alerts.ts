// 관리자 알림: 예약 요청과 전문가 심사 신청이 들어오면 종에 숫자가 뜨고, 누르면 그 상세가 열린다. 데모 서버와 가짜 메일 서버(4557) 필요
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', password = process.env.DEMO_PASSWORD!
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const browser = await chromium.launch(), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const call = (p: any, method: string, path: string, body?: unknown) => p.evaluate(async ([m, u, b]: string[]) => { const r = await fetch('/api' + u, { method: m, headers: b ? { 'content-type': 'application/json', 'x-requested-with': 'mobiro' } : {}, body: b || undefined }); return { ok: r.ok, json: await r.json() } }, [method, path, body ? JSON.stringify(body) : ''])
const open = async (email: string, path: string, width: number, lang = 'ko') => {
  const p = await (await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' })).newPage(); p.setDefaultTimeout(8000)
  p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  await p.goto(CHECK + '/guide'); need((await call(p, 'POST', '/auth/login', { email, password })).ok, email + ' 로그인'); await p.goto(CHECK + path); return p
}
try {
  const a = await open('admin@demo.care', '/admin/check', 390); await a.locator('.abell').waitFor(); need(!await a.locator('.abell .acount').count(), '새 알림이 없는데 숫자가 보임')
  const c = await open('khach2@demo.care', '/guide', 390), { json: cat } = await call(c, 'GET', '/check/catalog'), vios = cat.models.find((m: any) => m.model === 'Vios').id
  const { json: { experts } } = await call(c, 'GET', `/check/experts?model=${vios}&region=5`), date = new Date(Date.now() + 7 * 3600e3 + 9 * 864e5)
  if (date.getUTCDay() === 0) date.setUTCDate(date.getUTCDate() + 1)
  const r = await call(c, 'POST', '/check/bookings', { key: 'alert-' + Date.now(), expert_id: experts[0].id, model_id: vios, region_id: 5, address: '99 Nguyễn Thị Thập', seller_agreed: true, mode: 'accompany', contract: false, date: date.toISOString().slice(0, 10), time: '10:00', expected_total: experts[0].price })
  need(r.ok, '예약하지 못함 ' + JSON.stringify(r.json)); const { rows: [{ code }] } = await db.query('SELECT code FROM check_bookings WHERE id=$1', [r.json.id])
  const { rows: [e] } = await db.query('SELECT id FROM check_experts ORDER BY created_at LIMIT 1')
  await db.query(`INSERT INTO notifications (user_id,type,link) SELECT id,'check_admin_applied',$1 FROM users WHERE email='admin@demo.care'`, ['/admin/check/experts?id=' + e.id])
  // 화면을 다시 볼 때 새로 센다
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await a.locator('.abell .acount', { hasText: '2' }).waitFor(); await a.screenshot({ path: OUT + '/alerts-bell-390.png' })
  const pc = await open('admin@demo.care', '/admin/check', 1360); await pc.locator('.abell .acount').waitFor(); await pc.screenshot({ path: OUT + '/alerts-bell-1360.png' })
  await a.locator('.abell').click(); await a.locator('.alist a').first().waitFor(); await a.screenshot({ path: OUT + '/alerts-390.png' }); await a.locator('.abell .acount').waitFor({ state: 'detached' })
  await a.locator('.alist a', { hasText: code }).click(); await a.locator('dialog.sheet', { hasText: code }).waitFor(); need(!/id=/.test(await a.evaluate(() => performance.getEntriesByType('resource').map((x) => x.name).filter((x) => x.includes('/admin/check/bookings?')).join())), '목록 요청에 id가 섞임')
  await a.locator('dialog.sheet').press('Escape'); await a.locator('dialog.sheet').waitFor({ state: 'detached' }); need(!a.url().includes('id='), '닫은 뒤에도 주소에 id가 남음')
  await a.goBack(); await a.locator('.alist a', { hasText: '전문가 심사' }).click(); await a.locator('dialog.sheet').waitFor(); need(a.url().includes('/admin/check/experts'), '전문가 상세로 가지 않음')
  await pc.goto(CHECK + '/admin/alerts'); await pc.locator('.alist a').first().waitFor(); await pc.screenshot({ path: OUT + '/alerts-1360.png' })
  const n = await open('admin@demo.care', '/admin/alerts', 320, 'vi'); await n.locator('.alist a').first().waitFor(); need(await n.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320: 화면이 옆으로 넘침'); await n.screenshot({ path: OUT + '/alerts-320.png' })
} catch (e) { problems.push((e as Error).message.slice(0, 400)) }
await browser.close(); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
