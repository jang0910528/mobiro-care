// 실제 쇼룸의 AI 분석과 AI 상담, 관리자의 사용 현황. 서버에 OPENAI_*를 test/fake-ai.ts 주소로 넣어야 한다
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', password = process.env.DEMO_PASSWORD!
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const call = (p: any, method: string, path: string, body?: unknown) => p.evaluate(async ([m, u, x]: any) => { const r = await fetch('/api' + u, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, ...(x && { body: JSON.stringify(x) }) }); return { ok: r.ok, json: await r.json().catch(() => null) } }, [method, path, body])
const open = async (email: string, width: number, lang = 'ko') => {
  const c = await b.newContext({ viewport: { width, height: 860 }, reducedMotion: 'reduce', serviceWorkers: 'block' }); await c.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const p = await c.newPage(); p.setDefaultTimeout(20_000); p.on('dialog', (d: any) => d.accept()); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); p.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 200)))
  await p.goto(CHECK + '/guide'); need((await call(p, 'POST', '/auth/login', { email, password })).ok, email + ' 로그인'); return p
}
const check = async (p: any, name: string, at?: string) => {
  const w = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); need(w <= 0, `${name}: 가로 스크롤 ${w}`)
  need(!/\b(sa|sr|cr|cai|cka|err|f)\.[a-z_0-9]+\b|\{\w+\}|undefined|NaN/.test(await p.evaluate(() => document.body.innerText)), name + ': 번역 누락')
  if (at) await p.locator(at).first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${OUT}/ai-${name}.png` })
}
const run = async (n: string, f: () => Promise<void>) => { try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 400)) } console.log('✔', n) }
const c = await open('khach2@demo.care', 390); let id = ''
for (const x of (await call(c, 'GET', '/check/bookings')).json) if (!id && (await call(c, 'GET', `/check/bookings/${x.id}/showroom`)).ok) id = x.id
need(id, '리포트가 있는 예약이 없음'); const ROOM = `${CHECK}/bookings/${id}/showroom`

await run('처음 열면 만들고, 전문가 의견과 나누어 보인다', async () => {
  await c.goto(ROOM); await c.locator('.showroom .prosay').waitFor(); const text = await c.locator('.showroom').innerText()
  for (const x of ['MOBIRO AI 분석', '전문가의 검수 기록을 읽고 AI가 쓴 글', '구매 전 확인 사항', 'AI 차량 상담', '20번 더']) need(text.includes(x), '쇼룸에 없음: ' + x)
  need(!text.includes('구매 참고'), 'AI 분석과 구매 참고가 겹침')
  await c.locator('.ai').screenshot({ path: `${OUT}/ai-view.png` }); await c.locator('.ai details summary').click(); await check(c, 'view-open', '.ai details')
  await c.locator('.ai .pts button').first().click(); await c.locator('.spot').waitFor(); await c.keyboard.press('Escape')
})
await run('묻고 답을 받고, 부위로 이동하고, 다시 열어도 남는다', async () => {
  await c.locator('.asks button').first().click(); await c.locator('.reply .jump button').first().waitFor(); need((await c.locator('.chat').innerText()).includes('19번 더'), '남은 횟수가 줄지 않음')
  await c.locator('.askbar input').fill('내일 날씨는 어때요?'); await c.locator('.askbar button').click(); await c.locator('.talk > div').nth(1).locator('.reply p:not(.dots)').waitFor()
  need(await c.locator('.askbar input').inputValue() === '', '보낸 질문이 입력칸에 남음'); need(!await c.locator('.talk > div').nth(1).locator('.jump').count(), '차와 상관없는 답에 부위가 붙음'); await check(c, 'chat', '.askbar')
  await c.locator('.reply .jump button').first().click(); await c.locator('.spot > .btn').waitFor(); await c.waitForTimeout(500); await check(c, 'spot'); await c.locator('.spot > .btn').click(); await c.locator('.talk > div').nth(2).locator('.reply p:not(.dots)').waitFor()
  await c.reload(); await c.locator('.talk > div').nth(2).waitFor(); need(await c.locator('.talk > div').count() === 3, '대화가 남지 않음')
})
await run('좁은 휴대폰, PC, 베트남어와 영어', async () => {
  const d = await open('khach2@demo.care', 320, 'vi'); await d.goto(ROOM); await d.locator('.prosay').waitFor(); need(!/[가-힣]/.test(await d.locator('.ai').innerText()), '베트남어 분석에 한글'); await check(d, 'vi', '.ai'); await check(d, 'vi-chat', '.askbar')
  const e = await open('khach2@demo.care', 1280, 'en'); await e.goto(ROOM); await e.locator('.prosay').waitFor(); await check(e, 'pc', '.ai'); await check(e, 'pc-chat', '.askbar')
})
await run('관리자: 사용 현황, 다시 만들기, 숨기기, 끄면 구매 참고', async () => {
  const a = await open('admin@demo.care', 390); await a.goto(CHECK + '/admin/check/settings'); await a.locator('#ai li').first().waitFor(); need(/AI 분석/.test(await a.locator('#ai').innerText()) && /AI 상담/.test(await a.locator('#ai').innerText()), '종류별 사용량이 없음'); await check(a, 'admin', '#ai'); await a.locator('#ai').screenshot({ path: `${OUT}/ai-admin-panel.png` })
  const hide = (action: string) => call(a, 'POST', `/admin/check/bookings/${id}/analysis`, { edition: 1, lang: 'ko', action })
  await a.goto(CHECK + '/admin/check/showrooms'); const code = (await call(a, 'GET', `/admin/check/showrooms/${id}?lang=ko`)).json; need(code.ai.analysis, '관리자 미리보기에 분석이 없음')
  need((await hide('hide')).ok, '숨기지 못함'); await c.goto(ROOM); await c.getByText('구매 참고').first().waitFor(); await hide('show'); await c.goto(ROOM); await c.locator('.prosay').waitFor()
  await a.goto(`${CHECK}/admin/check/bookings?q=${code.booking.code}`); await a.getByText(code.booking.code).first().click(); await a.getByRole('button', { name: '리포트 보기' }).click(); await a.locator('.analyses').waitFor(); await check(a, 'admin-report', '.analyses'); await a.locator('.analyses button', { hasText: '다시 분석하기' }).first().click(); await a.locator('.toast').first().waitFor()
})
console.log(problems.length ? '문제\n' + problems.join('\n') : '문제 없음'); await b.close(); process.exit(problems.length ? 1 : 0)
