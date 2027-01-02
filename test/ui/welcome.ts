// 전문가 앱 첫 화면의 로그인(docs/SCREENS.md): 잘로와 이메일 두 가지뿐이다.
// 잘로 왕복은 가짜 Zalo(node test/fake-zalo.ts 4556)를 서버에 연결해 띄웠을 때만 본다
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', PW = process.env.DEMO_PASSWORD!
const boot = await (await fetch(CHECK.replace('check.localhost', 'localhost') + '/api/bootstrap?service=check')).json()
const browser = await chromium.launch(), problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
const run = async (n: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 300)) } console.log('✔', n, Date.now() - t + 'ms') }
const open = async (width: number, lang = 'ko', zalo?: boolean) => {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, locale: 'vi-VN', serviceWorkers: 'block' })
  await ctx.addInitScript((l: string) => { try { localStorage.setItem('lang', l) } catch {} }, lang)
  const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  if (zalo !== undefined) await p.route('**/api/bootstrap*', (r: any) => r.fulfill({ json: { ...boot, zalo } }))
  return p
}
const shot = (p: any, n: string) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/z-${n}.png`, fullPage: true })
const mail = async (p: any, email: string) => { await p.locator('input[type=email]').fill(email); await p.locator('input[type=password]').fill(PW); await p.locator('.wform button[type=submit]').click() }

await Promise.all([
  ...([[390, 'ko'], [320, 'vi'], [768, 'ko'], [1280, 'vi']] as const).map(([w, lang]) => run(`로그인 방법은 둘뿐이다 ${w} ${lang}`, async () => {
    const p = await open(w, lang, false); await p.goto(CHECK + '/expert'); await p.locator('.wbtn').first().waitFor()
    const got = (await p.locator('.wbtn').allInnerTexts()).map((x: string) => x.replace(/^Zalo\s+/, '').trim()).join('|')
    need(got === (lang === 'ko' ? '잘로로 로그인|이메일로 로그인' : 'Đăng nhập bằng Zalo|Đăng nhập bằng email'), '로그인 단추가 다름: ' + got)
    need(!(await p.locator('.welcome input').count()), '로그인 방법을 고르기 전에 입력 칸이 나옴')
    await p.waitForFunction(() => (document.querySelector('.whero img') as HTMLImageElement).naturalWidth > 800)
    need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.wbtn, .welcome .pseg button')].every((b) => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height < 76)), `${w} 단추 글자가 넘침`)
    need(await p.locator('.whero img').evaluate((i: HTMLImageElement) => Math.abs(i.clientWidth / i.clientHeight - i.naturalWidth / i.naturalHeight) < 0.03), '배너가 찌그러짐')
    await shot(p, `${w}-login`)
    await p.locator('.wbtn.zalo').click(); await p.locator('.note.warn').waitFor(); need(/\/expert\/?$/.test(p.url()), '연결 전인데 다른 곳으로 감'); await shot(p, `${w}-off`)
    await p.locator('.wbtn').nth(1).click(); await p.locator('input[type=email]').waitFor(); need(!(await p.locator('.note.warn').count()) && !(await p.locator('input[type=tel]').count()), '이메일 화면에 다른 것이 섞임'); await shot(p, `${w}-mail`)
    await p.locator('.wform > .link:last-child').click(); await p.locator('.wbtn').first().waitFor()
    await p.locator('.welcome .pseg button').nth(1).click(); await p.locator('.steps').waitFor(); need(await p.locator('.wbtn').count() === 1 && !(await p.locator('.welcome input').count()), '신규 신청에 잘로가 아닌 방법이 있음'); await p.locator('.wbtn.zalo').click(); await p.locator('.note.warn').waitFor(); await shot(p, `${w}-new`)
    await p.locator('.wback').click(); await p.waitForURL((u: URL) => !u.pathname.startsWith('/expert')); await p.context().close()
  })),
  run('이메일로 로그인하면 홈이 열린다', async () => { const p = await open(390); await p.goto(CHECK + '/expert'); await p.locator('.wbtn').nth(1).click(); await mail(p, 'chuyengia1@demo.care'); await p.locator('.pcount').waitFor(); await p.context().close() }),
  run('잘로 결과 안내는 새로고침하면 사라진다', async () => {
    const p = await open(390, 'ko', true)
    for (const [k, text] of [['failed', '마치지 못했습니다'], ['off', '준비 중'], ['blocked', '이용이 제한된']]) { await p.goto(`${CHECK}/expert?zalo=${k}`); await p.locator('.note.warn', { hasText: text }).waitFor(); need(!p.url().includes('zalo='), '결과가 주소에 남음') }
    await p.goto(`${CHECK}/expert/apply?zalo=failed`); await p.locator('.note.warn', { hasText: '잘로 확인을 마치지' }).waitFor(); need(await p.locator('.steps').count() && !/new=/.test(p.url()), '신규 신청에서 실패했는데 다른 화면이 나옴')
    await p.reload(); await p.locator('.wbtn').first().waitFor(); need(!(await p.locator('.note').count()), '안내가 남음'); await p.context().close()
  }),
])
const p = await open(390)
await p.goto(CHECK + '/expert')
if (boot.zalo) await run('처음 한 번 연결하면 다음부터 잘로로 바로 들어간다', async () => {
  await p.locator('.wbtn.zalo').click(); await p.getByText('잘로 계정 Thợ Zalo을(를) 처음').waitFor(); await shot(p, 'link')
  await p.locator('.wform > .link:last-child').click(); await p.locator('.wbtn.zalo').waitFor(); await p.reload(); await p.locator('.wbtn.zalo').click()
  await p.locator('.welcome .pseg button').nth(1).click(); await p.locator('.zdone', { hasText: '잘로 연결 완료' }).waitFor(); need((await p.locator('.zdone b').innerText()).includes('Thợ Zalo'), '잘로 이름이 없음'); await shot(p, 'done'); need(await p.locator('.wform input[autocomplete=name]').inputValue() === 'Thợ Zalo', '잘로 이름이 채워지지 않음'); await p.locator('.welcome .pseg button').first().click()
  await mail(p, 'chuyengia2@demo.care'); await p.locator('.pcount').waitFor(); await p.getByText('잘로 계정을 연결했습니다').waitFor()
  const n = await open(390); await n.goto(CHECK + '/expert'); await n.locator('.wbtn.zalo').click(); await n.locator('.pcount').waitFor(); await n.context().close()
}); else console.log('· 잘로 왕복은 가짜 Zalo가 없어 보지 않음')
await browser.close()
console.log(problems.length ? '문제:\n' + problems.join('\n') : '문제 없음'); process.exit(problems.length ? 1 : 0)
