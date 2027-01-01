// 관리자 알림: 예약 요청과 전문가 심사 신청이 들어오면 종에 숫자가 뜨고, 누르면 그 상세가 열린다. 데모 서버 필요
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
  const r = await call(c, 'POST', '/check/bookings', { key: 'alert-' + Date.now(), expert_id: experts[0].id, model_id: vios, region_id: 5, address: '99 Nguyễn Thị Thập', seller_agreed: true, mode: 'accompany', contract: false, date: date.toISOString().slice(0, 10), time: '10:00', expected_total: experts[0].price, agree: true })
  need(r.ok, '예약하지 못함 ' + JSON.stringify(r.json)); const { rows: [{ code }] } = await db.query('SELECT code FROM check_bookings WHERE id=$1', [r.json.id])
  const { rows: [e] } = await db.query('SELECT id FROM check_experts ORDER BY created_at LIMIT 1')
  await db.query(`INSERT INTO notifications (user_id,type,link) SELECT id,'check_admin_applied',$1 FROM users WHERE email='admin@demo.care'`, ['/admin/check/experts?id=' + e.id])
  // 화면을 다시 볼 때 새로 센다
  await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await a.locator('.abell .acount', { hasText: '2' }).waitFor(); await a.screenshot({ path: OUT + '/alerts-bell-390.png' })
  const pc = await open('admin@demo.care', '/admin/check', 1360); await pc.locator('.abell .acount').waitFor(); await pc.screenshot({ path: OUT + '/alerts-bell-1360.png' })
  const count = (p: any, n: string) => p.locator('.abell .acount', { hasText: n }).waitFor(), none = (p: any) => p.locator('.abell .acount').waitFor({ state: 'detached' })
  await a.locator('.abell').click(); await a.locator('.nlist a.new').nth(1).waitFor(); await a.screenshot({ path: OUT + '/alerts-390.png' }); await a.waitForTimeout(500); need(await a.locator('.nlist a.new').count() === 2, '보기만 했는데 읽음이 됨'); await count(a, '2')
  // 하나를 누르면 그 알림만 읽는다
  await a.locator('.nlist a', { hasText: code }).click(); await a.locator('dialog.sheet', { hasText: code }).waitFor(); await count(a, '1')
  await a.locator('dialog.sheet').press('Escape'); await a.locator('dialog.sheet').waitFor({ state: 'detached' }); need(!a.url().includes('id='), '닫은 뒤에도 주소에 id가 남음')
  await pc.goto(CHECK + '/admin/alerts'); await pc.locator('.nlist a.new').first().waitFor(); await pc.screenshot({ path: OUT + '/alerts-1360.png' })
  await pc.getByRole('button', { name: '모두 읽기' }).click(); await none(pc); await pc.locator('.nlist .new').first().waitFor({ state: 'detached' }); need(await pc.getByRole('button', { name: '모두 읽기' }).isDisabled(), '다 읽었는데 모두 읽기가 눌림')
  await a.goBack(); await a.locator('.nlist a', { hasText: '전문가 심사' }).click(); await a.locator('dialog.sheet').waitFor(); need(a.url().includes('/admin/check/experts'), '전문가 상세로 가지 않음')
  // 고객과 전문가 앱: 모두 읽기, 알림을 거치지 않고 상세를 봐도 읽음
  for (const [email, base, link] of [['khach2@demo.care', '', '/bookings/' + r.json.id], ['chuyengia1@demo.care', '/expert', '/pro/bookings/' + r.json.id]] as const) {
    const add = () => db.query(`INSERT INTO notifications (user_id,type,params,link,created_at) SELECT id,$2,$3,x.l,now()-x.d*interval '1 day' FROM users, (VALUES ($4,0),('/support',1),('/bookings',4),('/pro/bookings',4)) x(l,d) WHERE email=$1`, [email, base ? 'check_pro_confirmed' : 'check_booking_confirmed', { code }, link])
    await add(); const p = await open(email, base + '/notifications', 390), all = p.getByRole('button', { name: '모두 읽기' }), bell = p.locator('.icon.bell i')
    await p.locator('.nlist .new').first().waitFor(); const seen = await p.locator('.nlist').innerText().catch(() => ''); need(!/nt\.|ib\./.test(seen), base + ' 번역 누락'); const w = (await p.locator('.nlist').first().boundingBox())!.width; need(w > 340, `${base} 목록 너비 ${w}`); await p.screenshot({ path: `${OUT}/alerts-${base ? 'pro' : 'me'}-390.png`, fullPage: true })
    await all.click(); await p.locator('.nlist .new').first().waitFor({ state: 'detached' }); need(await all.isDisabled(), base + ' 모두 읽기가 남음'); await p.reload(); await p.locator('.nlist').first().waitFor(); need(!await p.locator('.nlist .new').count(), base + ' 다시 열면 안 읽음'); need(!await bell.count(), base + ' 종에 숫자가 남음')
    if (!base) { await add(); await p.goto(CHECK + link); await p.waitForTimeout(900); const { rows: [x] } = await db.query(`SELECT count(*)::int n FROM notifications n JOIN users u ON u.id=n.user_id WHERE u.email=$1 AND link=$2 AND read_at IS NULL`, [email, link]); need(x.n === 0, '상세를 봤는데 안 읽음') }
    await p.context().close()
  }
  // 할 일: 입금했다고 알린 뒤 취소된 예약을 정리하면 아래 탭의 숫자도 바로 줄어든다
  const badge = async () => Number(await a.locator('.atabs .acount').innerText().catch(() => '0')), set = (test: boolean) => db.query(`UPDATE check_bookings SET status='cancelled', transfer_reported_at=now(), is_test=$2 WHERE id=$1`, [r.json.id, test])
  await set(true); await a.goto(CHECK + '/admin/check'); await a.locator('.todo').first().waitFor(); await a.waitForTimeout(600); const was = await badge()
  await set(false); await a.goto(CHECK + '/admin/check/bookings?todo=payments'); await a.locator('.atabs .acount', { hasText: String(was + 1) }).waitFor()
  await a.locator('tr', { hasText: code }).getByRole('button').last().click(); const s = a.locator('dialog.sheet'), clear = s.getByRole('button', { name: '입금 없음, 정리하기' }); await clear.scrollIntoViewIfNeeded(); await a.screenshot({ path: OUT + '/alerts-over-390.png' })
  await clear.click(); await clear.waitFor({ state: 'detached' }); await a.waitForTimeout(600); need(await badge() === was, `정리했는데 숫자가 ${await badge()} (원래 ${was})`)
  const n = await open('admin@demo.care', '/admin/alerts', 320, 'vi'); await n.locator('.nlist a').first().waitFor(); need(await n.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '320: 화면이 옆으로 넘침'); await n.screenshot({ path: OUT + '/alerts-320-vi.png' })
} catch (e) { problems.push((e as Error).message.slice(0, 400)) }
await browser.close(); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
