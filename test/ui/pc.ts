// PC(1024px 이상)와 휴대폰 화면이 나뉘는지, 두 화면의 메뉴가 같은지, PC에서 넘치거나 겹치는 곳이 없는지 보는 시험
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', PW = process.env.DEMO_PASSWORD!
const TABS = { ko: ['홈 전문가 내 예약 마이', '홈 예약 진행 정산 내 정보'], vi: ['Trang chủ Chuyên gia Lịch của tôi Tài khoản', 'Trang chủ Lịch hẹn Tiến độ Thanh toán Hồ sơ'] }
const problems: string[] = [], browser = await chromium.launch(), need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const run = async (n: string, f: () => Promise<void>) => { try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 300)) } console.log('✔', n) }
const open = async (width: number, lang: string, mail?: string) => {
  const ctx = await browser.newContext({ viewport: { width, height: 860 }, serviceWorkers: 'block' }); await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const p = await ctx.newPage(); p.setDefaultTimeout(10_000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.goto(CHECK + '/legal')
  if (mail) need(await p.evaluate(async ([email, password]: string[]) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).ok, [mail, PW]), mail + ' 로그인')
  return p
}
const get = (p: any, u: string) => p.evaluate(async (u: string) => (await fetch('/api' + u)).json(), u)
const look = async (p: any, w: number, lang: 'ko' | 'vi', u: string) => {
  const pro = u.startsWith('/expert') && !u.startsWith('/experts'), at = `${w} ${lang} ${u}`
  await p.goto(CHECK + u); await p.locator('main').waitFor(); await p.waitForFunction(() => !document.querySelector('.skeleton, .spinner')); await p.waitForTimeout(150)
  const m = await p.evaluate(() => { const nav = document.querySelector('.tabs'), r = nav?.getBoundingClientRect(), main = document.querySelector('main')!.getBoundingClientRect()
    return { over: document.documentElement.scrollWidth - innerWidth, words: nav ? [...nav.querySelectorAll('a')].map((a) => (a as HTMLElement).innerText.trim()).join(' ') : '', r: r && { top: r.top, bottom: r.bottom, right: r.right }, h: innerHeight, main: { left: main.left, top: main.top }, top: !!document.querySelector('.pctop'), side: !!document.querySelector('.pcside') } })
  need(m.over <= 0, `${at} 가로로 ${m.over}px 넘침`)
  if (w >= 1024) {
    need(m.words === TABS[lang][pro ? 1 : 0], `${at} 메뉴가 다름: ${m.words}`); need(pro ? m.side && !m.top : m.top && !m.side, `${at} PC 틀이 아님`)
    need(m.r && (pro ? m.r.right <= m.main.left : m.r.bottom <= m.main.top), `${at} 메뉴가 내용을 가림`)
  } else { need(!m.top && !m.side, `${at} 휴대폰 화면에 PC 틀이 나옴`); if (m.words) need(m.words === TABS[lang][pro ? 1 : 0] && m.r!.bottom >= m.h - 1, `${at} 아래 메뉴가 달라짐`) }
}
await Promise.all([
  ...([[390, 'ko'], [1023, 'vi'], [1024, 'vi'], [1440, 'ko'], [1920, 'ko']] as const).map(([w, l]) => run(`고객 ${w} ${l}`, async () => {
    const p = await open(w, l, 'khach2@demo.care'), mine = await get(p, '/check/bookings'), experts = await get(p, '/check/experts'), list = experts.rows ?? experts.experts ?? experts, done = mine.find((b: any) => b.published_at)
    for (const u of ['/', '/experts', '/experts/' + list[0].id, '/book/' + list[0].id, '/bookings', '/reports', '/price', '/guide', '/refund', '/example', '/showroom', '/me', '/support', '/notifications', '/legal', ...mine.map((b: any) => '/bookings/' + b.id), `/bookings/${done.id}/report`]) await look(p, w, l, u)
    await p.context().close()
  })),
  ...([[390, 'vi'], [1023, 'ko'], [1024, 'vi'], [1440, 'ko'], [1920, 'vi']] as const).map(([w, l]) => run(`전문가 ${w} ${l}`, async () => {
    const p = await open(w, l, 'chuyengia3@demo.care'), jobs = await get(p, '/check/pro/bookings')
    for (const u of ['', '/bookings', '/working', '/working?tab=done', '/working?tab=history', '/payouts', '/profile', '/profile/edit', '/profile/schedule', '/profile/bank', '/notifications', ...jobs.map((b: any) => '/bookings/' + b.id)]) await look(p, w, l, '/expert' + u)
    await p.context().close()
  })),
  run('창 크기를 바꿔도 적던 내용이 남는다', async () => {
    const p = await open(1280, 'ko', 'khach2@demo.care'); await p.goto(CHECK + '/support'); await p.locator('textarea').fill('적던 문의')
    await p.setViewportSize({ width: 390, height: 800 }); await p.locator('.pctop').waitFor({ state: 'detached' }); need(await p.locator('textarea').inputValue() === '적던 문의', '창을 줄이면 적던 내용이 사라짐')
    await p.setViewportSize({ width: 1280, height: 800 }); await p.locator('.pctop').waitFor(); need(await p.locator('textarea').inputValue() === '적던 문의', '창을 넓히면 적던 내용이 사라짐'); await p.context().close()
  }),
  run('PC 위쪽 줄에 로그인 상태가 보인다', async () => {
    const p = await open(1280, 'ko'); await p.goto(CHECK + '/'); await p.locator('.pcacct', { hasText: '로그인' }).click(); await p.locator('.signin').waitFor(); await p.context().close()
    const e = await open(1280, 'ko'); await e.goto(CHECK + '/expert'); await e.locator('.welcome').waitFor(); need(!(await e.locator('.tabs, .pcside').count()), '로그인 전 전문가 화면에 메뉴가 있음')
    need(await e.evaluate(() => document.querySelector('.whero')!.getBoundingClientRect().right <= document.querySelector('.wform')!.getBoundingClientRect().left), '배너 옆에 로그인이 없음'); await e.context().close()
  }),
])
await browser.close(); console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
