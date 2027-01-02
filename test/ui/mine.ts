// 고객의 홈, 전문가 찾기, 내 예약 화면: 상태별 색과 단추, 칸의 폭, 언어와 화면 크기별 넘침. 데모 서버 필요: DATABASE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { request } from 'node:http'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const browser = await chromium.launch(), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
// check.localhost는 브라우저만 알아서, 서버의 답은 주소를 바꿔 직접 받아 온다
const real = async (r: any): Promise<any> => { const u = new URL(r.request().url()), headers = { ...await r.request().allHeaders(), host: u.host, 'accept-encoding': 'identity' } as Record<string, string>; for (const k of Object.keys(headers)) if (k[0] === ':') delete headers[k]
  return new Promise((ok, no) => request({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, headers }, (x) => { let b = ''; x.setEncoding('utf8').on('data', (c) => b += c).on('end', () => ok(JSON.parse(b))) }).on('error', no).end()) }
const page = async (width: number, lang: string) => {
  const p = await (await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' })).newPage()
  await p.addInitScript((l: string) => localStorage.setItem('lang', l), lang); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  await p.goto(CHECK + '/guide'); await p.evaluate((pw: string) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email: 'khach2@demo.care', password: pw }) }).then((r) => { if (!r.ok) throw new Error('로그인 실패') }), process.env.DEMO_PASSWORD!)
  // 데모 예약의 상태를 화면에서만 바꿔 모든 상태를 한 번에 본다
  await p.route('**/api/check/bookings', async (r: any) => {
    const d = await real(r), b = d[0]
    const make = (status: string, x = {}) => ({ ...b, status, pay: ({ requested: 'later', accepted: 'before', cancelled: 'none', no_show: 'refund_due' } as any)[status] ?? 'done', code: `K-${status}`, dispute_step: null, transfer_reported_at: null, published_at: null, retry: ['cancelled', 'no_show'].includes(status) ? { same: status === 'cancelled', model: 1, region: 5, date: '2026-12-01' } : null, ...x })
    const now = new Date().toISOString()
    await r.fulfill({ json: [make('requested'), make('accepted'), make('accepted', { code: 'K-paid', pay: 'checking', transfer_reported_at: now, vehicle: { make: 'Mercedes-Benz', model: 'GLC 300 4MATIC AMG Line', year: null } }), make('confirmed', { vehicle: { make: 'Isuzu', model: 'D-Max', year: null } }), make('inspecting'), make('reporting'), make('disputed', { dispute_step: 'customer', published_at: now }), make('disputed', { code: 'K-wait', dispute_step: 'expert', published_at: now }), make('completed', { published_at: now }), make('cancelled'), make('no_show')] })
  })
  await p.route(/api\/check\/experts(\?|$)/, async (r: any) => {
    const d = await real(r); d.experts[0].brands = ['Mercedes-Benz', 'Mitsubishi', 'Volkswagen', 'Land Rover', 'Toyota', 'Honda', 'Ford', 'Kia', 'BMW']; await r.fulfill({ json: d })
  })
  await p.route(/api\/check\/experts\/[0-9a-f-]+$/, async (r: any) => { const d = await real(r); d.expert.brands = ['Chevrolet', 'Toyota', 'Ford', 'Nissan', 'Isuzu', 'Mercedes-Benz', 'Volkswagen', 'Hyundai', 'Mitsubishi', 'Kia', 'BMW', 'VinFast']; await r.fulfill({ json: d }) })
  return p
}
const fits = async (p: any, name: string) => {
  await p.waitForLoadState('networkidle').catch(() => {})
  const bad = await p.evaluate(() => {
    const out: string[] = []
    if (document.documentElement.scrollWidth > innerWidth) out.push('가로 스크롤')
    for (const e of document.querySelectorAll<HTMLElement>('.mcard *, .fold *, .bfoot *, .xcard *, .expert *, .finder *, .job.card *')) if (!/^(SELECT|OPTION|OPTGROUP|INPUT)$/.test(e.tagName) && e.className !== 'sr' && !(e instanceof SVGElement) && e.clientWidth && e.scrollWidth > e.clientWidth + 1) out.push(`${e.className || e.tagName} 넘침: ${e.innerText?.slice(0, 40)}`)
    for (const c of document.querySelectorAll('.mcar')) { const h = c.getBoundingClientRect().height, limit = innerWidth < 350 ? 180 : 145; if (innerWidth < 600 && h > limit) out.push(`카드가 높음 ${Math.round(h)}: ${(c as HTMLElement).innerText.slice(0, 30)}`) }
    return out
  })
  for (const x of bad) problems.push(`${name}: ${x}`)
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true })
}
const ACT: Record<string, string> = { 'K-accepted': '결제하기', 'K-paid': '입금 안내 보기', 'K-disputed': '답변 확인하기', 'K-completed': 'AI 3D 쇼룸 보기', 'K-cancelled': '다시 예약하기', 'K-no_show': '다시 예약하기' }, OVER = ['completed', 'cancelled', 'no_show']
try {
  await Promise.all([[320, 'ko'], [320, 'vi'], [390, 'ko'], [390, 'vi'], [768, 'vi'], [1280, 'ko']].map(async ([w, lang]) => {
    const p = await page(w as number, lang as string), n = `${lang}-${w}`
    await p.goto(CHECK + '/'); await p.locator('.xcard').first().waitFor(); await p.locator('.job.card').waitFor(); await fits(p, `n-home-${n}`)
    const box = await p.evaluate(() => { const r = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)] }; const x = [...document.querySelectorAll('.xcard')].map((e) => e.getBoundingClientRect()); return { make: r('.finder [name=make]'), model: r('.finder [name=model]'), region: r('.finder [name=region]'), date: r('.finder [name=date]'), two: x[1]!.right <= innerWidth && (!x[2] || x[2].left < innerWidth - 12 && x[2].right > innerWidth) } })
    need(new Set([box.make, box.model, box.region, box.date].map((x) => x[1])).size === 1, `${n}: 입력 칸 높이가 다름 ${JSON.stringify(box)}`); need(box.make[0] === box.model[0], `${n}: 제조사와 모델 폭이 다름`)
    if ((w as number) < 500) { need(box.region[0]! > box.make[0]! * 2 && box.region[0] === box.date[0], `${n}: 소재지와 희망일이 전체 폭이 아님 ${JSON.stringify(box)}`); need(box.two, `${n}: 전문가 카드가 두 장과 다음 장의 앞부분으로 보이지 않음`) }
    await p.goto(CHECK + '/experts?all=1'); await p.locator('.expert').first().waitFor(); await fits(p, `n-experts-${n}`)
    const first = p.locator('.expert').first(); need(await first.locator('.brands i').count() === 5 && await first.locator('.rest').innerText() === '+5', `${n}: 제조사가 넷과 +5로 보이지 않음`)
    // 프로필: 제조사는 둘만 보이고, 펴면 나머지가 같은 크기로 줄을 맞춘다
    await first.click(); const mk = p.locator('.smakes'); await mk.waitFor(); need(await mk.locator('li').count() === 2, `${n}: 접힌 제조사가 둘이 아님`); await fits(p, `n-makes-${n}`); await mk.locator('.mkmore').click()
    const at = await mk.locator('li').evaluateAll((x: Element[]) => x.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width), e.scrollWidth > e.clientWidth + 1] })), cols = (w as number) < 700 ? 2 : 4; need(at.length === 12 && new Set(at.map((x: any) => x[0])).size === cols && new Set(at.map((x: any) => x[1])).size === 1 && !at.some((x: any) => x[2]), `${n}: 펼친 제조사가 줄이 맞지 않음 ${JSON.stringify(at)}`)
    await fits(p, `n-makes-open-${n}`); await mk.locator('.mkmore').click(); need(await mk.locator('li').count() === 2, `${n}: 다시 접히지 않음`)
    await p.goto(CHECK + '/bookings'); await p.locator('.mcard').first().waitFor(); need(await p.locator('.mcard .paychip').count() === await p.locator('.mcard').count(), `${n}: 입금 상태가 없는 예약 카드가 있음`); await fits(p, `n-mine-${n}`); need(await p.locator('.mpic .rlogo').count() === await p.locator('.mcard').count(), `${n}: 로고가 아닌 차 그림이 있음`)
    // 예약 이력: 접힌 채로 열리고, 펼치면 단계가 세로로 이어진다
    const past = (await db.query(`SELECT b.id FROM check_bookings b JOIN users u ON u.id=b.user_id WHERE u.email='khach2@demo.care' AND b.status='cancelled'`)).rows[0]
    await p.route(`**/api/check/bookings/${past.id}`, async (r: any) => { const d = await real(r), at = new Date().toISOString(); d.events = [{ to_status: 'requested', actor_role: 'customer', note: '', at }, { to_status: 'cancelled', actor_role: 'system', note: 'accept_timeout', at }]; await r.fulfill({ json: d }) })
    await p.goto(`${CHECK}/bookings/${past.id}`); await p.locator('.fold summary').waitFor(); need(!await p.locator('.bsteps').isVisible(), `${n}: 예약 이력이 펼쳐진 채로 열림`)
    await p.locator('.fold summary').click(); await p.locator('.bsteps').waitFor(); await p.locator('.ask svg').waitFor(); await fits(p, `n-steps-${n}`)
    // 입금하지 않고 취소한 예약에는 환불 계좌 칸이 없고, 입금이 확인된 것에만 나온다
    const q2 = await p.context().newPage(); q2.setDefaultTimeout(8000)
    for (const [due, said, form] of [[0, null, 0], [0, new Date().toISOString(), 0], [790000, null, 1]] as const) { await q2.route(`**/api/check/bookings/${past.id}`, async (r: any) => { const d = await real(r); Object.assign(d.booking, { refund_due: due, transfer_reported_at: said, refund_account: '' }); d.money = { paid: due, refunded: 0 }; d.pay = due ? 'refund_due' : said ? 'checking' : 'none'; await r.fulfill({ json: d }) }); await q2.goto(p.url()); await q2.locator('.btop').waitFor(); need(await q2.locator('.next form').count() === form, `${n}: 환불 계좌 칸 ${due} ${said}`); if (lang === 'ko') need((await q2.locator('main').innerText()).includes('확인하고 있습니다') === !!said, `${n}: 입금 확인 중 안내 ${said}`); await q2.unroute(`**/api/check/bookings/${past.id}`) }
    await q2.close()
    const steps = await p.locator('.fold').innerText(); if (lang === 'ko') for (const x of ['예약 이력', '전문가 응답 대기', '예약 자동 취소', '전문가 응답 기한 초과']) need(steps.includes(x), `${n}: 예약 이력에 없음 ${x}`)
    if (lang === 'ko') need(steps.indexOf('예약 자동 취소') < steps.indexOf('전문가 응답 대기'), `${n}: 예약 이력이 최신순이 아님`)
    if (n !== 'ko-390') return
    await p.goto(CHECK + '/bookings'); await p.locator('.mcard').first().waitFor(); const cards = await p.evaluate(() => fetch('/api/check/bookings').then((r) => r.json())), shown = await p.locator('.mcard').all(), sorted = [...cards.filter((b: any) => !OVER.includes(b.status)), ...cards.filter((b: any) => OVER.includes(b.status))]
    need(shown.length === cards.length, '카드 수가 다름'); for (const [i, c] of shown.entries()) { const code = sorted[i].code, a = (await c.locator('.mact:not(.more)').allInnerTexts()).join(); need(a === (ACT[code] ?? ''), `${code}: 단추가 다름 "${a}"`) }
    // 글자와 바탕의 대비
    const low = await p.evaluate(() => { const lum = (c: string) => { const [r, g, b] = c.match(/\d+/g)!.slice(0, 3).map((v) => { const x = +v / 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4 }); return .2126 * r! + .7152 * g! + .0722 * b! }; return [...document.querySelectorAll('.mcard .status, .mact')].map((e) => { const s = getComputedStyle(e), [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x); return [e.className, +((a! + .05) / (b! + .05)).toFixed(2)] }).filter((x) => (x[1] as number) < 4.5) })
    need(!low.length, '글자가 잘 보이지 않음: ' + JSON.stringify(low))
    await p.unroute('**/api/check/bookings')
    // 카드는 상세로, 단추는 해당 기능으로 간다
    const own = (await db.query(`SELECT b.id FROM check_bookings b JOIN users u ON u.id=b.user_id WHERE u.email='khach2@demo.care' AND b.status='accepted'`)).rows[0]
    if (!own) throw new Error('입금 대기인 데모 예약이 없음')
    await db.query('UPDATE check_bookings SET transfer_reported_at=NULL WHERE id=$1', [own.id]) // 데모는 이미 입금을 알린 예약이다
    const card = p.locator('.mcard', { has: p.locator(`a[href="/bookings/${own.id}"]`) })
    await p.goto(CHECK + '/bookings'); await card.click({ position: { x: 40, y: 30 } }); await p.waitForURL(`**/bookings/${own.id}`)
    await p.goto(CHECK + '/bookings'); await card.locator('.mact.pay').click(); await p.locator('#pay').waitFor(); await p.waitForFunction(() => { const t = document.querySelector('#pay')!.getBoundingClientRect().top; return t >= 0 && t < innerHeight / 2 })
    // 고객이 취소한 예약은 같은 전문가에게 다시 신청한다. 차, 지역, 주소, 검수 방식은 다시 묻지 않고 지난 날짜와 판매자 동의는 비운다
    const off = (await db.query(`SELECT b.id,b.expert_id,b.address,b.vehicle->>'model' AS model FROM check_bookings b JOIN users u ON u.id=b.user_id WHERE u.email='khach2@demo.care' AND b.status='cancelled' LIMIT 1`)).rows[0]
    if (!off) throw new Error('취소된 데모 예약이 없음')
    await db.query(`UPDATE check_bookings SET cancelled_by='customer', mode='proxy' WHERE id=$1`, [off.id])
    await p.goto(CHECK + '/bookings'); await p.locator('.mcard', { has: p.locator(`a[href="/bookings/${off.id}"]`) }).locator('.mact.again').click(); await p.waitForURL(`**/book/${off.expert_id}`); await p.locator('.kept', { hasText: off.model }).waitFor()
    need(await p.locator('.mdpick input[value=proxy]').isChecked(), '다시 예약할 때 검수 방식이 이어지지 않음'); await p.locator('.dock .btn').click(); await p.locator('input[name=address]').waitFor(); need(await p.locator('input[name=address]').inputValue() === off.address, '다시 예약할 때 주소를 다시 물음'); need(!await p.locator('input[name=seller_agreed]').isChecked(), '판매자 동의를 새로 받지 않음')
    await p.goto(`${CHECK}/bookings/${off.id}`); await p.locator('.next .btn', { hasText: '다시 예약하기' }).waitFor(); need((await p.locator('main').innerText()).includes('예약번호'), '상세에 예약번호가 없음')
    await p.goto(CHECK + '/bookings'); await p.locator('.mact.report').first().click(); await p.waitForURL('**/showroom'); await p.goto(CHECK + '/bookings'); await p.locator('.mact.more', { hasText: '상세 검수 리포트' }).first().click(); await p.waitForURL('**/report')
  }))
  // 열어 두기만 한 화면도 새 버전이 올라오면 1분 안에, 누르면 바로 다시 열린다
  for (const how of ['기다림', '누름', '단추를 누른 뒤']) {
    const p = await page(390, 'ko'); await p.clock.install(); let opened = 0
    await p.goto(CHECK + (how === '단추를 누른 뒤' ? '/bookings' : '/guide')); await p.locator('.howto, .mcard').first().waitFor(); await p.waitForLoadState('networkidle')
    // 언어 전환이나 로그인처럼 전에 단추를 누른 적이 있어도, 적는 칸이 없는 화면은 저절로 바뀐다
    if (how === '단추를 누른 뒤') await p.evaluate(() => { const b = document.createElement('button'); document.querySelector('main')!.append(b); b.click(); b.remove() })
    p.on('request', (r: any) => { if (r.isNavigationRequest()) opened++ })
    await p.route(CHECK, (r: any) => r.fulfill({ contentType: 'text/html', body: '<script src="/assets/new.js"></script>' }))
    await p.clock.fastForward(how === '누름' ? 11_000 : 61_000); if (how === '누름') await p.locator('.howto').click({ position: { x: 2, y: 2 } })
    for (let i = 0; i < 30 && !opened; i++) await new Promise((ok) => setTimeout(ok, 100))
    need(opened === 1, `새 버전이 저절로 열리지 않음(${how}): ${opened}번`); await p.context().close()
  }
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 600)) }
await browser.close(); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${[...new Set(problems)].join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
