// 전문가 앱의 확정된 탭 구성(docs/SCREENS.md)과, 옛 화면이 남지 않는지 보는 시험
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', PW = process.env.DEMO_PASSWORD!
const zalo = (await (await fetch(CHECK.replace('check.localhost', 'localhost') + '/api/bootstrap?service=check')).json()).zalo
const TABS = { ko: '홈 예약 진행 정산 내 정보', vi: 'Trang chủ Lịch hẹn Tiến độ Thanh toán Hồ sơ' }, WORK = '진행 완료 취소 전체 이력', HOME = '접수 진행 완료 취소'
const browser = await chromium.launch(), problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
const words = async (l: any) => (await l.allInnerTexts()).join(' ').replace(/[\d-]+/g, '').replace(/\s+/g, ' ').trim()
const login = (p: any, email: string) => p.evaluate(async ([email, password]: string[]) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email, password }) })).ok, [email, PW])
const open = async (width: number, lang = 'ko', workers = 'block') => {
  const ctx = await browser.newContext({ viewport: { width, height: 780 }, locale: 'vi-VN', serviceWorkers: workers })
  await ctx.addInitScript((l: string) => { try { localStorage.setItem('lang', l) } catch {} }, lang)
  const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); return p
}
const run = async (n: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 300)) } console.log('✔', n, Date.now() - t + 'ms') }
/** 옛 버전을 흉내 낸다: 같은 앱이지만 파일 이름이 달라 서버의 새 버전과 구별된다 */
const old = (html: string) => html.replace(/(\/assets\/pro-)[\w-]+\.js/g, '$1old.js')
const script = async (p: any) => (await p.locator('script[src*="/assets/pro-"]').getAttribute('src')) as string

const first = await open(390); await first.goto(CHECK + '/expert')
const now = await script(first), [html, code] = await first.evaluate((x: string) => Promise.all(['/expert', x].map(async (u) => (await fetch(u)).text())), now); await first.context().close()

await Promise.all([
  ...([['chuyengia3@demo.care', 390, 'ko'], ['chuyengia3@demo.care', 320, 'vi'], ['chuyengia3@demo.care', 1280, 'ko'], ['chuyengia1@demo.care', 390, 'ko'], ['khach@demo.care', 390, 'ko']] as const).map(([mail, w, lang]) => run(`탭 구성 ${mail} ${w}`, async () => {
    const p = await open(w, lang); await p.goto(CHECK + '/expert'); need(await login(p, mail), mail + ' 로그인')
    if (mail.startsWith('khach')) { // 전문가가 아닌 계정은 어느 주소에서나 첫 화면을 먼저 본다
      for (const u of ['', '/working', '/profile/edit']) { await p.goto(CHECK + '/expert' + u); await p.locator('.welcome .wbtn').first().waitFor(); need(await words(p.locator('.welcome .pseg button')) === '로그인 신규 전문가 신청' && !(await p.locator('.tabs').count()), `고객 계정 ${u || '/'} 첫 화면이 다름`) }
      await p.locator('.welcome .pseg button').nth(1).click(); await p.getByText('아직 전문가로 등록되지 않았습니다').waitFor(); if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/w-khach.png', fullPage: true })
      await p.getByRole('button', { name: '신청서 작성하기' }).click(); await p.locator('.aform').waitFor()
      const m = await p.evaluate(async () => (await fetch((document.querySelector('link[rel=manifest]') as HTMLLinkElement).href)).json()); need(m.start_url === '/expert', '홈 화면 아이콘이 다른 화면을 엶')
    }
    for (const u of ['', '/bookings', '/working', '/payouts', '/profile', '/profile/schedule', '/profile/bank']) {
      await p.goto(CHECK + '/expert' + u); await p.locator('.tabs').waitFor(); const got = await words(p.locator('.tabs a'))
      need(got === TABS[lang], `${mail} ${w} ${u || '/'} 아래 탭이 다름: ${got}`)
      need(await p.locator('.tabs a').evaluateAll((l: Element[]) => l.every((a) => { const r = a.getBoundingClientRect(); return r.width > 40 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight })), `${mail} ${w} ${u || '/'} 아래 탭이 화면 밖`)
    }
    if (lang === 'ko' && mail.startsWith('chuyengia3')) {
      await p.locator('.tabs a').nth(2).click(); await p.locator('.pseg').waitFor(); let got = await words(p.locator('.pseg button')); need(got === WORK, '진행 탭 안의 구성이 다름: ' + got)
      await p.locator('.tabs a').nth(0).click(); await p.locator('.pcount').waitFor(); got = await words(p.locator('.pcount button')); need(got === HOME, '홈의 단계가 다름: ' + got)
      await p.locator('.tabs a').nth(1).click(); await p.waitForURL(/bookings/); need(!(await p.locator('.pseg').count()), '예약 탭에 접수 말고 다른 단계가 있음'); await p.locator('.pfresh', { hasText: '신규 예약' }).waitFor()
      await p.locator('.tabs a').nth(3).click(); await p.locator('.payday .pacct').waitFor(); got = (await words(p.locator('.pseg button'))).replace(/ ?\d+/g, ''); need(got === '전체 지급 전 확인 중 지급 완료', '정산 탭의 구성이 다름: ' + got)
      await p.locator('.tabs a').nth(4).click(); await p.locator('.pset').waitFor(); got = await words(p.locator('.pset > *')); need(got === '언어 Tiếng Việt English 한국어 약관 및 개인정보 고객 화면으로 로그아웃', '내 정보 아래 구성이 다름: ' + got)
    }
    if (w === 320) { // 좁은 화면에서 언어 이름과 단추가 겹치지 않는다
      await p.goto(CHECK + '/expert/profile'); await p.locator('.pset').waitFor(); need(await p.locator('.pset > div').evaluate((d: Element) => { const b = d.querySelector('b')!.getBoundingClientRect(), l = d.querySelector('.lang')!.getBoundingClientRect(); return b.right <= l.left || b.bottom <= l.top }), '언어 이름과 단추가 겹침')
    }
    await p.context().close()
  })),
  ...([[390, 'ko'], [320, 'vi'], [1280, 'ko']] as const).map(([w, lang]) => run(`첫 화면은 로그인과 신규 신청 ${w}`, async () => {
    const p = await open(w, lang), shot = (n: string) => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/w-${w}-${n}.png`, fullPage: true })
    for (const u of ['', '/working', '/profile/edit']) {
      await p.goto(CHECK + '/expert' + u); await p.locator('.welcome .wbtn').first().waitFor()
      const got = await words(p.locator('.welcome .pseg button')); need(got === (lang === 'ko' ? '로그인 신규 전문가 신청' : 'Đăng nhập Đăng ký chuyên gia'), `${w} ${u || '/'} 첫 화면이 다름: ${got}`); need(!(await p.locator('.tabs').count()), '로그인 전인데 아래 탭이 나옴')
    }
    await shot('login'); await p.locator('.welcome .pseg button').nth(1).click(); await p.locator('.welcome .steps li').nth(2).waitFor(); need(await p.locator('.welcome .steps li').count() === 3, '신청 방법이 없음'); await shot('new')
    need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} 가로 스크롤`)
    if (!zalo) return p.context().close() // 잘로가 연결되지 않은 서버
    await p.context().setExtraHTTPHeaders({ 'x-zalo-id': String(Date.now() + w) }); await p.locator('.wbtn.zalo').click(); await p.locator('.wform input[type=tel]').waitFor(); await shot('join')
    await p.locator('.wform input[autocomplete=name]').fill('Thợ mới'); await p.locator('.wform input[type=tel]').fill('0901234567'); await p.locator('.wform .agree .all input').check(); await p.locator('.wform button[type=submit]').click(); await p.waitForTimeout(200); need(await p.locator('.wform .pledge input').count() === 1 && /\/expert\/apply$/.test(p.url()) && !await p.locator('.aform').count(), '서약하지 않고 가입됨'); need(await p.locator('.wform .pledge .legal h3').count() === 7, '서약서 본문이 모두 나오지 않음'); await p.locator('.wform .pledge input').check(); await p.locator('.wform .pledge').scrollIntoViewIfNeeded(); await shot('pledge')
    need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w} 가입 화면 가로 스크롤`); await p.locator('.wform button[type=submit]').click()
    await p.locator('.aform').waitFor(); need(/\/expert\/apply$/.test(p.url()), '가입 뒤 신청서가 아닌 곳: ' + p.url()); await p.locator('.tabs').waitFor(); await shot('form')
    let asked = 0; p.on('dialog', (d: any) => { asked++; asked === 1 ? d.dismiss() : d.accept() })
    if (w === 390) { await p.locator('.aform textarea').first().fill('소개'); await p.locator('.paccount button').click(); await p.waitForTimeout(300); need(asked === 1 && await p.locator('.aform').count(), '적던 신청서를 묻지 않고 지움') } // 물었을 때 취소하면 그대로 있다
    await p.locator('.paccount button').click(); await p.locator('.welcome').waitFor(); need(asked === (w === 390 ? 2 : 0), '적은 것이 없는데 물음'); await p.context().close()
  })),
  run('단추를 누른 적이 있는 옛 창도 탭을 옮기면 새 버전이 된다', async () => {
    const p = await open(390); let stale = true
    await p.route('**/assets/pro-old.js', (r: any) => r.fulfill({ contentType: 'text/javascript', body: code }))
    await p.route(/:\/\/[^/]+\/expert(\/[\w/]*)?$/, (r: any) => (stale ? r.fulfill({ contentType: 'text/html', body: old(html) }) : r.continue()))
    await p.goto(CHECK + '/expert'); await login(p, 'chuyengia3@demo.care'); await p.reload(); await p.locator('.pcount button').nth(2).click()
    need((await script(p)).includes('old'), '옛 창을 흉내 내지 못함'); stale = false
    await p.evaluate(() => { const n = Date.now; Date.now = () => n() + 120_000 }) // 확인 간격 1분이 지난 셈
    await p.locator('.tabs a').nth(3).click(); await p.locator('script[src*="pro-old"]').waitFor({ state: 'detached' }).catch(() => problems.push('옛 창이 그대로 남음')); need(p.url().endsWith('/payouts'), '누른 탭이 아닌 곳으로 감'); await p.context().close()
  }),
  run('느린 통신에서도 저장된 옛 화면이 새 버전으로 바뀐다', async () => {
    const p = await open(390, 'ko', 'allow'); await p.goto(CHECK + '/expert'); await login(p, 'chuyengia3@demo.care'); await p.evaluate(() => localStorage.setItem('field-ready', '1')); await p.reload(); await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.locator('.tabs').waitFor()
    await p.waitForTimeout(500); await p.evaluate(async ([html, now]: string[]) => { const c = await caches.open('check-v8'); await c.put('/assets/pro-old.js', (await fetch(now)).clone()); await c.put('/expert', new Response(html, { headers: { 'content-type': 'text/html' } })) }, [old(html), now])
    await p.context().route(/\/expert$/, async (r: any) => { const doc = r.request().isNavigationRequest() || !!r.request().serviceWorker(); if (doc) { await new Promise((ok) => setTimeout(ok, 12_000)); return r.abort().catch(() => {}) } return r.continue() })
    await p.reload({ timeout: 20_000 }); await p.locator('.tabs').waitFor(); await p.locator('script[src*="pro-old"]').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => problems.push('느린 통신에서 옛 화면이 남음'))
    await p.locator('.tabs').waitFor(); await p.waitForTimeout(500); need(!(await script(p)).includes('old'), '느린 통신에서 옛 화면으로 돌아감'); await p.context().close()
  }),
])
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
