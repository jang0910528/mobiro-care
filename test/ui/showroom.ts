// AI 3D 쇼룸: 비회원이 예시 차를 돌려 보고, 부위와 결과와 AI 답변이 서로 이어지는지 보는 시험
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000'
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const gl = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), flat = await chromium.launch({ args: ['--disable-gpu', '--disable-3d-apis'] })
const run = async (n: string, f: () => Promise<void>) => { try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 300)) } console.log('✔', n) }
const open = async (b: any, width: number, lang: string, path = '/showroom') => {
  const c = await b.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await c.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const p = await c.newPage(); p.setDefaultTimeout(30_000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.goto(CHECK + path); return p
}
const ready = (p: any) => p.locator('.showcar[data-state=ready]').waitFor()
const where = (p: any, name: string) => p.locator(`.mark3d[aria-label^="${name},"]`).evaluate((e: HTMLElement) => e.style.transform)
const moved = async (p: any, name: string, go: () => Promise<unknown>) => { const a = await where(p, name); await go(); await p.waitForFunction(([n, a]: string[]) => (document.querySelector(`.mark3d[aria-label^="${n},"]`) as HTMLElement)?.style.transform !== a, [name, a]); await p.waitForTimeout(300) }
const wide = (p: any) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth)

await run('홈에서 비회원이 연다', async () => {
  const p = await open(gl, 390, 'ko', '/'); await p.locator('.try3d').waitFor(); need(await p.locator('.quick a').first().innerText().then((x: string) => x.includes('NEW') && x.includes('AI 3D 쇼룸')), '바로가기에 쇼룸이 없음')
  need(await p.evaluate(() => !performance.getEntriesByType('resource').some((r) => /\.glb|stage-/.test(r.name))), '홈에서 3D를 미리 받음')
  await p.locator('.try3d').click(); await ready(p); need(p.url().endsWith('/showroom'), '배너가 쇼룸으로 가지 않음')
})
await Promise.all([run('휴대폰: 돌리기, 부위, 목록, 상담', async () => {
  const p = await open(gl, 390, 'ko'); await ready(p)
  need((await p.locator('.scorebox').innerText()).replace(/\s+/g, ' ').includes('90.8'), '점수가 다름'); need((await p.locator('.counts b').allInnerTexts()).join() === '106,5,1,0,3', '항목 수가 다름: ' + await p.locator('.counts b').allInnerTexts())
  need((await p.locator('.showroom').innerText()).includes('세단 공통 3D 모델'), '모델 구분이 없음')
  const box = (await p.locator('.showcar canvas').boundingBox())!
  await moved(p, '왼쪽 앞 타이어', async () => { await p.mouse.move(box.x + 120, box.y + 60); await p.mouse.down(); await p.mouse.move(box.x + 220, box.y + 62, { steps: 5 }); await p.mouse.up() }); need(await p.locator('.spot').count() === 0, '돌렸는데 부위가 열림')
  await moved(p, '왼쪽 앞 타이어', () => p.getByRole('button', { name: '확대', exact: true }).click()); await moved(p, '왼쪽 앞 타이어', () => p.getByRole('button', { name: '처음 화면' }).click())
  await p.locator('.mark3d[aria-label="왼쪽 앞 타이어, 수리 필요"]').click(); let s = await p.locator('.spot').innerText(); need(/왼쪽 앞 타이어/.test(s) && /2\.5mm/.test(s) && /1\.800\.000/.test(s), '타이어 결과가 다름: ' + s); need(await wide(p) <= 0, '가로로 넘침')
  await p.keyboard.press('Escape'); need(await p.locator('.spot').count() === 0, 'Esc로 닫히지 않음')
  await p.getByRole('switch', { name: '결함만 보기' }).click(); need((await p.locator('.mark3d').count()) === 7, '결함만 보기의 표시 수가 다름: ' + await p.locator('.mark3d').count())
  await p.locator('.counts button.unknown').click(); need(/바닥 패널/.test(await p.locator('.founds').innerText()) && await p.locator('.mark3d').count() === 1, '미확인으로 거르지 못함'); await p.locator('.counts button.unknown').click()
  await p.locator('.founds li button', { hasText: '오른쪽 펜더' }).click(); await p.locator('.spot h2', { hasText: '오른쪽 뒷문' }).waitFor(); need((await p.locator('.showcar').boundingBox())!.y < 200, '차가 보이는 곳으로 가지 않음')
  await p.locator('.spot .btn').click(); await p.locator('.reply', { hasText: '6cm' }).waitFor(); await p.locator('.asks button', { hasText: '가장 문제가' }).click(); await p.locator('.reply').nth(1).locator('.jump button', { hasText: '왼쪽 앞문' }).click(); await p.locator('.spot h2', { hasText: '왼쪽 앞문' }).waitFor()
  await p.locator('.spot .icon').click(); await p.getByRole('button', { name: '전체 화면' }).click(); need((await p.locator('.showcar').boundingBox())!.height === 844, '전체 화면이 아님'); await p.keyboard.press('Escape'); need((await p.locator('.showcar').boundingBox())!.height < 600, '전체 화면이 닫히지 않음')
  // 화면이 창보다 커지거나 안쪽이 밀리지 않고, 어느 표시를 눌러도 차가 잘리지 않는다
  const loose = await p.evaluate(() => [...document.querySelectorAll('.showcar button, .showcar label, .showcar canvas, .views button, .see2 *')].filter((e) => !/^(pan-y|pan-x pan-y)$/.test(getComputedStyle(e).touchAction)).length); need(!loose, '두 번 누르면 화면이 커지는 단추: ' + loose)
  for (const name of ['왼쪽 앞문', '앞유리', '앞 범퍼', '오른쪽 뒷문', '차량 하부']) {
    await p.locator(`.mark3d[aria-label^="${name},"]`).evaluate((e: HTMLElement) => { e.focus(); e.click() }); await p.locator('.spot h2', { hasText: name }).waitFor(); await p.waitForTimeout(400)
    need(await p.evaluate(() => [...document.querySelectorAll('.showcar, .canvas, .pins, main, .showroom')].every((e) => !e.scrollLeft && !e.scrollTop) && !scrollX), name + ': 안쪽이 밀림'); need(!await p.locator('.mark3d[data-out]').count(), name + ': 차가 화면 밖으로 나감'); need(await wide(p) <= 0, name + ': 가로로 넘침')
    const car = (await p.locator('.showcar').boundingBox())!, s2 = (await p.locator('.spot').boundingBox())!; need(car.y >= 0 && s2.y - car.y > 200, `${name}: 결과가 차를 가림 ${car.y} ${s2.y}`); await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/sr-pin-${name.replace(/\s/g, '')}.png` })
  }
  await p.keyboard.press('Escape')
  // 도막: 의견, 그래프, 접힌 정상 항목, 늘 보이는 질문 단추
  await p.locator('.mark3d[aria-label^="왼쪽 앞문,"]').click(); const door = await p.locator('.spot').innerText(); need(['재도장 흔적이 의심됩니다', '왼쪽 앞문의 도막이 다른 패널보다 두껍습니다.', '판매자에게 확인', '도막 두께 비교', '230 µm', '110~130 µm', '정상 항목 2개'].every((x) => door.includes(x)), '앞문 결과가 다름: ' + door)
  const bars = await p.locator('.coatbar').evaluateAll((e: HTMLElement[]) => e.map((x) => (x.firstElementChild as HTMLElement).offsetWidth / x.offsetWidth)); need(bars.length === 2 && Math.abs(bars[0]! / bars[1]! - 230 / 130) < .05, '막대의 비율이 값과 다름: ' + bars)
  need(await p.locator('.fines').evaluate((e: HTMLDetailsElement) => !e.open) && await p.locator('.opin').count() === 1, '정상 항목이 접혀 있지 않음'); await p.locator('.fines summary').click(); need(await p.locator('.fines').evaluate((e: HTMLDetailsElement) => e.open), '정상 항목이 펼쳐지지 않음')
  const askAt = (await p.locator('.spot > .btn').boundingBox())!; need(askAt.y + askAt.height <= 844 && askAt.y > 740, '질문 단추가 맨 아래에 있지 않음'); await p.locator('.mark3d[aria-pressed=true]').waitFor(); need(await p.locator('.mark3d:visible').count() === 1, '고른 부위 말고 다른 표시가 보임')
  await p.locator('.spot header .icon').click(); need(await p.locator('.mark3d:visible').count() > 4 && !await p.locator('.picked').count(), '닫은 뒤 표시가 돌아오지 않음')
  await p.getByRole('button', { name: '실제 사진 보기' }).click(); await p.locator('.still img').waitFor(); need(await p.evaluate(() => { const i = document.querySelector<HTMLElement>('.still img')!, a = i.getBoundingClientRect(), b = document.querySelector('.still figcaption')!.getBoundingClientRect(), c = document.querySelector('.showcar')!.getBoundingClientRect(); return getComputedStyle(i).objectFit === 'contain' && a.bottom <= b.top + 1 && b.bottom <= c.bottom + 1 && a.width <= c.width }), '사진이 잘리거나 글과 겹침'); need(!await p.locator('.legend, .kind').count(), '사진인데 3D 안내가 보임'); await p.screenshot({ path: `${process.env.SHOTS || 'test/ui/shots'}/still.png` }); await p.getByRole('button', { name: '3D로 보기' }).click(); await p.locator('.mark3d').first().waitFor(); await p.locator('.see2 a.btn[href="/example"]').click(); await p.locator('.report').waitFor(); need((await p.locator('.report').innerText()).includes('90.8'), '리포트와 점수가 다름')
}), run('PC: 결과는 차 오른쪽, 베트남어', async () => {
  const p = await open(gl, 1440, 'vi'); await ready(p); const car = (await p.locator('.showcar').boundingBox())!, side = (await p.locator('.counts').boundingBox())!; need(side.x > car.x + car.width, '두 줄로 나뉘지 않음')
  await p.locator('.views button', { hasText: 'Khoang động cơ' }).click(); await p.locator('.mark3d[aria-label="Động cơ, Tốt"]').click(); const d = (await p.locator('.spot').boundingBox())!; need(d.x > car.x && d.x + d.width <= car.x + car.width && d.y >= 0, '상세가 차 안에 있지 않음'); need(await wide(p) <= 0, '가로로 넘침')
  need(!/[가-힣]/.test(await p.locator('.showroom').innerText()), '베트남어 화면에 한국어가 섞임')
}), run('좁은 화면과 언어별 넘침', async () => { for (const [w, l] of [[320, 'vi'], [360, 'ko'], [768, 'vi']] as const) { const p = await open(gl, w, l); await ready(p); need(await wide(p) <= 0, `${w} ${l} 가로로 넘침`); const cut = await p.evaluate(() => [...document.querySelectorAll('.showroom :is(button, h2, h3, dd, p)')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && !e.closest('.canvas, .sr')).map((e) => (e as HTMLElement).innerText.slice(0, 30))); need(!cut.length, `${w} ${l} 글자가 잘림: ${cut}`); const a = (await p.locator('.under3d').boundingBox())!, k = (await p.locator('.showcar').boundingBox())!; need(a.x >= k.x && a.x + a.width <= k.x + k.width && await p.evaluate(() => { const e = document.querySelector('.under3d')!; return e.scrollWidth <= e.clientWidth }), `${w} ${l} 아래 단추가 넘침`); await p.locator('.mark3d.caution').nth(1).evaluate((e: HTMLElement) => e.click()); await p.locator('.coatbar').nth(1).waitFor(); const z = await p.locator('.coatbar').evaluateAll((e: HTMLElement[]) => e.map((x) => x.offsetWidth)); need(z[0] === z[1] && z[0]! > 80, `${w} ${l} 막대의 바탕 길이가 다름: ${z}`); await p.keyboard.press('Escape'); await p.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/sr-${w}-${l}.png`, fullPage: true }); await p.close() } }),
run('3D를 못 여는 기기와 모델을 못 받은 때', async () => {
  for (const cut of [false, true]) { const p = await open(cut ? gl : flat, 390, 'ko', '/legal'); if (cut) await p.route('**/*.glb', (r: any) => r.abort()); await p.goto(CHECK + '/showroom'); await p.locator('.showcar[data-state=failed] .still img').waitFor(); await p.locator('.founds li button').first().click(); await p.locator('.spot h2', { hasText: '왼쪽 앞 타이어' }).waitFor() }
})])
// 실제 예약: 데모 서버에서만. 고객이 내 예약에서 열고, 다른 고객에게는 열리지 않는다
if (process.env.DEMO_PASSWORD) await run('실제 예약의 쇼룸', async () => {
  const into = async (p: any, email: string) => need(await p.evaluate(async ([email, password]: string[]) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).ok, [email, process.env.DEMO_PASSWORD!]), email + ' 로그인 실패')
  let url = ''
  for (const [w, l] of [[390, 'ko'], [1440, 'vi'], [320, 'vi']] as const) {
    const p = await open(gl, w, l, '/legal'); await into(p, 'khach2@demo.care'); await p.goto(CHECK + '/bookings'); await p.locator('.mcard .mact.report').first().waitFor(); need(await wide(p) <= 0, `${w} ${l} 내 예약이 가로로 넘침`)
    await p.locator('.mcard .mact.report').first().click(); await ready(p); url = p.url(); need(await wide(p) <= 0, `${w} ${l} 쇼룸이 가로로 넘침`)
    need(await p.locator('.carshots img').count() === 19 && await p.locator('.chat .askbar').count() === 1 && !await p.locator('.paints, .htag').count(), `${w} ${l} 사진이나 상담이 없거나 예시의 것이 보임`)
    await p.locator('.founds li button').last().click(); await p.locator('.spot .files img').first().waitFor(); need(await wide(p) <= 0, `${w} ${l} 상세가 가로로 넘침`)
    let seen = 0; for (const b of await p.locator('.founds li button').all()) { await p.keyboard.press('Escape'); await b.evaluate((x: HTMLElement) => x.click()); await p.locator('.spot h2').waitFor(); if (await p.locator('.wholepics img').count()) { seen++; await p.locator('.wholepics').scrollIntoViewIfNeeded(); await p.waitForTimeout(500); await p.screenshot({ path: `${process.env.SHOTS || 'test/ui/shots'}/whole-${w}-${l}.png` }) } } need(seen, `${w} ${l} 부위에 그 부위가 나온 사진이 없음`); need(await wide(p) <= 0, `${w} ${l} 부위 사진이 가로로 넘침`)
    if (l === 'ko') { await p.keyboard.press('Escape'); await p.getByRole('button', { name: '실제 사진 보기' }).click(); await p.waitForFunction(() => document.querySelector<HTMLImageElement>('.still img')!.naturalWidth > 0); await p.getByRole('button', { name: '3D로 보기' }).click(); need((await p.locator('.kind').innerText()).includes('은색으로'), '색을 모른다고 알리지 않음') }
  }
  const p = await open(gl, 390, 'ko', '/legal'); await into(p, 'khach@demo.care'); await p.goto(url); await p.locator('main .state').waitFor(); need(!await p.locator('.showroom').count(), '다른 고객의 쇼룸이 열림')
})
await gl.close(); await flat.close()
if (problems.length) { console.log('문제:\n' + problems.join('\n')); process.exit(1) } console.log('문제 없음')
