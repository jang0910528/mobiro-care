// 현장 화면의 저장·전송이 어긋나는 경우: 통신 없이 끝내기, 취소된 예약, 거절된 전송, 보내던 사진 지우기, 다시 로그인.
// 데모 데이터가 들어간 서버와 그 DB가 필요: CHECK_URL, DEMO_PASSWORD, DATABASE_URL. 예약은 데모 예약을 복사해 만든다
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import sharp from 'sharp'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', PW = process.env.DEMO_PASSWORD!
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const one = async (s: string, v: unknown[] = []) => (await db.query(s, v)).rows[0]
const problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
const step = async (n: string, f: () => Promise<void>) => { const t = Date.now(), had = problems.length; try { await f(); console.log(problems.length > had ? '✖' : '✔', n, Date.now() - t + 'ms') } catch (x) { problems.push(`${n} 중단: ${(x as Error).message.slice(0, 400)}`) } }
const pic = { name: 'p.jpg', mimeType: 'image/jpeg', buffer: await sharp({ create: { width: 800, height: 600, channels: 3, background: '#6a8' } }).jpeg().toBuffer() }

let n = 0
const booking = async (model: string): Promise<string> => {
  const src = await one(`SELECT b.*, (SELECT expert_id FROM check_bookings WHERE code='K-DEMO7') AS other FROM check_bookings b WHERE code='K-DEMO6'`)
  const { other, id, ...b } = src, now = Date.now()
  Object.assign(b, { code: `K-F${n++}${now % 1e6}`, expert_id: other, status: 'confirmed', idempotency_key: randomUUID(), vehicle: { ...src.vehicle, model_id: null, model, year: null, fuel: null, mileage: null }, slot_start: new Date(now + 18e5), slot_end: new Date(now + 9e6), transfer_reported_at: null })
  const k = Object.keys(b)
  return (await one(`INSERT INTO check_bookings (${k.join(',')}) VALUES (${k.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING id`, k.map((x) => b[x]))).id
}
const status = async (id: string) => (await one('SELECT status FROM check_bookings WHERE id=$1', [id])).status
const shot = (n: string) => e.screenshot({ path: `${process.env.SHOTS || 'test/ui/shots'}/${n}.png` })
const wait = async (f: () => Promise<boolean>, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await f()) return true; await new Promise((r) => setTimeout(r, 150)) } return false }

const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, locale: 'vi-VN' })
await ctx.addInitScript(() => {
  localStorage.setItem('lang', 'ko')
  // 서버에는 도착하지만 응답을 잃거나(lose) 늦게 받는(hold) 통신
  const w = window as any, real = window.fetch
  window.fetch = async (u, o) => {
    const key = `${o?.method ?? 'GET'} ${u}`, r = await real(u, o)
    if (w.lose && key.includes(w.lose)) throw new TypeError('Failed to fetch')
    if (w.hold && key.includes(w.hold)) await new Promise((ok) => setTimeout(ok, 2500))
    return r
  }
})
const net = (v: { lose?: string; hold?: string }) => e.evaluate((x: any) => Object.assign(window, { lose: '', hold: '' }, x), v)
const e = await ctx.newPage()
e.setDefaultTimeout(8000)
e.on('pageerror', (x: Error) => problems.push('JS 오류: ' + x.message))
e.on('dialog', (d: any) => d.accept())
const login = async () => {
  const mail = e.getByRole('button', { name: '이메일로 로그인' })
  await e.locator('input[type=tel], input[type=email], .wbtn').first().waitFor()
  if (await mail.count()) await mail.click()
  await e.locator('input[type=email]').fill('chuyengia3@demo.care'); await e.locator('input[type=password]').fill(PW)
  await e.locator('form button[type=submit]').click(); await e.locator('input[type=password]').waitFor({ state: 'detached' })
}
const go = (id: string, part = '') => e.goto(`${CHECK}/expert/inspect/${id}${part}`)
const begin = async (id: string) => { await go(id); await e.getByRole('button', { name: '검수 시작' }).click(); await e.locator('.when').first().waitFor(); await e.getByText('모두 저장하고 보냈습니다').waitFor() }
const stored = (id: string) => e.evaluate((x: string) => new Promise((ok) => { const r = indexedDB.open('check-field'); r.onsuccess = () => { const g = r.result.transaction('jobs').objectStore('jobs').get(x); g.onsuccess = () => ok(g.result ?? null) } }), id) as Promise<any>
const photos = async (id: string) => (await one('SELECT count(*)::int n FROM check_photos WHERE booking_id=$1 AND removed_at IS NULL', [id])).n

const [A, B, C, D, F, G, H] = await Promise.all(['Finish', 'Cancel', 'Reject', 'Photo', 'Bad', 'Again', 'Gone'].map(booking))
await e.goto(CHECK + '/expert'); await login()

await step('통신 없이 끝낸 검수는 화면을 바로 열어도 끝난다', async () => {
  await e.goto(CHECK + '/expert/working'); await e.locator('.bcard', { hasText: 'Finish' }).first().click(); await e.getByRole('button', { name: '현장 준비' }).click(); await e.getByText('준비했습니다. 통신이 없어도').waitFor({ timeout: 15000 })
  await ctx.setOffline(true); await go(A)
  await e.getByRole('button', { name: '검수 시작' }).click(); await e.locator('.when').first().waitFor()
  await e.locator('.job', { hasText: '차량 확인' }).click(); await e.locator('input[name=year]').fill('2021'); await e.locator('select[name=fuel]').selectOption('gasoline'); await e.locator('input[name=odometer]').fill('50000'); await e.locator('.dock .btn').click()
  await e.locator('.icard').nth(18).waitFor(); for (let i = 0; i < 19; i++) { const x = e.locator('.icard').nth(i); await x.locator('.gal input').setInputFiles([pic]); await x.locator('.thumb img').waitFor() }
  await e.goBack(); const left = e.locator('.rows .job:has(.left)').filter({ hasNotText: '종합 의견' }); await e.locator('.when').first().waitFor()
  while (await left.count()) {
    await left.first().click(); await e.locator('.answers').first().waitFor()
    const rest = e.getByRole('button', { name: /모두 정상으로/ }); if (await rest.count()) await rest.click()
    const todo = e.locator('.answers:not(:has([aria-pressed=true]))'); while (await todo.count()) await todo.first().locator('button.ok').click()
    await e.goBack(); await e.locator('.when').first().waitFor()
  }
  await e.getByRole('button', { name: '현장 검수 끝내기' }).click(); await e.locator('dialog .btn').click(); await wait(async () => (await stored(A)).finish)
  // 앱이 열려 있지 않은 동안 연결된 것처럼, 새로 연 화면이 처음 보내는 요청부터 통하게 한다
  await ctx.route('**/api/**', (r: any) => r.abort()); await ctx.setOffline(false); await go(A); await e.locator('.when').first().waitFor()
  need(await status(A) === 'confirmed', '연결되기 전에 시작이 전송됨'); await ctx.unroute('**/api/**'); await go(A)
  need(await wait(async () => (await status(A)) === 'reporting', 15000), '끝내기가 서버에 도착하지 않음: ' + await status(A))
})
await step('시작 전에 취소된 예약은 검수를 막고 휴대전화에서 지운다', async () => {
  for (const id of [B, H]) { await go(id); await e.getByRole('button', { name: '검수 시작' }).waitFor(); need(await stored(id), '준비한 검수가 저장되지 않음') }
  await db.query(`UPDATE check_bookings SET status='cancelled' WHERE id=ANY($1)`, [[B, H]])
  await go(B); await e.getByText('더 이상 고칠 수 없습니다').waitFor(); need(!(await e.getByRole('button', { name: '검수 시작' }).count()), '취소된 예약을 시작할 수 있음')
  await e.goto(CHECK + '/expert'); await e.locator('main').waitFor()
  for (const id of [B, H]) need(await wait(async () => !(await stored(id))), '취소된 검수가 휴대전화에 남음')
})
await step('서버가 계속 거절해도 요청을 몰아 보내지 않는다', async () => {
  await begin(C)
  let sent = 0
  await ctx.route('**/inspection/answers', (r: any) => { sent++; return r.fulfill({ status: 409, json: { error: 'invalid_transition' } }) })
  await go(C, '/brake'); await e.locator('.answers').first().locator('button.ok').click(); await wait(async () => sent > 0); await e.waitForTimeout(3000)
  need(sent > 0 && sent <= 3, `3초 동안 ${sent}번 보냄`)
  await ctx.unroute('**/inspection/answers')
})
await step('고치는 중이던 예약이 취소되면 닫힌다', async () => {
  await db.query(`UPDATE check_bookings SET status='cancelled' WHERE id=$1`, [C]); await db.query('UPDATE check_inspections SET revising_at=now() WHERE booking_id=$1', [C])
  await go(C); await e.getByText('더 이상 고칠 수 없습니다').waitFor()
})
await step('응답을 잃은 사진을 지우면 서버에서도 지운다', async () => {
  await begin(D); await go(D, '/photos'); await e.locator('.icard').first().waitFor()
  await net({ lose: '/photos/' })
  await e.locator('.gal input').first().setInputFiles([pic]); await e.getByText(/전송 안 됨 1건/).waitFor(); need(await photos(D) === 1, '사진이 서버에 도착하지 않음')
  await e.locator('.icard').first().getByRole('button', { name: '제거' }).click(); await e.locator('.thumb').waitFor({ state: 'detached' }); await net({})
  need(await wait(async () => (await photos(D)) === 0, 4000), '지운 사진이 서버에 남음')
})
await step('카메라: 바로 열려 다시 찍거나 쓰고, 쓰면 저절로 올라간다', async () => {
  const slot = e.locator('[data-shot=front]'), cam = e.locator('dialog.camera'), shoot = async () => { await cam.locator('.shutter:enabled').click(); await cam.getByRole('button', { name: '사진 사용' }).waitFor() }
  await slot.getByRole('button', { name: /직접 촬영/ }).click(); await cam.locator('.shutter:enabled').waitFor(); await e.waitForTimeout(400); await shot('cam-live')
  await shoot(); await shot('cam-shot'); need(await photos(D) === 0, '쓰기 전에 사진이 올라감')
  await cam.getByRole('button', { name: '다시 찍기' }).click(); await shoot(); await cam.getByRole('button', { name: '사진 사용' }).click(); await cam.waitFor({ state: 'detached' })
  await slot.locator('.thumb .up.ok').waitFor(); need(await photos(D) === 1, '쓴 사진이 올라가지 않음')
  need(await e.evaluate(() => (document.querySelector('video') ?? null) === null), '카메라가 켜진 채 남음')
})
await step('카메라: 검수 항목은 이어서 찍고, 갤러리에서 여러 장을 고르며 여섯 장까지만 넣는다', async () => {
  await go(D, '/brake'); const card = e.locator('.icard').first(), cam = e.locator('dialog.camera'); await card.locator('button.caution').click(); await card.getByRole('button', { name: /직접 촬영/ }).click()
  for (let i = 1; i <= 2; i++) { await cam.locator('.shutter:enabled').click(); await cam.getByRole('button', { name: '사진 사용' }).click(); await cam.getByText(`${i}/6`).waitFor() }
  await cam.getByRole('button', { name: '완료' }).click(); await cam.waitFor({ state: 'detached' }); need(await card.locator('.thumb').count() === 2, '이어서 찍은 두 장이 없음')
  await card.locator('.gal input').setInputFiles([pic, pic, pic, pic, pic].map((x, i) => ({ ...x, name: i + '.png' }))); await card.locator('.thumb').nth(5).waitFor(); await e.locator('.toast', { hasText: '4장만' }).waitFor(); need(await card.locator('.take').count() === 0, '여섯 장인데 더 넣을 수 있음')
  need(await wait(async () => (await photos(D)) === 7), '고른 사진이 서버에 없음: ' + await photos(D)); await card.scrollIntoViewIfNeeded(); await shot('cam-item')
  await card.locator('.see').first().click(); const v = e.locator('.viewer'); await v.getByText('1/6').waitFor(); await v.getByRole('button', { name: '다음 사진' }).click(); await v.getByText('2/6').waitFor(); await v.getByRole('button', { name: '사진 지우기' }).click(); await v.waitFor({ state: 'detached' }); need(await wait(async () => (await photos(D)) === 6), '지운 사진이 서버에 남음')
})
await step('카메라: 거부하면 이유와 다른 방법을 보이고, 휴대폰 카메라를 고르면 다음부터 바로 연다', async () => {
  await e.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')) })
  const card = e.locator('.icard').nth(1), cam = e.locator('dialog.camera'); await card.locator('button.caution').click(); await card.getByRole('button', { name: /직접 촬영/ }).click(); await cam.getByText('카메라를 쓸 수 없습니다').waitFor(); await shot('cam-denied')
  await cam.locator('input[capture]').evaluate((x: HTMLElement) => x.parentElement!.parentElement!.dispatchEvent(new MouseEvent('click', { bubbles: true }))); await cam.locator('input[capture]').setInputFiles([pic]); await cam.waitFor({ state: 'detached' }); await card.locator('.thumb').waitFor(); need(await card.locator('.cam input[capture]').count() === 1, '다음에도 앱 안 카메라를 엶')
})
await step('보낼 수 없는 사진은 찍은 것으로 세지 않는다', async () => {
  await begin(F); await go(F, '/photos'); await e.locator('.icard').first().waitFor()
  await ctx.route('**/photos/**', (r: any) => r.fulfill({ status: 409, json: { error: 'too_many_photos' } }))
  await e.locator('.gal input').first().setInputFiles([pic]); await e.locator('.thumb.failed').waitFor(); await ctx.unroute('**/photos/**')
  await e.goBack(); await go(F); await e.locator('.when').first().waitFor()
  const row = await e.locator('.job', { hasText: '필수 사진' }).innerText(); need(row.includes('0/19'), '보내지 못한 사진을 셈: ' + row)
  need((await e.locator('.syncline').innerText()).includes('보내지 못한 사진'), '보내지 못한 사진을 알리지 않음')
})
await step('보내는 중에 로그아웃했다가 다시 들어와도 계속 저장된다', async () => {
  await begin(G)
  await e.goto(CHECK + '/expert/working'); await e.locator('.bcard', { hasText: 'Again' }).first().click(); await e.locator('.job, .when').first().waitFor()
  if (!e.url().includes('/inspect/')) await e.locator(`a[href$="/inspect/${G}"]`).first().click()
  await e.locator('.job', { hasText: '차량 확인' }).click()
  await net({ hold: `PUT /api/check/pro/bookings/${G}/inspection` })
  const put = e.waitForRequest((r: any) => r.method() === 'PUT'); await e.locator('input[name=odometer]').fill('70000'); await put
  // 새로고침 없이 앱 안에서만 이동한다
  await e.evaluate(() => { history.pushState(null, '', '/expert/profile'); dispatchEvent(new PopStateEvent('popstate')) })
  await e.getByRole('button', { name: '로그아웃' }).click(); await login(); await e.waitForTimeout(2600); await net({})
  await e.evaluate((x: string) => { history.pushState(null, '', '/expert/inspect/' + x + '/car'); dispatchEvent(new PopStateEvent('popstate')) }, G)
  await e.locator('input[name=odometer]').fill('71000')
  need(await wait(async () => (await stored(G))?.info.odometer === 71000, 3000), '다시 들어온 뒤 휴대전화에 저장되지 않음')
})
await browser.close(); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
