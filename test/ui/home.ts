// 고객 홈: 낮은 배너와 입력 칸, 같은 크기의 바로가기 다섯 개, 작은 3D 배너, 실제 후기만 보이는 후기 자리. 데모 서버 필요: DATABASE_URL. 데모 후기를 잠시 실제 후기로 바꾸므로 lang.ts와 함께 돌리지 않는다
import { createRequire } from 'node:module'
import { pickMake } from './make.ts'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const browser = await chromium.launch(), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const SIZES = [[320, 'vi'], [320, 'ko'], [390, 'ko'], [390, 'vi'], [390, 'en'], [768, 'vi'], [1360, 'ko']] as const
const open = async (width: number, lang: string, path = '/') => {
  const p = await (await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' })).newPage(); p.setDefaultTimeout(10_000)
  p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const got = p.waitForResponse((r: any) => new URL(r.url()).pathname === '/api/check/reviews'); await p.goto(CHECK + path); await got; return p
}
try {
  // 시험 예약의 후기만 있으면 후기 자리가 없다
  await Promise.all(SIZES.map(async ([w, lang]) => {
    const n = `${lang}-${w}`, p = await open(w, lang); await p.locator('.xcard').first().waitFor()
    need(await p.locator('.heardhome').count() === 0, `${n}: 실제 후기가 없는데 후기 자리가 보임`)
    const m = await p.evaluate(() => {
      const box = (e: Element) => { const b = e.getBoundingClientRect(); return { x: b.left, y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), b: b.bottom } }, one = (s: string) => box(document.querySelector(s)!)
      return { over: document.documentElement.scrollWidth - innerWidth, intro: one('.intro'), promo: one('.ipromo'), text: one('.intro > div'), finder: one('.finder'), try3d: one('.try3d'), tiles: [...document.querySelectorAll('.quick a')].map(box), icons: [...document.querySelectorAll('.quick a > i')].map(box),
        words: [...document.querySelectorAll<HTMLElement>('.quick a > span')].filter((e) => e.scrollWidth > e.clientWidth + 1).length, shown: [...document.querySelectorAll('.finder .field > .sr')].filter((e) => e.getBoundingClientRect().width > 1).length }
    })
    need(m.over <= 0, `${n}: 가로로 넘침 ${m.over}`); need(m.text.b <= m.intro.b, `${n}: 배너 글이 넘침`); need(m.shown === 0, `${n}: 입력 칸 제목이 보임`)
    need(new Set(m.tiles.map((x: any) => `${x.y} ${x.h}`)).size === 1 && Math.max(...m.tiles.map((x: any) => x.w)) - Math.min(...m.tiles.map((x: any) => x.w)) <= 1, `${n}: 바로가기 크기가 다름 ${JSON.stringify(m.tiles)}`)
    need(new Set(m.icons.map((x: any) => `${x.y} ${x.w} ${x.h}`)).size === 1, `${n}: 바로가기 아이콘 줄이 다름`); need(!m.words, `${n}: 바로가기 글이 잘림`)
    if (w < 600) { need(m.intro.h <= 140, `${n}: 배너가 높음 ${m.intro.h}`); need(m.promo.h <= 60, `${n}: 할인 줄이 높음 ${m.promo.h}`); need(m.finder.h <= 380, `${n}: 예약 영역이 높음 ${m.finder.h}`); need(m.try3d.h <= 190, `${n}: 3D 배너가 큼 ${m.try3d.h}`) }
    const both = await p.locator('.finder .both').evaluate((e: HTMLElement) => ({ h: e.getBoundingClientRect().height, under: e.getBoundingClientRect().top >= e.parentElement!.querySelector('.btn')!.getBoundingClientRect().bottom, over: e.scrollWidth - e.clientWidth, said: e.innerText.trim() }))
    need(both.h < 30 && both.under && both.over <= 0 && await p.locator('.ways').count() === 0, `${n}: 버튼 아래 안내 ${JSON.stringify(both)}`); if (lang === 'ko') need(both.said === '동행 검수와 대리 검수 모두 가능해요.', '버튼 아래 문구가 다름')
    // 제목이 보이지 않아도 이름으로 찾을 수 있다
    if (n === 'ko-390') for (const x of ['제조사', '모델', '차량 소재지', '방문 희망일']) need(await p.locator('.finder').getByLabel(x, { exact: false }).count() >= 1, `${x} 칸에 이름이 없음`)
    // 전문가 카드: 이름과 인증 표시, 경력, 신규 등록이나 별점, 프로필 보기. 넘기면 아래 점이 따라온다
    const x = await p.evaluate(() => { const c = [...document.querySelectorAll<HTMLElement>('.xcard')]; return { n: c.length, mark: c.every((e) => e.querySelector('.xname svg')), years: c.every((e) => /^\d+/.test(e.querySelector('.years b')?.textContent ?? '')), score: c.every((e) => !!e.querySelector('.xnew') !== !!e.querySelector('.xscore')), cut: c.flatMap((e) => [e, ...e.querySelectorAll<HTMLElement>('*')]).filter((e) => !(e instanceof SVGElement) && e.clientWidth && e.scrollWidth > e.clientWidth + 1).map((e) => e.innerText), more: new Set(c.map((e) => Math.round(e.querySelector('.more')!.getBoundingClientRect().bottom))).size, scores: c.map((e) => (e.querySelector('.xnew, .xscore') as HTMLElement).innerText.trim()), dots: document.querySelectorAll('.xdots i').length } })
    need(x.mark && x.years && x.score && !x.cut.length && x.more === 1, `${n}: 전문가 카드가 다름 ${JSON.stringify(x)}`); if (lang === 'ko') need(x.scores.every((s: string) => s === '신규 등록' || /^\d\.\d \(\d+건\)$/.test(s)), `${n}: 신규 등록이나 별점 모양이 다름 ${x.scores}`)
    if (w < 600 && x.n > 2) { need(x.dots > 1, `${n}: 넘김 점이 없음`); await p.locator('.xstrip').evaluate((e: HTMLElement) => e.scrollTo({ left: e.scrollWidth, behavior: 'instant' })); await p.locator('.xdots i.on:last-child').waitFor({ state: 'attached' }); await p.locator('.xstrip').evaluate((e: HTMLElement) => e.scrollTo({ left: 0, behavior: 'instant' })); await p.locator('.xdots i.on:first-child').waitFor({ state: 'attached' }) }
    if (n === 'ko-390') { need(await p.getByRole('heading', { name: '모비로 인증 전문가' }).count() === 1, '전문가 영역 제목'); await p.locator('.xblock .blockhead a').click(); await p.locator('.expert').first().waitFor(); need(/\/experts\?all=1$/.test(p.url()), '전문가 전체 보기: ' + p.url()); await p.goBack(); await p.locator('.xcard').first().waitFor() }
    await p.screenshot({ path: `${OUT}/h-home-${n}.png`, fullPage: true }); await p.context().close()
  }))
  // 차를 고르면 원래 가격과 할인가가 한 줄에 나오고 숫자 중간에서 끊기지 않는다
  await Promise.all(([[320, 'vi'], [375, 'vi'], [440, 'vi'], [390, 'ko'], [1280, 'vi']] as const).map(async ([w, lang]) => {
    const p = await open(w, lang); await pickMake(p, '.finder', 'VinFast'); await p.locator('.finder select[name=model]').selectOption({ label: 'Lux SA2.0' }); await p.locator('.carprice del').waitFor()
    const x = await p.evaluate(() => { const b = (q: string) => document.querySelector(q)!.getBoundingClientRect(), c = document.querySelector('.carprice')!; return { old: b('.carprice del').height, apart: Math.abs(b('.carprice del').bottom - b('.carprice .deal b').bottom), over: c.scrollWidth - c.clientWidth, keep: getComputedStyle(document.querySelector('.carprice del')!).whiteSpace } })
    need(x.old < 26 && x.apart < 8 && x.over <= 0 && x.keep === 'nowrap', `${lang}-${w}: 고른 차의 가격이 한 줄이 아님 ${JSON.stringify(x)}`); await p.context().close()
  }))
  // 제조사를 누르면 로고가 함께 있는 창이 열리고, 고르면 칸에도 로고가 나온다
  await Promise.all(([[320, 'vi'], [390, 'ko'], [1280, 'ko']] as const).map(async ([w, lang]) => {
    const p = await open(w, lang), n = `${lang}-${w}`, btn = p.locator('.finder button[name=make]'); await btn.click(); await p.locator('.mklist li').nth(5).waitFor(); await p.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.mklist img')].every((i) => i.complete))
    const m = await p.evaluate(() => { const rows = [...document.querySelectorAll<HTMLElement>('.mklist li:not(.any) button')]; return { n: rows.length, bare: rows.filter((r) => !r.querySelector<HTMLImageElement>('img')?.naturalWidth).map((r) => r.innerText.trim()), wide: rows.filter((r) => r.scrollWidth > r.clientWidth + 1 || [...r.children].some((c) => c.scrollWidth > c.clientWidth + 1)).map((r) => r.innerText), tall: rows.filter((r) => { const i = r.querySelector('img'); return i && i.getBoundingClientRect().height > 30 }).length, low: rows.filter((r) => r.getBoundingClientRect().height < 44).length } })
    need(m.n > 30 && m.bare.sort().join() === 'Daewoo,Isuzu' && !m.wide.length && !m.tall && !m.low, `${n}: 제조사 창 ${JSON.stringify(m)}`); await p.screenshot({ path: `${OUT}/make-${n}.png` }); await p.keyboard.press('Escape'); await p.locator('.mklist').waitFor({ state: 'detached' })
    for (const name of ['Rolls-Royce', 'Lamborghini', 'Volkswagen', 'Mercedes-Benz']) { await pickMake(p, '.finder', name); const b = await btn.evaluate((e: HTMLElement) => ({ h: e.getBoundingClientRect().height, logo: !!e.querySelector('img'), over: Math.max(...[e, ...e.children].map((c) => c.scrollWidth - c.clientWidth)), said: e.getAttribute('aria-label') })); need(b.logo && b.over <= 0 && b.h <= 51 && b.said.includes(name), `${n}: ${name} 칸 ${JSON.stringify(b)}`) }
    await p.locator('.finder').screenshot({ path: `${OUT}/make-on-${n}.png` }); need(await p.locator('.finder select[name=model]').isEnabled(), `${n}: 모델이 열리지 않음`); await pickMake(p, '.finder', ''); need(!await btn.locator('img').count() && await p.locator('.finder select[name=model]').isDisabled(), `${n}: 전체로 되돌아가지 않음`)
    await p.goto(CHECK + '/experts?all=1'); await p.locator('.expert').first().click(); await p.locator('.dock .btn').click(); await p.locator('#book button[name=make]').waitFor(); await p.locator('.dock .btn').click(); await p.waitForTimeout(300); need(await p.locator('#book button[name=make]').count() && await p.evaluate(() => (document.activeElement as HTMLButtonElement).name) === 'make', `${n}: 제조사 없이 예약이 넘어감`); await p.context().close()
  }))
  const none = await open(390, 'ko', '/reviews'); await none.getByText('아직 올라온 후기가 없습니다.').waitFor(); await none.context().close()
  // 실제 예약의 후기는 그대로 나온다
  const total = (await db.query(`UPDATE check_bookings b SET is_test=false FROM check_reviews r WHERE r.booking_id=b.id AND b.is_test RETURNING r.id`)).rows.length
  need(total > 1, '데모 후기가 두 건보다 적음')
  await Promise.all(SIZES.map(async ([w, lang]) => {
    const n = `${lang}-${w}`, p = await open(w, lang); await p.locator('.rhome').first().waitFor()
    need(await p.locator('.rhome').count() === Math.min(total, 6), `${n}: 후기 수가 다름`); need(/^\S\*\* · /.test(await p.locator('.rhome .by').first().innerText()), `${n}: 이름을 가리지 않음`)
    need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: 후기가 가로로 넘침`)
    if (w < 600) { await p.locator('.rstrip').evaluate((e: HTMLElement) => e.scrollTo({ left: e.scrollWidth, behavior: 'instant' })); await p.locator('.rdots i.on:last-child').waitFor({ state: 'attached' }) }
    await p.screenshot({ path: `${OUT}/h-reviews-${n}.png`, fullPage: true })
    await p.locator('.heardhome .blockhead a').click(); await p.locator('.rall .creview').first().waitFor(); need(p.url().endsWith('/reviews') && await p.locator('.rall .creview').count() === total, `${n}: 전체 보기가 다름`)
    need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: 후기 목록이 넘침`); await p.screenshot({ path: `${OUT}/h-all-${n}.png` }); await p.context().close()
  }))
} finally { await db.query('UPDATE check_bookings b SET is_test=true FROM check_reviews r WHERE r.booking_id=b.id'); await browser.close(); await db.end() }
console.log(problems.length ? 'FAIL\n' + problems.join('\n') : 'home OK'); process.exit(problems.length ? 1 : 0)
