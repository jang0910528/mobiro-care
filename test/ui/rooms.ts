// 관리자 AI 3D 쇼룸: 목록과 미리보기, GLB 올려 맞추고 켜기, 예시 바꾸기, 통계
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots'
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const open = async (width: number, lang = 'ko') => {
  const c = await b.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await c.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const p = await c.newPage(); p.setDefaultTimeout(30_000); p.on('dialog', (d: any) => d.accept()); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); p.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 200))); return p
}
const check = async (p: any, name: string) => { const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); need(w <= 0, `${name}: 가로 스크롤 ${w}`); need(!/\b(sa|sr|cr|f|err|ckst|csa)\.[a-z_0-9]+\b/.test(await p.evaluate(() => document.body.innerText)), name + ': 번역 누락'); await p.screenshot({ path: `${OUT}/rooms-${name}.png`, fullPage: name.startsWith('full') }) }
const run = async (n: string, f: () => Promise<void>) => { try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 400)) } console.log('✔', n) }
const a = await open(1360), at = (tab = '') => a.goto(CHECK + '/admin/check/showrooms' + (tab && '?tab=' + tab)).then(() => a.locator('h1').waitFor())
const toast = () => a.locator('.toast').last().waitFor()

await run('손님이 체험하면 통계에 잡힌다', async () => {
  const g = await open(390), shown = g.waitForRequest((r: any) => r.url().endsWith('/showroom-events') && r.postData()?.includes('"home"')).catch(() => need(0, '배너 노출이 기록되지 않음')).catch(() => {}); await g.goto(CHECK + '/'); await g.locator('.try3d').scrollIntoViewIfNeeded(); await shown
  await g.locator('.try3d').click(); await g.locator('.showcar[data-state=ready]').waitFor(); await g.locator('.mark3d[aria-label^="왼쪽 앞 타이어,"]').click(); await g.locator('.spot').waitFor(); await g.keyboard.press('Escape'); await g.locator('.views button', { hasText: '결함만 보기' }).click(); await g.waitForTimeout(1200); await g.goto(CHECK + '/guide'); await g.waitForTimeout(400)
})
await run('목록과 고객 화면 미리보기', async () => {
  await a.goto(CHECK + '/admin'); await a.locator('input[type=email]').fill('admin@demo.care'); await a.locator('input[type=password]').fill(process.env.DEMO_PASSWORD!); await a.locator('form button[type=submit]').click(); await a.locator('.adm').waitFor()
  await a.goto(CHECK + '/admin/check'); await a.locator('.gitems a', { hasText: 'AI 3D 쇼룸' }).click(); await a.locator('.grid tbody tr').first().waitFor(); await check(a, 'list')
  await a.locator('.grid tbody .link', { hasText: '보기' }).first().click(); const s = a.locator('dialog.sheet').first(); await s.locator('.info').waitFor(); need(/항목 연결됨/.test(await s.innerText()) && /기본 세단/.test(await s.innerText()), '쇼룸 상세가 다름'); await check(a, 'one')
  await s.getByRole('button', { name: '고객 화면 미리보기' }).click(); await a.locator('.sapreview .showcar[data-state=ready]').waitFor(); need(await a.locator('.sapreview .counts button').count() === 5, '미리보기 결과가 없음'); need(!(await a.locator('.sapreview a').count()) || !(await a.locator('.sapreview a[href*="/bookings/"]').count()), '미리보기에 고객 길이 있음'); await check(a, 'preview')
})
let model = ''
await run('GLB를 올려 맞추고 켠다', async () => {
  await at('models'); await a.locator('input[data-glb]').setInputFiles({ name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('no') }); await a.locator('.toast', { hasText: 'GLB 파일이 아니거나' }).waitFor()
  await a.locator('input[data-glb]').setInputFiles('web/src/check/showroom/sedan.glb'); await a.waitForURL(/\/model\//); model = a.url().split('/').pop()!; await a.locator('.sastage[data-state=ready]').waitFor()
  await a.getByRole('button', { name: '이름으로 자동 연결' }).click(); await toast(); await a.locator('.sastage[data-state=ready]').waitFor(); need(await a.getByLabel('보닛', { exact: true }).inputValue() === 'hood', '보닛이 자동으로 연결되지 않음')
  await a.getByLabel('보닛', { exact: true }).selectOption('hood'); const hood = a.locator('.salinks li', { has: a.getByRole('button', { name: '보닛', exact: true }) }); await hood.getByLabel('열 수 있음').check(); await a.getByLabel('차 색이 바뀔 재질').selectOption('paint'); await a.locator('.sastage[data-state=ready]').waitFor()
  await hood.getByRole('button', { name: '표시 자리 찍기' }).click(); await a.waitForTimeout(1500); const box = (await a.locator('.sastage canvas').boundingBox())!; await a.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await hood.getByRole('button', { name: '자리 다시 찍기' }).waitFor(); await a.locator('.sastage[data-state=ready]').waitFor(); await a.waitForTimeout(800); await check(a, 'full-model')
  await a.getByLabel('모델 이름').fill('시험 Tucson'); await a.getByLabel('적용 차종').selectOption('Hyundai|Tucson'); await a.getByRole('button', { name: '저장' }).click(); await toast(); await a.locator('.note.warn', { hasText: '이용 허락 미입력' }).waitFor()
  await a.getByLabel('이용 허락 이름').fill('MOBIRO'); await a.getByLabel(/상업적으로 쓸 수 있음/).check(); await a.getByRole('button', { name: '저장' }).click(); await a.locator('.note.warn').waitFor({ state: 'detached' }); await a.getByRole('button', { name: '사용 시작' }).click(); await a.getByRole('button', { name: '새 버전 만들기' }).waitFor(); need(await a.getByLabel('보닛', { exact: true }).isDisabled(), '켠 모델을 고칠 수 있음')
})
/** 그림이 든 상자. 앞이 z축을 보고 단위도 다르다 */
const crate = () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'), P: number[] = [], I: number[] = []
  for (let i = 0; i < 8; i++) P.push(i & 1 ? 90 : -90, i & 2 ? 150 : 0, i & 4 ? 220 : -220); I.push(0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5)
  const pos = Buffer.from(new Float32Array(P).buffer), uv = Buffer.from(new Float32Array(16).fill(.5).buffer), idx = Buffer.from(new Uint16Array(I).buffer), bin = Buffer.concat([pos, uv, idx, png, Buffer.alloc((4 - (png.length % 4)) % 4)]), o = [0, 96, 160, 232]
  let t = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'Body', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }], materials: [{ name: 'skin', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }], images: [{ bufferView: 3, mimeType: 'image/png' }], buffers: [{ byteLength: bin.length }],
    bufferViews: [96, 64, 72, png.length].map((byteLength, i) => ({ buffer: 0, byteOffset: o[i], byteLength })), accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-90, 0, -220], max: [90, 150, 220] }, { bufferView: 1, componentType: 5126, count: 8, type: 'VEC2' }, { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' }] }); while (t.length % 4) t += ' '
  const h = Buffer.alloc(20), c = Buffer.alloc(8); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + t.length + bin.length, 8); h.writeUInt32LE(t.length, 12); h.writeUInt32LE(0x4e4f534a, 16); c.writeUInt32LE(bin.length, 0); c.writeUInt32LE(0x004e4942, 4); return Buffer.concat([h, Buffer.from(t), c, bin])
}
await run('그림이 들었거나 방향과 단위가 다른 파일', async () => {
  await at('models'); await a.locator('input[data-glb]').setInputFiles({ name: 'crate.glb', mimeType: 'model/gltf-binary', buffer: crate() }); await a.waitForURL(/\/model\//); await a.locator('.sastage[data-state=ready]').waitFor()
  await a.getByRole('button', { name: '90°', exact: true }).click(); await a.locator('text=길이 4.40m, 너비 1.80m, 높이 1.50m').waitFor(); await a.waitForTimeout(500); await check(a, 'crate'); await a.getByRole('button', { name: '삭제' }).click(); await a.waitForURL(/tab=models/)
})
await run('예시를 바꾸면 체험 화면이 바뀌고 되돌린다', async () => {
  await at('example'); await a.locator('main form select').first().selectOption('Hyundai|Tucson'); await a.getByRole('button', { name: '저장' }).first().click(); await a.locator('h2', { hasText: 'Hyundai Tucson' }).waitFor(); await check(a, 'full-example')
  await a.locator('.grid tbody tr').first().getByRole('button', { name: '수정' }).click(); await a.locator('dialog textarea').nth(1).fill('시험 설명'); await a.locator('dialog form button[type=submit]').click(); await a.locator('.grid td', { hasText: '시험 설명' }).waitFor()
  const g = await open(390); await g.goto(CHECK + '/showroom'); await g.locator('.showcar[data-state=ready]').waitFor(); const text = await g.locator('.showroom').innerText(); need(text.includes('Hyundai Tucson') && text.includes('Hyundai Tucson 3D 모델'), '체험 화면이 바뀌지 않음')
  await g.locator('.views button', { hasText: '엔진룸' }).click(); await g.waitForTimeout(1500); await check(g, 'custom')
  await a.getByRole('button', { name: '처음 예시로 되돌리기' }).click(); await a.locator('h2', { hasText: 'Toyota Vios' }).waitFor()
})
await run('통계', async () => { await at('stats'); await a.locator('.sastats').waitFor(); const x = (await a.locator('.sastats').innerText()).replace(/\s+/g, ' '); need(/체험 클릭률 \d/.test(x) && /결함만 보기 사용률 \d/.test(x), '통계가 비었음: ' + x); need((await a.locator('main').innerText()).includes('왼쪽 앞 타이어'), '누른 부위가 없음'); await check(a, 'full-stats') })
await run('휴대폰과 베트남어', async () => { for (const w of [390, 320]) { await a.setViewportSize({ width: w, height: 844 }); for (const t of ['', 'models', 'example', 'stats']) { await at(t); await a.locator('main .grid, main .sastats, main .state').first().waitFor(); await check(a, `${w}-${t || 'list'}`) } await a.goto(CHECK + '/admin/check/showrooms/model/' + model); await a.locator('.sastage[data-state=ready]').waitFor(); await check(a, `${w}-model`) }
  await a.evaluate(() => localStorage.setItem('lang', 'vi')); const v = await a.context().newPage(); await v.addInitScript(() => localStorage.setItem('lang', 'vi')); for (const t of ['models', 'stats']) { await v.goto(CHECK + '/admin/check/showrooms?tab=' + t); await v.locator('main .grid').first().waitFor(); need(!/[가-힣]/.test((await v.locator('main').innerText()).replace(/시험 Tucson/g, '')), t + ': 베트남어 화면에 한국어가 섞임') } })
console.log(problems.length ? '문제:\n' + problems.join('\n') : '문제 없음'); await b.close(); process.exit(problems.length ? 1 : 0)
