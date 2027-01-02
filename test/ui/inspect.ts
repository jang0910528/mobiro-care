// 현장 검수 브라우저 시험: 통신이 끊긴 채 시작·답·사진을 남기고 새로고침한 뒤 연결되면 한 번씩만 전송되는지 본다.
// 데모 데이터가 들어간 서버가 필요: CHECK_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import sharp from 'sharp'
import { pool, q } from '../../server/core.ts'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', CARE = CHECK.replace('check.', '')
const PW = process.env.DEMO_PASSWORD!
const OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
const open = async (width: number, height = 780, lang = 'ko', workers = 'allow') => {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'vi-VN', serviceWorkers: workers })
  await ctx.addInitScript((l: string) => localStorage.getItem('lang') || localStorage.setItem('lang', l), lang)
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.on('dialog', (d: any) => { problems.push('뜻밖의 확인 창: ' + d.message()); d.dismiss() })
  page.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  page.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 300)))
  return page
}
const check = async (p: any, name: string, full = false) => {
  await p.waitForTimeout(200)
  const [w, max] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  if (w > max) problems.push(`${name}: 가로 스크롤 ${w} > ${max}`)
  const raw = await p.evaluate(() => document.body.innerText.match(/\b(?:st|cst|ck|cp|cka|ci|cr|cd|cv|ckq|ckqr|ckqs|an|eq|nt|err|f|ok|note|actor|nav|es)\.[a-z_]+\b/g))
  if (raw) problems.push(`${name}: 번역 누락 ${raw}`)
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full })
}
const login = async (p: any, email: string) => {
  const byMail = p.getByRole('button', { name: /이메일로 로그인|bằng email/ })
  await p.locator('input[type=tel], input[type=email], .wbtn').first().waitFor()
  if (await byMail.count()) await byMail.click()
  await p.locator('input[type=email]').fill(email)
  await p.locator('input[type=password]').fill(PW)
  await p.locator('form button[type=submit]').click()
  await p.locator('input[type=password]').waitFor({ state: 'detached' })
}
/** 휴대전화 폭과 두 언어에서 글자가 잘리거나 겹치지 않고, 저장·전송 상태가 제목 줄에 가리지 않는다 */
const look = async (p: any, name: string) => {
  const was = p.viewportSize()
  for (const [w, lang] of [[320, 'vi'], [390, 'ko'], [768, 'ko']] as const) {
    await p.evaluate((l: string) => localStorage.setItem('lang', l), lang); await p.setViewportSize({ width: w, height: 844 }); await p.reload(); await p.locator('.syncline').waitFor(); await p.waitForTimeout(150)
    await p.evaluate(() => scrollTo(0, 500)); await check(p, `v-${name}-${w}`)
    const bad = await p.evaluate(() => {
      const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), out: string[] = []
      if (r('.syncline').top < r('.bar').bottom - 1) out.push('저장 상태가 제목 줄에 가림')
      for (const e of document.querySelectorAll('.answers button, .left, .weight, .ifound div, .dock .btn, .igroup .grow, .ipos')) if (e.scrollWidth > e.clientWidth + 1) out.push('글자가 넘침: ' + e.className + ' ' + e.textContent)
      return out
    })
    problems.push(...bad.map((x: string) => `${name} ${w}: ${x}`)); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(100); await p.screenshot({ path: `${OUT}/v-${name}-${w}-top.png`, fullPage: true })
  }
  await p.evaluate(() => localStorage.setItem('lang', 'ko')); await p.setViewportSize(was); await p.reload(); await p.locator('.syncline').waitFor()
}
const step = async (n: string, f: () => Promise<void>) => { const t = Date.now(); await f(); console.log('✔', n, Date.now() - t + 'ms') }
const jpg = async (i: number) => ({ name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: await sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 40 + i * 20, g: 110, b: 140 } } }).jpeg().toBuffer() })
const toast = (p: any) => p.locator('.toast:not(.bad)').first().waitFor()
const e = await open(360)
let id = '', path = ''
const pack = async () => e.evaluate(async (x: string) => (await fetch(`/api/check/pro/bookings/${x}/inspection`)).json(), id)
/** 구역 하나를 채운다: 남은 일반 항목은 한 번에, 나머지는 하나씩 정상 */
const fill = async () => {
  const rest = e.getByRole('button', { name: /모두 정상으로/ })
  if (await rest.count()) await rest.click()
  const todo = e.locator('.answers:not(:has([aria-pressed=true]))')
  while (await todo.count()) await todo.first().locator('button.ok').click()
}
try {
  await step('전문가: 현장 준비', async () => {
    // 지금은 신청할 때 연식, 연료, 주행거리를 묻지 않는다
    await q(`UPDATE check_bookings b SET vehicle=vehicle||'{"year":null,"fuel":null,"mileage":null}' FROM check_experts x JOIN users u ON u.id=x.user_id WHERE x.id=b.expert_id AND u.email='chuyengia2@demo.care' AND b.status='confirmed'`)
    await e.goto(CHECK + '/expert'); await login(e, 'chuyengia2@demo.care')
    await e.locator('.pcount').waitFor(); await e.goto(CHECK + '/expert/working'); await e.locator('.bcard', { hasText: 'Vios' }).first().click(); await e.getByRole('button', { name: '현장 준비' }).waitFor(); await check(e, 'i1-confirmed', true)
    path = new URL(e.url()).pathname; id = path.split('/').pop()!
    await e.getByRole('button', { name: '현장 준비' }).click(); await e.getByText('준비했습니다. 통신이 없어도').waitFor({ timeout: 15000 })
  })
  await step('통신 없이: 앱을 다시 열어 시작하고 답과 사진을 남긴다', async () => {
    await e.context().setOffline(true)
    await e.goto(CHECK + '/expert'); await e.getByText('기기에 저장된 검수').waitFor(); await check(e, 'i2-offline-home')
    await e.locator('.job', { hasText: 'Vios' }).first().click(); await e.getByRole('button', { name: '검수 시작' }).waitFor(); await check(e, 'i3-start', true)
    const saved = await e.evaluate(() => new Promise<string>((ok) => { const r = indexedDB.open('check-field'); r.onsuccess = () => { const g = r.result.transaction('jobs').objectStore('jobs').getAll(); g.onsuccess = () => ok(JSON.stringify(g.result.map((j: any) => j.booking)) + JSON.stringify({ ...localStorage })) } }))
    const leak = /.{40}(?:\+84\d|데모 고객|khach).{20}/.exec(saved); need(!leak, '휴대전화에 고객 연락처가 저장됨: ' + leak?.[0])
    await e.getByRole('button', { name: '검수 시작' }).click(); await e.getByText('120개 중 0개 확인').waitFor(); await check(e, 'i4-list', true)
    await e.locator('.job', { hasText: '차량 확인' }).click(); await check(e, 'i4-car', true); await e.locator('input[name=year]').fill('2021'); await e.locator('select[name=fuel]').selectOption('gasoline'); await e.locator('select[name=color]').selectOption('brown'); await e.locator('select[name=gear]').selectOption('auto'); await e.locator('input[name=odometer]').fill('61500'); await e.locator('input[name=plate]').fill('51K-123.45'); await e.locator('.dock .btn').click()
    await e.locator('.gpic').nth(19).waitFor(); await check(e, 'i5-empty', true); need(await e.locator('.gpic').count() === 20, '안내 그림이 빠진 곳이 있음'); for (let i = 0; i < 19; i++) { const x = e.locator('.icard').nth(i); await x.locator('.gal input').setInputFiles([await jpg(i)]); await x.locator('.thumb img').waitFor() }
    await check(e, 'i5-photos', true); await e.locator('.dock .btn').click()
    await e.locator('.answers').first().waitFor(); await fill(); const was = await e.locator('h1').innerText(); await e.locator('.dock .btn').click(); await e.waitForFunction((x: string) => document.querySelector('h1')?.textContent !== x, was); await fill()
    await e.getByText(/전송 안 됨 \d+건/).waitFor(); await check(e, 'i6-items')
  })
  await step('통신 없이 새로고침해도 그대로이고, 연결되면 한 번씩만 전송된다', async () => {
    await e.goto(`${CHECK}/expert/inspect/${id}`); await e.locator('.when').first().waitFor()
    const before = await e.locator('.when').first().innerText(), n = Number(/중 (\d+)개/.exec(before)![1])
    need(n > 10, '새로고침 뒤 답이 사라짐: ' + before)
    need((await e.locator('.job', { hasText: '필수 사진' }).innerText()).includes('19/19'), '새로고침 뒤 사진이 사라짐')
    await e.context().setOffline(false); await e.getByText('모두 저장하고 보냈습니다').waitFor({ timeout: 30000 })
    const p = await pack()
    need(p.answers.length === n, `서버의 답 ${p.answers.length}, 휴대전화 ${n}`)
    need(p.photos.length === 19 && new Set(p.photos.map((x: any) => x.item)).size === 19, `서버의 사진 ${p.photos.length}`)
    need(p.inspection.vehicle.year === 2021 && p.inspection.vehicle.fuel === 'gasoline', '연식이나 연료가 전송되지 않음'); need(p.inspection.odometer === 61500 && p.booking.status === 'inspecting', '시작이나 주행거리가 전송되지 않음')
  })
  await step('응답을 잃어도 두 번 저장되지 않는다', async () => {
    await e.goto(`${CHECK}/expert/inspect/${id}`); await look(e, 'list'); await e.locator('.dock .btn', { hasText: '이어서 확인: ' }).click(); await e.locator('.answers').first().waitFor(); need(await e.locator('.answers:not(:has([aria-pressed=true]))').count(), '이어서 할 곳이 아닌 데로 감'); await e.locator('.ilist').click(); await e.locator('.when').first().waitFor()
    await e.goto(`${CHECK}/expert/inspect/${id}/photos`); await look(e, 'photos'); await e.locator('.icard').first().waitFor()
    // 요청은 서버에 도착하고 첫 응답만 잃는다
    await e.evaluate(() => { const w = window as any, real = window.fetch; w.lost = 0; window.fetch = async (u, o) => { const r = await real(u, o); if (o?.method === 'POST' && String(u).includes('/photos/') && !w.lost++) throw new TypeError('Failed to fetch'); return r } })
    await e.locator('.gal input').first().setInputFiles([await jpg(11)]); await e.getByText(/전송 안 됨 1건/).waitFor(); need((await pack()).photos.length === 20, '응답을 잃은 요청이 서버에 도착하지 않음'); need(await e.locator('.thumb .again').count() === 1, '보내지 못한 사진에 다시 시도가 없음'); await e.locator('.thumb .again').click(); await e.getByText('모두 저장하고 보냈습니다').waitFor()
    need((await e.evaluate(() => (window as any).lost)) === 2, '다시 보내지 않음'); need((await pack()).photos.length === 20, '응답을 잃은 사진이 두 번 저장되거나 사라짐')
    await e.locator('.icard').first().getByRole('button', { name: '제거' }).last().click(); await e.getByText('모두 저장하고 보냈습니다').waitFor()
    for (let i = 0; i < 20 && (await pack()).photos.length !== 19; i++) await e.waitForTimeout(150)
    need((await pack()).photos.length === 19, '지운 사진이 서버에 남음')
    // 크게 보고 다시 찍으면 새 사진만 남고, 찍을 수 없는 곳은 이유로 대신한다
    const sent = async (f: (p: any) => boolean) => { for (let i = 0; i < 30; i++) { if (f(await pack())) return true; await e.waitForTimeout(150) } return false }
    const left = e.locator('[data-shot=left]'), id0 = (await pack()).photos.find((x: any) => x.item === 'base:left').id; await left.locator('.see').click(); await e.locator('.bigshot').waitFor(); await check(e, 'i5-zoom'); const fit = () => e.locator('.bigshot').evaluate((x: HTMLElement) => x.offsetWidth); const w0 = await fit(); await e.locator('.zoompane button').click(); need(await fit() > w0 * 2, '사진이 확대되지 않음'); await e.locator('.zoompane button').click(); await e.locator('.viewer').getByRole('button', { name: '사진 교체' }).click(); await e.locator('.addsheet').waitFor(); need((await e.locator('.addsheet > *').allInnerTexts()).map((x: string) => x.trim()).join() === '직접 촬영,갤러리에서 선택,취소', '교체 팝업의 선택: ' + await e.locator('.addsheet > *').allInnerTexts()); await check(e, 'i5-sheet'); await e.locator('.addsheet input[type=file]').setInputFiles([await jpg(12)]); await e.locator('dialog').waitFor({ state: 'detached' })
    need(await sent((p) => { const x = p.photos.filter((y: any) => y.item === 'base:left'); return x.length === 1 && x[0].id !== id0 }), '다시 찍은 사진이 바뀌지 않음')
    const trunk = e.locator('[data-shot=trunk]'); await trunk.getByRole('button', { name: '제거' }).click(); await trunk.locator('select').selectOption('locked'); await trunk.getByText('잠겨 있거나').waitFor(); need(await sent((p) => p.inspection.skips.trunk === 'locked' && p.photos.length === 18), '찍지 못한 이유가 전송되지 않음'); need((await e.locator('.ipos b').innerText()) === '19/19', '이유를 적은 곳을 남은 것으로 셈'); await check(e, 'i5-skip', true); for (const [w, l] of [[320, 'vi'], [1280, 'ko']] as const) { await e.evaluate((x: string) => localStorage.setItem('lang', x), l); await e.setViewportSize({ width: w, height: 800 }); await e.reload(); await e.locator('.icard').first().waitFor(); const out = await e.evaluate(() => [...document.querySelectorAll('.iphotos .icard')].filter((c) => [...c.querySelectorAll('*')].some((x) => x.getBoundingClientRect().right > c.getBoundingClientRect().right + 1)).length); need(!out, `${w} ${l}: 사진 칸 ${out}곳에서 내용이 카드 밖으로 나감`); await check(e, 'i5-photos-' + w, true) } await e.setViewportSize({ width: 360, height: 780 }); await e.reload(); await e.locator('.icard').first().waitFor()
  })
  await step('다른 기기로 넘기면 앞의 기기는 막힌다', async () => {
    const d = await open(390); await d.goto(CHECK + '/expert'); await login(d, 'chuyengia2@demo.care'); await d.goto(`${CHECK}/expert/inspect/${id}`)
    await d.getByRole('button', { name: '이 기기에서 이어서 하기' }).waitFor(); await check(d, 'i7-other-device'); await d.getByRole('button', { name: '이 기기에서 이어서 하기' }).click(); await d.locator('.when').first().waitFor()
    await e.goto(`${CHECK}/expert/inspect/${id}`); await e.getByRole('button', { name: '이 기기에서 이어서 하기' }).click(); await e.locator('.when').first().waitFor(); await d.context().close()
    const two = await e.context().newPage(); await two.goto(`${CHECK}/expert/inspect/${id}`); await two.getByText('다른 창에서 이 검수를').waitFor(); await two.close()
  })
  await step('이상 항목을 적고 끝낸 뒤 서명해 발행한다', async () => {
    const left = () => e.locator('.rows .job:has(.left)')
    await e.locator('.job', { hasText: '브레이크' }).click(); const card = e.locator('.icard').first()
    await card.locator('button.defect').click(); await card.getByText('사진을 1장 이상').waitFor(); await card.locator('.chips').first().locator('.chip').first().click(); await card.locator('.spots .link').click(); await card.locator('.spots .chip', { hasText: '오른쪽 앞 타이어' }).click(); await card.locator('input[name=measure]').fill('1.8 mm'); await card.locator('textarea').fill('앞쪽 패드가 거의 닳았습니다'); await card.locator('.two input').first().fill('900000'); await card.locator('.two input').last().fill('1300000')
    await card.locator('.gal input').setInputFiles([await jpg(3)]); await card.locator('.thumb img').waitFor(); await check(e, 'i8-defect'); await look(e, 'items'); await e.goBack()
    await e.locator('.when').first().waitFor()
    while (await left().filter({ hasNotText: '종합 의견' }).count()) { await left().filter({ hasNotText: '종합 의견' }).first().click(); await e.locator('.answers').first().waitFor(); await fill(); await e.goBack(); await e.locator('.when').first().waitFor() }
    await e.getByRole('button', { name: '현장 검수 끝내기' }).click(); await e.locator('dialog .btn').click(); await e.getByText('리포트 발행 기한').waitFor(); await e.getByText(/\d+시간 \d+분 남음/).waitFor(); need((await e.locator('.ifound').innerText()).replace(/\s+/g, ' ') === '이상 1 주의 0 확인 불가 0', '찾은 문제 수가 다름'); await check(e, 'i9-reporting', true)
    await e.locator('.job', { hasText: '종합 의견' }).click(); await look(e, 'opinion'); await e.locator('textarea').fill('제동 부품을 바꾸면 무난하게 탈 수 있는 차입니다. 가격을 협의하세요.'); await e.locator('.dock .btn').click()
    const last = await e.locator('.lastcheck').innerText(); for (const x of ['19곳 중 18곳', '1곳은 이유가', '이상 1개에 모두']) need(last.includes(x), '발행 전 확인에 없음: ' + x)
    await e.getByRole('button', { name: '고객용 3D 쇼룸 미리보기' }).click(); await e.locator('.showroom').waitFor(); await e.getByText('아직 고객에게 보이지 않습니다').waitFor(); need((await e.locator('.showroom').innerText()).includes('갈색') && !await e.locator('.showroom a[href*="/bookings/"], .showroom a[href*="/example"]').count(), '쇼룸 미리보기가 다름'); await check(e, 'i9-room', true); await e.goBack()
    await e.getByRole('button', { name: '고객용 리포트 미리보기' }).click(); await e.locator('.report').waitFor(); await check(e, 'i9-preview', true); await e.goBack()
    const pad = e.locator('.sign svg'); await pad.scrollIntoViewIfNeeded(); const b = (await pad.boundingBox())!
    await e.mouse.move(b.x + 40, b.y + 60); await e.mouse.down(); for (let i = 0; i < 14; i++) await e.mouse.move(b.x + 40 + i * 14, b.y + 60 + (i % 2 ? 25 : -20)); await e.mouse.up()
    await e.locator('.form input[type=checkbox]').check(); await check(e, 'i10-sign', true); await e.locator('form button[type=submit]').click(); await e.locator('dialog .btn').click(); await e.waitForURL(/bookings/); await e.getByRole('link', { name: '리포트 보기' }).waitFor()
    need(await e.evaluate(() => new Promise((ok) => { const r = indexedDB.open('check-field'); r.onsuccess = () => { const g = r.result.transaction('shots').objectStore('shots').count(); g.onsuccess = () => ok(g.result === 0) } })), '발행 뒤에도 사진이 휴대전화에 남음')
    await check(e, 'i11-published', true)
  })
  const c = await open(390, 844, 'ko', 'block'), link = `${CHECK}/bookings/${id}`
  await step('고객: 리포트, 후기, 문제 제기', async () => {
    await c.goto(link); await login(c, 'khach2@demo.care'); await c.getByRole('link', { name: '리포트 보기' }).waitFor(); await check(c, 'r1-booking', true); await c.getByRole('link', { name: '리포트 보기' }).click()
    await c.locator('.report').waitFor(); await c.waitForLoadState('networkidle'); await check(c, 'r2-report', true)
    const text = await c.locator('.report').innerText() + await c.locator('.report').textContent()
    for (const x of ['안전 항목 이상으로', '앞쪽 패드가 거의', '900.000', '확인 범위 내 흔적 미발견', '측정값: 1.8 mm', '위치: 오른쪽 앞 타이어', '트렁크 (잠겨 있거나 열리지 않음)', '품질 보증이 아닙니다', '검토를 받기 전']) need(text.includes(x), '리포트에 없음: ' + x)
    need(!text.includes('무사고'), '무사고라고 단정함'); need(text.includes('전문가 현장 촬영'), '현장 대표 사진 표시가 없음')
    // 같은 검수가 쇼룸에도 나온다: 전문가가 고른 색, 현장 사진, AI가 쓰지 않은 글
    await c.goto(link); await c.getByRole('link', { name: 'AI 3D 쇼룸 보기' }).click(); await c.locator('.showroom').waitFor(); const room = await c.locator('.showroom').innerText()
    for (const x of ['갈색', '자동변속기', '61,500 km', '현장 사진', '구매 참고', '앞쪽 패드가 거의', 'AI가 쓴 글이 아니며']) need(room.includes(x), '쇼룸에 없음: ' + x)
    need(!/AI 분석|예시|AI에게/.test(room.replace('AI가 쓴 글이 아니며', '')), '실제 쇼룸에 예시나 AI 글이 나옴'); await c.waitForLoadState('networkidle'); await check(c, 'r2-showroom', true)
    await c.locator('.founds li button', { hasText: '앞쪽 패드가 거의' }).click(); await c.locator('.spot .files img').first().waitFor(); await c.locator('.spot .icon').click()
    await c.goto(link); await c.getByRole('button', { name: '후기 쓰기' }).click(); await c.locator('.starpick input').nth(4).check(); await c.locator('dialog .chip').first().click(); await c.locator('dialog textarea').fill('꼼꼼하게 봐 주셨습니다'); await c.locator('dialog .check input').check(); await c.locator('dialog input[type=file]').setInputFiles([await jpg(21), await jpg(22)]); await c.locator('dialog .thumb').nth(1).waitFor(); await check(c, 'r3-review'); await c.locator('dialog button[type=submit]').click(); await toast(c)
    // 사진은 눌러 크게 보고, 쓴 후기는 고친다
    await c.locator('.rpics button').nth(1).click(); await c.locator('dialog.viewer .bigshot').waitFor(); need(!await c.locator('dialog.viewer footer').count(), '후기 사진에 지우기 버튼이 보임'); await check(c, 'r3-photo'); await c.locator('dialog.viewer header .icon').click()
    await c.getByRole('button', { name: '후기 수정' }).click(); need(await c.locator('.starpick input').nth(4).isChecked() && await c.locator('dialog .thumb').count() === 2, '쓴 내용이 그대로 나오지 않음'); await c.locator('.starpick input').nth(3).check(); await c.locator('dialog .thumb button').first().click(); await c.locator('dialog textarea').fill('꼼꼼하게 봐 주셨습니다. 추천합니다'); await check(c, 'r3-edit'); await c.locator('dialog button[type=submit]').click(); await toast(c); await c.getByText('추천합니다').waitFor(); await c.getByText('수정됨').waitFor(); need(await c.locator('.rpics button').count() === 1, '뺀 사진이 남음'); await c.getByText('내 후기').scrollIntoViewIfNeeded(); await check(c, 'r3-mine')
    await c.getByRole('button', { name: '리포트에 문제가 있어요' }).click(); await c.locator('dialog textarea').fill('타이어가 리포트와 다릅니다'); await c.locator('dialog button[type=submit]').click(); await c.getByText('타이어가 리포트와 다릅니다').waitFor(); await check(c, 'r4-dispute', true)
    await c.goto(CHECK + '/example'); await c.getByText('실제 차량 검수 결과가 아닙니다').waitFor(); await c.waitForLoadState('networkidle'); await check(c, 'r5-example', true)
    const ex = await c.locator('.report').innerText(); for (const x of ['90.8', '구매 고려', '안전 항목 확인 불가로 B등급 제한', '정상 항목 비율', '88.3%', '총 120개', '예시 이미지', '1.800.000', '2.700.000 ~ 4.200.000', '이상 및 주의 항목', '전체 검수 항목 120개']) need(ex.includes(x), '예시에 없음: ' + x)
    // 할 일의 종류와 문장이 따로 나오고, 위쪽 버튼으로 바로 간다
    need((await c.locator('.tobuy em').allInnerTexts()).join() === '교체 필요,사유 확인,추가 점검,추가 점검', '확인 사항의 종류: ' + await c.locator('.tobuy em').allInnerTexts()); const todo = await c.locator('.tobuy').innerText(); for (const x of ['앞 타이어를 교체하세요.', '왼쪽 앞문 재도장 사유를 판매자에게 확인하세요.', '추가로 점검하세요.', '리프트가 없어']) need(todo.includes(x), '확인 사항에 없음: ' + x)
    need((await c.locator('.tobuy .act-ask .coat').innerText()).replace(/\s+/g, ' ') === '도막 두께 비교 왼쪽 앞문 230 µm 다른 패널 110~130 µm' && await c.locator('.tobuy .coat').count() === 1, '확인 사항에 도막 그래프가 없음'); need(await c.locator('.issue .coat').count() === 1, '항목 상세에 도막 그래프가 없음')
    await c.getByRole('button', { name: '구매 전 확인 사항 4건 보기' }).click(); await c.waitForFunction(() => { const b = document.querySelector('.opinion')!.getBoundingClientRect(); return b.top > 0 && b.top < innerHeight / 2 })
    need(await c.evaluate(() => { const b = (s: string) => document.querySelector(s)!.getBoundingClientRect(); return b('.signed .ink p').right <= b('.signed .ink svg').left }), '서명이 이름 오른쪽에 없음')
    need((await c.locator('.issue:not(.miss) .ptile :is(img, svg)').count()) === 6, '부품 그림이 6개가 아님')
    const first = c.locator('.issue').first(); need((await c.locator('.issue .tag').allInnerTexts()).join() === Array(6).fill('주의').join(), '예시의 주의 항목이 6개가 아님'); need(!(await first.locator('.inside').isVisible()), '처음부터 펼쳐짐'); await first.locator('summary').click(); await first.locator('.inside').waitFor(); await c.locator('.groups summary').nth(2).click(); need((await c.locator('.groups [open] .ritem').count()) === 15, '분류를 펼쳐도 15개가 아님'); await check(c, 'r6-example-open', true)
  })
  await step('전문가 답변, 관리자 결정, 새 판', async () => {
    await e.goto(CHECK + '/expert/bookings/' + id); await e.getByRole('button', { name: '답변 남기기' }).click(); await e.locator('dialog textarea').fill('다시 확인하겠습니다'); await e.locator('dialog button[type=submit]').click(); await toast(e); await check(e, 'i12-dispute', true)
    // 답한 뒤에는 빨간 할 일이 사라지고 고객의 확인을 기다린다
    await e.goto(CHECK + '/expert/?tab=work'); await e.getByText('답변을 마친 문의').waitFor(); need(await e.locator('.bcard .es-work', { hasText: '고객 확인 중' }).count() === 1, '답한 문의가 확인 중으로 보이지 않음'); await check(e, 'i13-waiting', true); await e.goto(CHECK + '/expert/working'); await e.locator('.bcard', { hasText: '고객 확인 중' }).waitFor(); await check(e, 'i14-waiting', true); await e.goto(CHECK + '/expert/bookings/' + id)
    await c.goto(CHECK + '/bookings'); await c.locator('.mact.answer', { hasText: '답변 확인하기' }).click(); need(new URL(c.url()).pathname === new URL(link).pathname, '답변 확인하기가 다른 곳으로 감'); await c.getByRole('button', { name: '해결됐어요' }).waitFor(); await check(c, 'r7-answer', true)
    await c.getByRole('button', { name: '아직 해결 안 됐어요' }).click(); await c.locator('dialog textarea').fill('타이어 사진이 없습니다'); await check(c, 'r8-unsolved'); await c.locator('dialog button[type=submit]').click(); await toast(c); await c.getByText('모비로가 내용을 확인하고').waitFor()
    const a = await open(1280, 860, 'ko', 'block'); await a.goto(CARE + '/admin/'); await login(a, 'admin@demo.care'); await a.goto(CARE + '/admin/check'); await a.locator('.todo').first().waitFor(); await check(a, 'm1-todo')
    await a.locator('.todo a', { hasText: '문제 제기' }).click(); await a.locator('.xbcard', { hasText: 'K-DEMO6' }).click(); await a.getByText('타이어가 리포트와').waitFor(); await a.getByText('타이어 사진이 없습니다').waitFor(); await check(a, 'm2-dispute', true)
    await a.getByLabel(/결정/).first().selectOption('revise'); await a.getByLabel(/설명/).fill('타이어 항목을 고쳐 주세요'); await a.getByRole('button', { name: '결정 저장' }).click(); await toast(a)
    await a.goto(CARE + '/admin/check/reviews'); await a.getByText('꼼꼼하게 봐').waitFor(); await check(a, 'm3-reviews')
    await a.getByRole('button', { name: '후기 등록' }).click(); const f = a.locator('dialog'); await f.getByLabel(/고객 이름/).fill('Trần Thị Hoa'); await f.getByLabel(/제조사/).selectOption('Mazda'); await f.getByLabel(/차종/).fill('CX-5'); await f.getByLabel(/연식/).fill('2020'); await f.locator('textarea').fill('잘로로 받은 후기입니다'); await f.locator('input[type=file]').setInputFiles(await jpg(23)); await f.locator('.thumb').waitFor(); need(await f.getByLabel(/별점/).inputValue() === '', '별점이 미리 골라져 있음'); await f.getByLabel(/별점/).selectOption({ label: '별 5개' }); await f.getByLabel(/후기를 받은 곳/).selectOption({ label: '잘로' }); await check(a, 'm3-add'); await f.locator('button[type=submit]').click(); need(await f.locator('textarea').count() === 1, '동의 확인 없이 등록됨')
    await f.locator('.check input').check(); await f.locator('button[type=submit]').click(); await toast(a); await a.getByText('잘로로 받은 후기입니다').waitFor(); await a.locator('.bymobiro').waitFor(); await check(a, 'm3-added')
    await a.locator('li', { hasText: '잘로로 받은' }).getByRole('button', { name: '수정' }).click(); await f.locator('textarea').fill('잘로로 받은 후기를 고쳤습니다'); await f.locator('button[type=submit]').click(); await toast(a); await a.getByText('고쳤습니다').waitFor()
    await c.goto(CHECK + '/reviews'); await c.getByText('고객에게 받아 모비로가 등록한 후기').waitFor(); await c.locator('.rpics img').waitFor(); await check(c, 'r9-reviews'); await c.goto(CHECK + '/'); await c.locator('.rhome .rmini img').waitFor(); await c.locator('.heardhome').scrollIntoViewIfNeeded(); await c.waitForTimeout(400); await check(c, 'r9-home')
    await a.goto(CARE + '/admin/check/checklist'); await a.getByText('정비사 검토 전').first().waitFor(); await check(a, 'm4-checklist')
    await a.getByRole('button', { name: '고친 판 만들기' }).click(); await a.locator('.editor summary').first().click(); await a.locator('.editor input').first().fill('서류와 이력'); await a.getByRole('button', { name: '초안 저장' }).click(); await toast(a); await check(a, 'm5-editor')
    await a.goto(CARE + '/admin/check/settings'); await a.getByText('사진 용량').waitFor(); await check(a, 'm6-settings', true)
    await a.setViewportSize({ width: 390, height: 844 }); for (const u of ['reviews', 'checklist', 'settings']) { await a.goto(`${CARE}/admin/check/${u}`); await a.locator('h1').waitFor(); await check(a, 'm7-' + u) }
    await e.reload(); await e.getByText('타이어 항목을 고쳐 주세요').first().waitFor(); await e.getByRole('button', { name: '리포트 고치기' }).click(); await e.locator('.job', { hasText: '타이어' }).first().click(); await e.locator('.icard').first().locator('button.caution').click(); await e.locator('.icard').first().locator('.chip').first().click()
    await e.goBack(); const pad = e.locator('.sign svg'); await pad.scrollIntoViewIfNeeded(); const b = (await pad.boundingBox())!
    await e.mouse.move(b.x + 40, b.y + 60); await e.mouse.down(); for (let i = 0; i < 14; i++) await e.mouse.move(b.x + 40 + i * 14, b.y + 60 + (i % 2 ? 25 : -20)); await e.mouse.up()
    await e.locator('.form textarea').fill('타이어 상태를 다시 확인했습니다'); await e.locator('.form input[type=checkbox]').check(); await e.locator('form button[type=submit]').click(); await e.locator('dialog .btn').click(); await e.waitForURL(/bookings/)
    await c.goto(link + '/report'); await c.getByText('2판으로 고쳤습니다').waitFor(); await c.getByText('바뀜').first().waitFor(); await check(c, 'r6-edition', true); await c.locator('.signed select').selectOption('1'); await c.getByText('2판으로 고쳤습니다').waitFor({ state: 'detached' })
    await a.context().close()
    // 고객이 해결됐다고 하면 바로 끝난다. 문제 제기는 한 번뿐이라 같은 예약을 답한 때로 되돌려 본다
    const bid = new URL(link).pathname.split('/').pop()
    await q(`UPDATE check_disputes SET outcome=NULL,resolved_at=NULL,unsolved_at=NULL,replied_at=now() WHERE booking_id=$1`, [bid]); await q(`UPDATE check_bookings SET status='disputed' WHERE id=$1`, [bid])
    await c.goto(link); await c.getByRole('button', { name: '해결됐어요' }).click(); await check(c, 'r9-solved'); await c.getByRole('button', { name: '해결로 끝내기' }).click(); await toast(c); await c.getByText('고객이 해결됐다고 확인함').waitFor(); await check(c, 'r10-solved', true)
    await e.goto(CHECK + '/expert/working?tab=done'); await e.locator('.ecard', { hasText: 'Vios' }).first().waitFor()
  })
  await step('두 언어와 화면 크기', async () => {
    const [cs, es] = [await c.context().storageState(), await e.context().storageState()], B = new URL(link).pathname
    await Promise.all(([[320, 'vi'], [390, 'vi'], [768, 'ko'], [1280, 'ko']] as const).map(async ([w, lang]) => {
      for (const [who, state, urls] of [['c', cs, ['/', '/experts', B, B + '/report', '/example']], ['e', es, ['/expert', '/expert' + B, `/expert${B}/report`]]] as const) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, storageState: state, serviceWorkers: 'block' })
        await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
        const p = await ctx.newPage(); p.on('pageerror', (x: Error) => problems.push('JS 오류: ' + x.message))
        for (const [i, u] of urls.entries()) { await p.goto(CHECK + u); await p.locator('main, .report').first().waitFor(); await p.waitForLoadState('networkidle'); await check(p, `w-${w}-${who}${i}`, true) }
        await ctx.close()
      }
    }))
  })
} catch (x) { problems.push('중단: ' + (x as Error).message.slice(0, 700)); await e.screenshot({ path: `${OUT}/fail-inspect.png` }) }
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
