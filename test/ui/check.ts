// MOBIRO CHECK 브라우저 시험. 데모 데이터가 들어간 서버가 필요: CHECK_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { pickMake } from './make.ts'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000'
const PW = process.env.DEMO_PASSWORD!
const OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
const open = async (width: number, height = 844, lang = 'ko') => {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'vi-VN', serviceWorkers: 'block' })
  await ctx.addInitScript((l: string) => localStorage.getItem('lang') || localStorage.setItem('lang', l), lang)
  const page = await ctx.newPage()
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  page.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 300)))
  return page
}
const check = async (p: any, name: string, full = false) => {
  await p.waitForLoadState('networkidle').catch(() => {})
  const [w, max] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  if (w > max) problems.push(`${name}: 가로 스크롤 ${w} > ${max}`)
  const raw = await p.evaluate(() => document.body.innerText.match(/\b(?:st|cst|ck|cp|cka|an|eq|nt|err|f|ok|note|actor|nav|es)\.[a-z_]+\b/g))
  if (raw) problems.push(`${name}: 번역 누락 ${raw}`)
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full })
}
const mailLogin = async (p: any, email: string) => {
  const byMail = p.getByRole('button', { name: /이메일로 로그인|bằng email/ })
  await p.locator('input[type=tel], input[type=email], .wbtn').first().waitFor()
  if (await byMail.count()) await byMail.click()
  await p.locator('input[type=email]').fill(email)
  await p.locator('input[type=password]').fill(PW)
  await p.locator('form button[type=submit]').click()
  await p.locator('input[type=password]').waitFor({ state: 'detached' })
}
const step = async (n: string, f: () => Promise<void>) => { const t = Date.now(); await f(); console.log('✔', n, Date.now() - t + 'ms') }
let bookingPath = '', expertPath = ''
const c = await open(390)
await c.route(/\/Map-.*\.js/, async (r: any) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue() }) // 지도가 늦게 떠도 자리표시를 누르지 않아야 한다
try {
  await step('고객: 조건을 골라 전문가를 찾는다', async () => {
    await c.goto(CHECK + '/'); await c.locator('.finder').waitFor(); await check(c, 'k1-home', true)
    need(/오픈 기념\s200\.000\s₫\s할인/.test(await c.locator('.intro + .ipromo').innerText()), '홈 배너 아래에 할인 줄이 없음'); await c.locator('.intro + .ipromo').click(); await c.waitForURL(/\/price$/); await c.goBack()
    await c.locator('.quick a[href="/price"]').click(); await c.locator('table.tariff tr').first().waitFor(); await check(c, 'k1-price'); await c.goBack(); await c.locator('.finder').waitFor()
    const part = async () => [await c.locator('.carmap [aria-pressed=true]').innerText(), await c.locator('.ptabs [aria-pressed=true]').innerText(), await c.locator('.part b').innerText(), (await c.locator('.part img:visible').getAttribute('src'))!].join('|')
    const seen = new Set<string>()
    for (let i = 0; i < 5; i++) {
      await c.locator('.ptabs button').nth(i).click(); const byTab = await part(), name = await c.locator('.ptabs button').nth(i).innerText()
      if (!byTab.startsWith(`${i + 1}|${name}|${name}|`)) throw new Error('검수 항목 단추가 맞지 않음: ' + byTab)
      await c.locator('.carmap button').nth((i + 1) % 5).click(); await c.locator('.carmap button').nth(i).click(); if (await part() !== byTab) throw new Error('번호와 단추가 다름: ' + await part())
      seen.add(byTab.split('|')[3]!); await c.locator('.cards').screenshot({ path: `${OUT}/part-${i + 1}.png` })
    }
    if (seen.size !== 5) throw new Error('부품 사진이 항목마다 다르지 않음')
    if ((await c.locator('.quick a').evaluateAll((a: Element[]) => a.map((x) => x.getAttribute('href')))).join() !== '/showroom,/example,/price,/guide,/support') problems.push('바로가기 메뉴가 다름')
    await c.locator('.quick a[href="/guide"]').click(); await c.locator('.howto .rrules dd').first().waitFor(); if (await c.locator('.howto .rrules dd').count() !== 3) problems.push('이용 안내에 환불 규정이 없음'); await c.locator('.howto a[href="/refund"]').click(); await c.locator('.refunds .rrules').nth(1).waitFor(); const rf = await c.locator('.rrules dd').allInnerTexts(); if (rf.join('|').replace(/\s/g, ' ') !== '100% 환불|200.000 ₫ 빼고 환불|환불 없음|100% 환불') problems.push('환불 금액 안내가 다름: ' + rf); await check(c, 'k1-refund'); await c.goBack(); await c.goBack(); await c.locator('.finder').waitFor()
    await pickMake(c, '.finder', 'Toyota')
    await c.locator('.finder select[name=model]').selectOption({ label: 'Vios' })
    if (!(await c.locator('.finder .carprice').innerText()).includes('790.000')) throw new Error('모델을 골라도 검수비가 나오지 않음')
    await c.goto(CHECK + '/price'); await pickMake(c, '.mycar', 'VinFast'); await c.locator('.mycar select[name=model]').selectOption({ label: 'VF 8' })
    const vf8 = await c.locator('.carprice').innerText(); if (!vf8.includes('1.290.000') || !vf8.includes('전기차 전담')) throw new Error('VF 8의 차급이나 가격이 다름: ' + vf8)
    if (!vf8.includes('1.490.000')) problems.push('고른 차에 정상가가 없음: ' + vf8)
    const shown = await c.locator('.classes del').allInnerTexts(); if (shown.map((x: string) => x.replace(/[^\d.]/g, '')).join() !== '990.000,1.190.000,1.490.000,2.090.000') problems.push('정상가가 다름: ' + shown); if (!/A~D등급\s200\.000\s₫\s할인/.test(await c.locator('.off').innerText())) problems.push('할인 표시가 없음'); await c.getByText('본 프로모션은 종료 전 사전 안내드립니다.').waitFor()
    if ((await c.locator('.tariff').innerText()).includes('Vios')) throw new Error('가격표에 차종이 남아 있음')
    await c.locator('.classcars summary').first().click(); await check(c, 'k2-price', true)
    await pickMake(c, '.mycar', 'Porsche'); await c.locator('.mycar select[name=model]').selectOption({ label: '911' }); await c.locator('.carprice a').waitFor()
    await c.locator('main .btn.wide').click(); await c.locator('.note.warn').waitFor()
    await c.goto(CHECK); await pickMake(c, '.finder', 'Toyota'); await c.locator('.finder select[name=model]').selectOption({ label: 'Vios' })
    await c.locator('.finder select[name=region]').selectOption('5')
    await c.locator('.finder input[name=date]').fill(new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10))
    await c.locator('.finder button[type=submit]').click(); await c.locator('.expert').first().waitFor(); await check(c, 'k2-experts', true)
    const shows = async (want: number, why: string) => { await c.waitForFunction((n: number) => document.querySelectorAll('.expert').length === n, want, { timeout: 5000 }).catch(() => { throw new Error(why) }) }
    const searched = c.url(); if ((await c.locator('.chosen button').count()) !== 2) throw new Error('고른 차와 날짜가 보이지 않음')
    await c.locator('.chosen button').first().click(); await c.locator('.chosen button').nth(1).waitFor({ state: 'detached' }); await c.locator('.chosen button').click()
    await c.locator('.picks select[name=region]').selectOption(''); await shows(3, '조건을 빼도 전문가가 모두 나오지 않음'); if (await c.locator('.chosen button').count()) throw new Error('뺀 조건이 되살아남'); await check(c, 'k2-all', true)
    await pickMake(c, '.picks', 'Ford'); await shows(1, '제조사로 걸러지지 않음')
    await pickMake(c, '.picks', 'Kia'); await c.locator('.state .btn').click(); await shows(3, '조건 지우기가 안 됨')
    if (!(await c.evaluate(() => [...document.querySelectorAll('.expert')].every((x) => x.querySelector('img.face'))))) throw new Error('사진이 없는 데모 전문가가 있음')
    await c.locator('.sorts button').click(); await shows(1, '전기차로 걸러지지 않음')
    await c.goto(CHECK); await c.locator('.xcard').first().waitFor()
    for (const [city, n] of [['하노이', 1], ['호찌민', 2]] as const) { await c.locator('.pills button', { hasText: city }).click(); if ((await c.locator('.xcard').count()) !== n) throw new Error('홈의 도시 단추: ' + city) }
    await c.goto(searched); await c.locator('.expert').first().waitFor()
    await c.locator('.expert').first().click(); await c.locator('.dock').waitFor(); await c.waitForLoadState('networkidle')
    expertPath = new URL(c.url()).pathname
    if ((await c.locator('.gear img').count()) !== 3 || (await c.locator('.facts > div').count()) !== 3 || (await c.locator('.srow .maker').count()) !== (await c.locator('.srow:not(.gear) li').count())) throw new Error('프로필의 장비나 숫자가 빠짐')
    await check(c, 'k3-expert', true); await c.locator('.fold summary').first().click(); await c.locator('.fold .tariff').waitFor()
    const wt = (await c.locator('.worktime > div').allInnerTexts()).map((x: string) => x.replace(/\s+/g, ' ')).join('|'); if (wt !== '월~토 08:00 – 18:00|일요일 08:00 – 12:00') problems.push('활동 시간 묶음이 다름: ' + wt)
    const heard = c.locator('.heard'); if (await heard.count()) { if ((await heard.locator('.creview').count()) !== 1) throw new Error('후기가 처음부터 다 보임'); const more = heard.locator('.link'); if (await more.count()) { await more.click(); if ((await heard.locator('.creview').count()) < 2) throw new Error('전체 보기를 눌러도 후기가 그대로임') } }
    await check(c, 'k3-expert-open', true)
  })
  await step('고객: 위치로 지역을 저절로 고른다', async () => {
    const cat = await c.evaluate(async () => (await fetch('/api/check/catalog')).json()), exp = expertPath.split('/').pop()!.split('?')[0]
    const at = async (lat: number, lng: number, allow = true) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR', serviceWorkers: 'block', geolocation: { latitude: lat, longitude: lng }, permissions: allow ? ['geolocation'] : [] }), p = await ctx.newPage()
      p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
      const sent: string[] = []; p.on('request', (r: any) => sent.push(r.url() + (r.postData() ?? '')))
      await ctx.addInitScript(([k, m]: string[]) => { localStorage.setItem('lang', 'ko'); if (!sessionStorage.getItem(k)) sessionStorage.setItem(k, JSON.stringify({ model: m })) }, ['check-trip', String(cat.models[0].id)])
      return { p, sent }
    }
    const book = async (lat: number, lng: number, allow: boolean, say: RegExp, picked: boolean) => {
      const { p, sent } = await at(lat, lng, allow); await p.goto(`${CHECK}/book/${exp}?step=2`); await p.locator('.nearby small', { hasText: say }).waitFor().catch(() => problems.push('위치 안내가 다름: ' + say))
      need(!!(await p.locator('select[name=region]').inputValue()) === picked, `위치로 고른 지역이 다름: ${say}`); need(!sent.some((x) => x.includes(String(lat))), '위치 좌표를 서버로 보냄')
      if (picked) { await check(p, 'k5-near'); for (const v of await p.locator('select[name=region] option').evaluateAll((l: any[]) => l.map((o) => o.value).filter(Boolean))) await p.locator('select[name=region]').selectOption(v); await p.locator('select[name=region]').waitFor() }
      await p.context().close()
    }
    const home = async () => { const { p } = await at(10.7725, 106.698); await p.goto(CHECK); await p.locator('.finder .nearby small', { hasText: '1군' }).waitFor().catch(() => problems.push('홈에서 위치로 지역을 고르지 못함')); await check(p, 'k1-near'); await p.context().close() }
    await Promise.all([book(10.7725, 106.698, true, /1군/, true), book(21.0287, 105.8524, true, /가지 않는 지역/, false), book(37.5665, 126.978, true, /서비스 지역 밖/, false), book(10.7725, 106.698, false, /확인할 수 없습니다/, false), home()])
  })
  await step('고객: 맞는 날이 없어도 전문가가 나오고, 넣은 것을 다시 묻지 않는다', async () => {
    const p = await open(390), today = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10)
    // 오늘은 시각에 따라 빈 시간이 있을 수 있어 서버 답만 날짜를 푼 것으로 바꾼다
    await p.route('**/api/check/experts?**', async (r: any) => {
      const u = r.request().url(); if (u.includes('raw=1') || !u.includes('date=')) return r.continue()
      const j = await p.evaluate(async (x: string) => (await fetch(x)).json(), u.replace(/&?date=[^&]*/, '') + '&raw=1'), day = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10)
      await r.fulfill({ json: { eased: ['date'], experts: j.experts.map((e: any) => ({ ...e, first_day: day })) } })
    })
    await p.goto(CHECK); await pickMake(p, '.finder', 'Toyota'); await p.locator('.finder select[name=model]').selectOption({ label: 'Vios' }); await p.locator('.finder select[name=region]').selectOption('5'); await p.locator('.finder input[name=date]').fill(today); need(!await p.locator('.finder input[name=mode]').count(), '홈에서 검수 방식을 물음')
    await p.locator('.finder button[type=submit]').click(); await p.locator('.expert .firstday').first().waitFor(); need((await p.locator('.elist .note').innerText()).includes('예약할 수 있는 전문가가 없습니다'), '다른 날을 보여 주는 이유가 없음'); await check(p, 'k2-eased', true)
    await p.locator('.tabs a').first().click(); await p.locator('.finder').waitFor(); need(await p.locator('.finder input[name=date]').inputValue() === today && await p.waitForFunction(() => !!(document.querySelector('.finder select[name=model]') as any)?.value).then(() => true, () => false), '홈으로 돌아오면 넣은 것이 사라짐')
    await p.locator('.tabs a').nth(1).click(); await p.locator('.chosen button').nth(1).waitFor()
    const first = await p.locator('.expert').first().getAttribute('href'); await p.locator('.expert').first().click(); await p.locator('.dock .btn').click(); await p.locator('.kept', { hasText: 'Vios' }).waitFor(); need(!await p.locator('select[name=model]').count(), '고른 차를 다시 물음')
    need(await p.locator('.mdpick input[value=accompany]').isChecked(), '처음 검수 방식이 동행이 아님'); need(!await p.locator('input[name=year], input[name=mileage], select[name=fuel]').count(), '예약할 때 연식이나 주행거리를 물음'); await p.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {}); await p.evaluate(() => { (navigator.clipboard as any).readText = async () => 'Vios 2020 https://chotot.com/1 giá tốt' }); await p.locator('.linkbox button').click(); need(await p.locator('input[name=listing_url]').inputValue() === 'https://chotot.com/1', '복사한 주소를 붙여 넣지 못함'); await check(p, 'k4-kept'); await p.locator('.dock .btn').click(); await p.locator('.kept').waitFor(); need(!await p.locator('select[name=region]').count(), '고른 지역을 다시 물음')
    await p.locator('input[name=address]').fill('12 Lê Lợi, Quận 7'); await p.locator('input[name=seller_agreed]').check(); await check(p, 'k5-kept', true)
    // 다른 전문가를 골라도 차와 장소가 남는다
    await p.goto(CHECK + '/experts'); await p.locator('.expert').nth(1).waitFor(); need(await p.locator('.expert').nth(1).getAttribute('href') !== first, '전문가가 하나뿐임'); await p.locator('.expert').nth(1).click(); await p.locator('.dock .btn').click()
    need(await p.locator('input[name=listing_url]').inputValue() === 'https://chotot.com/1', '전문가를 바꾸면 판매 글을 다시 물음'); await p.locator('.dock .btn').click(); need(await p.locator('input[name=address]').inputValue() === '12 Lê Lợi, Quận 7', '전문가를 바꾸면 주소를 다시 물음')
    await p.locator('.kept .link').click(); await p.locator('select[name=region]').waitFor()
    // 다른 차를 고르면 앞차의 정보는 남기지 않는다
    await p.goto(CHECK); await p.locator('.finder select[name=model]').selectOption({ index: 1 }); need(await p.evaluate(() => { const v = JSON.parse(sessionStorage.getItem('check-trip')!); return !v.listing_url && !v.address && !v.seller_agreed }), '앞차의 정보가 다른 차에 남음'); await p.context().close()
  })
  await step('고객: 로그아웃이면 로그인을 안내하고, 로그인하면 이름과 예약이 바로 나온다', async () => {
    const p = await open(390); await p.goto(CHECK + '/'); await p.locator('.top .topacct', { hasText: '로그인' }).waitFor(); need(!await p.locator('.lang').count(), '홈에 언어 버튼이 남음')
    await p.goto(CHECK + '/bookings'); await p.getByText('로그인하면 내 예약을 볼 수 있습니다').waitFor(); await check(p, 'k0-signed-out')
    await p.getByRole('link', { name: '로그인', exact: true }).click(); await p.locator('.wbtn.zalo').waitFor(); need(await p.locator('.signin .wbtn').count() === 2 && !await p.locator('input').count(), '고객 로그인이 잘로와 이메일 둘이 아님'); await check(p, 'k0-login'); await mailLogin(p, 'khach2@demo.care'); await p.locator('.mcard').first().waitFor()
    await p.goto(CHECK + '/bookings'); await p.locator('.mcard').first().waitFor(); need(!await p.locator('input').count(), '로그인했는데 다시 인증을 요구함')
    const name = await p.evaluate(async () => (await (await fetch('/api/me')).json()).user.name)
    await p.goto(CHECK + '/'); await p.locator('.top .topacct', { hasText: name }).getByText('로그인 중').waitFor(); await check(p, 'k0-home-in'); await p.context().close()
  })
  await step('고객: 모비로 앱의 코드로 자동 로그인하고, 회원이 아니면 앞사람의 로그인을 끝낸다', async () => {
    const p = await open(390), sent: string[] = []
    // 모비로 서버가 아직 없으므로 코드를 확인하는 부분만 실제 로그인으로 바꿔 끼운다
    await p.route('**/api/auth/mobiro', async (r: any) => {
      sent.push(r.request().postDataJSON().code)
      if (sent.length > 1) return r.fulfill({ status: 409, json: { error: 'signup_required' } })
      await p.evaluate((password: string) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'khach2@demo.care', password }) }).then((x) => x.text()), PW); return r.fulfill({ json: { ok: true } })
    })
    await p.goto(CHECK + '/bookings#mobiro_code=abcdefghijklmnop1234'); await p.locator('.mcard').first().waitFor(); need(!p.url().includes('mobiro_code'), '코드가 주소에 남음')
    await p.goto(CHECK + '/legal'); await p.goto(CHECK + '/#mobiro_code=abcdefghijklmnop5678'); await p.locator('.signin .wbtn').first().waitFor()
    need(sent.join() === 'abcdefghijklmnop1234,abcdefghijklmnop5678', '코드를 한 번씩 보내지 않음: ' + sent); need(await p.evaluate(async () => (await (await fetch('/api/me')).json()).user === null), '앞사람의 로그인이 남음'); await p.context().close()
  })
  await step('고객: 비회원으로 4단계를 채우고 로그인해 신청한다', async () => {
    await c.locator('.dock .btn').click()
    need(await c.locator('.mdpick input[value=accompany]').isChecked(), '처음 검수 방식이 동행이 아님'); await c.locator('.mdpick input[value=proxy]').check(); await check(c, 'k4-vehicle'); await c.locator('.dock .btn').click()
    await c.locator('input[name=address]').fill('99 Nguyễn Thị Thập'); need(!await c.locator('input[name=seller_name], input[name=seller_phone]').count(), '예약할 때 판매자 정보를 물음'); need(!await c.locator('.map').count(), '예약 화면에 지도가 있음'); await c.locator('input[name=seller_agreed]').check(); await c.locator('input[name=contract]').check(); await check(c, 'k5-place', true); await c.locator('.dock .btn').click()
    await c.locator('.bcal .dates button').first().waitFor(); const free = c.locator('.bcal .dates button:not(:disabled)'); await c.getByRole('button', { name: '다음 달' }).click(); await free.nth(2).click(); await c.locator('.slots button:not(:disabled)').first().waitFor(); need(!await c.locator('.chosen-time').count(), '날짜를 바꿨는데 시간이 남음')
    const picked = await c.locator('.bcal .dates [aria-pressed=true]').getAttribute('aria-label'); await c.locator('.slots button:not(:disabled)').nth(1).click(); need((await c.locator('.chosen-time').innerText()).includes(picked!), '고른 날과 요약이 다름'); await check(c, 'k6-time', true)
    await c.setViewportSize({ width: 320, height: 700 }); await check(c, 'k6-time-320', true); await c.setViewportSize({ width: 768, height: 900 }); await check(c, 'k6-time-768', true); await c.setViewportSize({ width: 390, height: 844 })
    await c.goBack(); if (await c.locator('input[name=address]').inputValue() !== '99 Nguyễn Thị Thập') problems.push('뒤로 가면 입력이 사라짐')
    await c.locator('.dock .btn').click(); await c.locator('.slots [aria-pressed=true]').waitFor(); await c.locator('.dock .btn').click()
    await c.locator('.breakdown').waitFor(); need((await c.locator('dl.info').innerText()).includes('대리 검수'), '신청 내용에 검수 방식이 다름'); await check(c, 'k7-confirm', true)
    await mailLogin(c, 'khach@demo.care')
    // 예약 조건 한 줄에 동의해야 신청된다
    const ag = c.locator('#book .agree'); await ag.waitFor(); need(await ag.locator('input').count() === 1 && await ag.locator('b.must').count() === 1, '예약 동의가 한 줄이 아님')
    await c.locator('.dock .btn').click(); await c.waitForTimeout(400); need(/\/book\//.test(c.url()), '동의 없이 신청됨')
    await ag.locator('.see').click(); await c.locator('dialog .legal h3').nth(8).waitFor(); await c.keyboard.press('Escape'); await c.locator('dialog.sheet').waitFor({ state: 'detached' })
    await ag.locator('input').check(); await ag.scrollIntoViewIfNeeded(); await check(c, 'k7-agree', true); await c.setViewportSize({ width: 320, height: 700 }); await check(c, 'k7-agree-320', true); await c.setViewportSize({ width: 390, height: 844 })
    await c.locator('.dock .btn').click(); await c.waitForURL(/bookings\/[0-9a-f-]{36}/); await c.getByText('전문가 응답 대기').first().waitFor(); await check(c, 'k8-requested', true)
    bookingPath = new URL(c.url()).pathname
  })
  await step('화면 크기와 두 언어', async () => {
    await c.goto(CHECK + '/guide'); await c.locator('.gprep').first().waitFor(); if (await c.locator('.glooks > div').count() !== 5 || await c.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('.gmodes img')].some((i) => !i.naturalWidth))) problems.push('이용 안내의 그림이나 검수 항목이 빠짐')
    await c.goto(CHECK + '/'); await c.locator('.job.card.now').waitFor(); { const h = (await c.locator('.job.card.now').boundingBox())!.height, x = await c.locator('.job.card.now .grow').evaluate((e: HTMLElement) => e.children.length); need(h <= 96 && x === 3, `홈의 진행 중인 검수 카드가 세 줄이 아님 ${h} ${x}`) }
    await c.goto(CHECK + '/bookings'); await c.locator('.mcard').first().waitFor(); const mc = await c.locator('.mgroup').first().innerText(); if (!mc.includes('진행 중인 검수') || !mc.includes('Toyota Vios') || !mc.includes('1.090.000')) problems.push('내 예약 카드 내용이 다름: ' + mc); await check(c, 'k8-mine', true)
    const urls = ['/', '/guide', '/refund', '/price', '/experts', expertPath, '/bookings', '/me', '/support', '/notifications', '/legal', bookingPath]
    const state = await c.context().storageState()
    await Promise.all(([[320, 'vi'], [390, 'vi'], [768, 'ko'], [1280, 'ko']] as const).map(async ([w, lang]) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, storageState: state, serviceWorkers: 'block' })
      await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
      const p = await ctx.newPage()
      p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
      for (const u of urls) { await p.goto(CHECK + u); await p.locator('.tabs, .profile .dock').first().waitFor(); if (u === '/') { await p.waitForFunction(() => (document.querySelector('.intro img') as HTMLImageElement).naturalWidth === 2000); need(await p.evaluate(() => { const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), b = r('.intro'), x = r('.intro > div'); return x.top >= b.top + 8 && x.bottom <= b.bottom - 8 && r('.intro h1').right <= b.left + b.width * .53 && r('.intro p').right <= b.left + b.width * .53 }), `${w} 배너 글자가 사진과 겹치거나 넘침`) } await check(p, `k-${w}-${u.replace(/\W+/g, '_').slice(0, 12)}`, u === '/') }
      await ctx.close()
    }))
  })
  await step('전문가: 가입 신청과 심사 상태', async () => {
    const n = await open(360); await n.goto(CHECK + '/expert'); await mailLogin(n, 'khach2@demo.care'); await n.getByRole('button', { name: '신청서 작성하기' }).click()
    await n.getByLabel(/^자기소개/).waitFor(); await check(n, 'e0-start', true); const tab = (x: string) => n.locator('.tabs').getByText(x, { exact: true }).click()
    // 신청 전에도 메뉴마다 제 화면이 나오고, 오가도 적은 내용이 남는다
    await tab('예약'); await n.getByText('새로 접수된 예약이 없습니다').waitFor(); need(!await n.getByRole('tab').count(), '예약 탭에 접수 말고 다른 단계가 보임'); await tab('진행'); for (const [x, w] of [['완료', '완료한 예약이 없습니다'], ['취소', '취소된 예약이 없습니다'], ['전체 이력', '조건에 맞는 이력이 없습니다']]) { await n.getByRole('tab', { name: x }).click(); await n.getByText(w).waitFor() } await n.getByRole('tab', { name: '진행' }).click(); await n.getByText('진행 중인 예약이 없습니다').waitFor(); await tab('내 정보'); await n.getByText('정산 계좌').waitFor(); await check(n, 'e0-me'); await n.getByText('신청서 작성', { exact: true }).click(); await n.getByLabel(/^자기소개/).fill('엔진과 차체를 꼼꼼히 봅니다.'); await n.getByLabel(/정비 경력/).fill('3'); await n.getByLabel(/근무처/).fill('수입차 정비소 9년'); await n.getByLabel(/자격증 이름/).fill('자동차정비기능사 2015'); await check(n, 'e1-apply', true)
    await tab('내 정보'); await n.getByText('활동 지역과 시간').click(); await n.getByRole('heading', { name: '활동 지역' }).waitFor(); need(!await n.getByLabel(/^자기소개/).count(), '지역 메뉴에 신청서가 나옴')
    await n.locator('main [type=submit]').click(); await n.getByText('활동 지역을 하나 이상').waitFor(); await n.locator('.aform summary').first().click(); await n.locator('.fee input[type=checkbox]').nth(1).check(); await n.locator('.fee > input').fill('50000')
    await n.locator('input[type=date]').fill('2027-02-05'); await n.getByRole('button', { name: '추가', exact: true }).click(); await check(n, 'e1-schedule', true); await n.locator('main [type=submit]').click(); await n.getByText('신청서를 낼 때 함께').waitFor()
    await tab('정산'); await n.getByText('이곳에 정산 내역이 나와요').waitFor(); await tab('내 정보'); await n.getByText('정산 계좌').click(); await n.getByRole('heading', { name: '받을 계좌' }).waitFor(); await n.getByLabel('은행 이름').selectOption({ label: 'Vietcombank' }); await n.getByLabel('계좌번호').fill('0011 2233'); await n.getByLabel('예금주').fill('NGUYEN A'); await check(n, 'e1-bank', true); await n.locator('main [type=submit]').click()
    await tab('예약'); await tab('내 정보'); await n.getByText('저장했어요', { exact: true }).nth(1).waitFor(); await tab('홈'); need(await n.getByLabel(/정비 경력/).inputValue() === '3', '메뉴를 오가면 신청서가 지워짐')
    // 예시와 긴 글이 칸 안에 다 보인다
    const boxes = n.locator('.aform .grow > textarea'), kept = [await boxes.nth(0).inputValue(), await boxes.nth(1).inputValue()], long = '토요타 하노이 서비스센터에서 엔진과 변속기를 맡은 정비사로 일함 (2015~2023)'
    for (const text of ['', long]) { for (const k of [0, 1]) await boxes.nth(k).fill(text); for (const w of [390, 360, 320]) { await n.setViewportSize({ width: w, height: 844 }); need(await boxes.evaluateAll((l: HTMLTextAreaElement[]) => l.every((e) => e.scrollHeight <= e.clientHeight + 1)), `${w}: 경력 칸의 ${text ? '긴 글' : '예시'}이 잘림`) } }
    for (const k of [0, 1]) await boxes.nth(k).fill(kept[k]!)
    await n.setViewportSize({ width: 390, height: 844 }); const allOf = n.locator('.aform').getByRole('button', { name: '전 브랜드', exact: true }), one = n.locator('.aform').getByRole('button', { name: 'Toyota', exact: true })
    await one.click(); await allOf.click(); need(await allOf.getAttribute('aria-pressed') === 'true' && await one.getAttribute('aria-pressed') === 'false', '전 브랜드를 골라도 낱개가 남음'); await check(n, 'e1-all-brands', true); await one.click(); need(await allOf.getAttribute('aria-pressed') === 'false' && await one.getAttribute('aria-pressed') === 'true', '낱개를 골라도 전 브랜드가 남음'); await one.click()
    await n.getByRole('button', { name: '추가', exact: true }).click(); need(await n.locator('.sheet .chip').count() > 25, '차종 목록의 제조사가 나오지 않음'); await n.locator('.sheet').getByRole('button', { name: 'Kia' }).click(); await check(n, 'e1-brands'); await n.getByRole('button', { name: '선택 완료' }).click()
    need(await n.locator('.aform').getByRole('button', { name: 'Kia', pressed: true }).count() === 1, '고른 제조사가 표시되지 않음')
    await n.getByRole('button', { name: '도장 두께 측정기' }).click(); await n.getByRole('switch', { name: '전기차 검수 가능' }).check(); await n.locator('.aform .agree .all input').check(); await n.locator('.aform .pledge input').check()
    await n.getByRole('button', { name: '심사 신청하기' }).click(); await n.getByText('정비 자격증 또는 경력증명서를 올려 주세요').waitFor()
    await n.locator('input[type=file][multiple]').first().setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
    await n.locator('.thumb').waitFor(); await check(n, 'e1-filled', true); await n.getByRole('button', { name: '심사 신청하기' }).click()
    await n.getByText('승인을 기다리고 있어요').waitFor(); need(await n.locator('.pwait [aria-current=step]').innerText() === '신청서 접수' && !await n.locator('.phero').count(), '승인 전에 홈이 나옴'); await n.getByText('전문가 신청 정보가 없습니다').waitFor({ state: 'detached', timeout: 3000 }); await check(n, 'e2-applied', true); need(!await n.getByText('활동 지역과 시간을 등록해야').count(), '함께 낸 지역이 저장되지 않음')
    await tab('내 정보'); await n.getByText('지역 1곳').waitFor(); await n.getByText(/Vietcombank \*{4}2233/).click(); await n.getByText(/Vietcombank, 00112233/).waitFor(); await check(n, 'e2-bank', true); await n.context().close()
  })
  await step('전문가: 새 예약을 수락하고 일정을 저장한다', async () => {
    const e = await open(360); await e.goto(CHECK + '/expert'); await mailLogin(e, 'chuyengia1@demo.care')
    await e.locator('.job').first().waitFor(); await e.getByText('활동 중', { exact: true }).waitFor(); await check(e, 'e3-home', true); for (const [x, w] of [['진행', '진행 중인 예약이 없습니다'], ['완료', '완료한 예약이 없습니다'], ['취소', '취소된 예약이 없습니다']]) { await e.getByRole('tab', { name: x }).click(); await e.getByText(w).waitFor() } await e.getByRole('tab', { name: '접수' }).click(); need(!await e.locator('.psort').count(), '예약이 하나인데 정렬 단추가 보임'); await e.locator('.job').first().click()
    await e.getByText('확정되면 주소와 연락처가 보입니다').waitFor(); await check(e, 'e4-request', true)
    if ((await e.locator('body').innerText()).includes('99 Nguyễn')) problems.push('확정 전에 주소가 보임')
    await e.getByRole('button', { name: '수락하기' }).click(); await e.getByText('입금 대기').first().waitFor(); await check(e, 'e5-accepted')
    const sw = (u: string) => e.evaluate((x: string) => fetch(x).then((r) => r.text()), u); need((await sw('/sw.js')).includes('check-v'), '일꾼 파일이 제자리에 없음')
    // 전에 깔린 일꾼(서비스 워커)과 저장된 옛 화면은 앱이 치운다. 현장 준비를 한 전문가에게만 둔다
    const w = await browser.newContext({ locale: 'ko-KR' }), wp = await w.newPage(); await wp.goto(new URL('/api/health', CHECK)+ ''); await wp.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; await (await caches.open('check-v6')).put('/pro', new Response('옛 화면')) })
    await wp.goto(CHECK + '/expert'); await wp.waitForFunction(async () => !(await navigator.serviceWorker.getRegistrations()).length && !(await caches.keys()).length).catch(() => problems.push('전에 깔린 일꾼이나 옛 화면이 남음')); await w.close()
    // 열어 둔 창에 새 버전이 올라오면 저절로 한 번만 다시 열고, 적던 것이 있으면 그대로 둔다. 어느 쪽도 알림 줄은 없다
    let opened = 0; const count = (r: any) => { if (r.isNavigationRequest()) opened++ }
    await e.route('**/expert', async (r: any) => r.request().isNavigationRequest() ? r.continue() : r.fulfill({ contentType: 'text/html', body: '<script src="/assets/new.js"></script>' }))
    await e.goto(CHECK + '/expert/payouts').catch(() => {}); await e.evaluate(() => sessionStorage.removeItem('updated')); e.on('request', count); await e.goto(CHECK + '/expert/payouts').catch(() => {}); await e.locator('.pseg').waitFor(); await e.waitForTimeout(1200); need(opened === 2, `열고 나서 새 버전으로 ${opened - 1}번 다시 열림`); need(!await e.locator('.renew').count(), '새 버전 알림 줄이 남음')
    await e.unroute('**/expert'); await e.goto(CHECK + '/expert/schedule'); await e.locator('.hour').first().waitFor(); await e.evaluate(() => sessionStorage.removeItem('updated')); await e.locator('.hour input[type=checkbox]').first().click(); await e.waitForTimeout(10_200); opened = 0
    await e.route('**/expert', (r: any) => r.request().isNavigationRequest() ? r.continue() : r.fulfill({ contentType: 'text/html', body: '<script src="/assets/new.js"></script>' })); await e.evaluate(() => dispatchEvent(new Event('focus'))); await e.waitForTimeout(800); need(!opened && !await e.locator('.renew').count(), '적는 중에 다시 열리거나 알림 줄이 나옴')
    await e.evaluate(() => sessionStorage.removeItem('updated')); await e.unroute('**/expert'); e.off('request', count)
    await e.goto(CHECK + '/expert/schedule'); await e.locator('.hour').first().waitFor(); await check(e, 'e6-schedule', true); await e.locator('main button[type=submit]').click(); await e.locator('.toast:not(.bad)').waitFor()
    await e.goto(CHECK + '/expert/profile'); await e.locator('.apply .pid').waitFor(); const was = await e.locator('.pid .face').getAttribute('src'); await e.locator('.pid input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); await e.locator('.toast:not(.bad)').waitFor(); await e.waitForFunction((was: string | null) => { const i = document.querySelector<HTMLImageElement>('.pid img.face'); return i?.complete && i.naturalWidth > 0 && i.getAttribute('src') !== was }, was); await check(e, 'e7-me', true); await e.goto(CHECK + '/expert/profile/edit'); await e.locator('form.aform').waitFor(); await check(e, 'e7-profile', true); await e.goto(CHECK + '/expert/notifications'); await e.locator('.nlist > *').first().waitFor(); await check(e, 'e8-alerts'); await e.context().close()
    await c.goto(CHECK + bookingPath); await c.locator('.payslip img').waitFor(); await c.locator('.paystat .pc-before', { hasText: '입금 확인 전' }).waitFor(); await check(c, 'k9-pay', true)
    await c.getByRole('button', { name: '입금했어요' }).click(); await c.locator('.paystat .pc-checking', { hasText: '입금 확인 중' }).waitFor(); await check(c, 'k9-told', true)
  })
  await step('관리자: 입금 확인, 전문가 취소, 환불', async () => {
    const CARE = CHECK.replace('check.', '')
    const a = await open(1280, 860); await a.goto(CARE + '/admin/'); await mailLogin(a, 'admin@demo.care')
    const code = /\d{8}-\d{3,}/.exec(await c.locator('main').innerText())![0], mine = () => a.locator('.xbcard', { hasText: code })
    // 관리자도 열어 둔 창이 새 버전으로 저절로 한 번 바뀐다
    const updates = async (p: any) => { let n = 0; const count = (r: any) => { if (r.isNavigationRequest()) n++ }; await p.route('**/admin', (r: any) => r.request().isNavigationRequest() ? r.continue() : r.fulfill({ contentType: 'text/html', body: '<script src="/assets/new.js"></script>' })); await p.waitForTimeout(10_200); p.on('request', count); await p.evaluate(() => dispatchEvent(new Event('focus'))); await p.waitForTimeout(1500); p.off('request', count); await p.unroute('**/admin'); need(n === 1, `관리자가 새 버전으로 ${n}번 다시 열림`); await p.locator('.todo').first().waitFor() }
    await a.goto(CARE + '/admin/check'); await a.locator('.todo').first().waitFor(); await a.locator('.ksum a').nth(3).waitFor(); await check(a, 'a1-todo'); await updates(a); await a.locator('.todo a', { hasText: '입금 확인' }).click()
    await mine().click(); await a.locator('.ledger').first().waitFor(); await check(a, 'a2-booking', true)
    need((await a.locator('.xbhero').innerText()).includes('대리 검수'), '관리자 상세에 검수 방식이 없음'); if (!(await a.locator('.xbhero').innerText()).includes('1.090.000')) problems.push('받을 금액이 보이지 않음')
    need(/^\S.* \d{6,}/.test(await a.getByLabel(/입금 받은 계좌/).inputValue()), '회사 계좌가 채워지지 않음'); await a.getByLabel(/거래번호/).fill('FT-UI-1'); await a.getByRole('button', { name: '입금 확인', exact: true }).click(); await a.locator('.toast:not(.bad)').waitFor()
    await c.goto(CHECK + bookingPath); await c.getByText('예약 확정').first().waitFor(); await c.locator('.paystat .pc-done', { hasText: '입금 확인 완료' }).waitFor(); need(/확인된 입금액\s+1\.090\.000/.test(await c.locator('.paystat').innerText()), '확인된 입금액이 보이지 않음'); await check(c, 'k10-confirmed', true)
    const e = await open(360); await e.goto(CHECK + '/expert'); await mailLogin(e, 'chuyengia1@demo.care'); await e.goto(CHECK + '/expert' + bookingPath)
    await e.getByText('99 Nguyễn').waitFor(); need((await e.locator('.bhead').innerText()).includes('대리 검수'), '전문가 상세에 검수 방식이 없음'); await check(e, 'e9-confirmed', true)
    await e.getByRole('button', { name: '예약 취소' }).click(); await e.locator('dialog textarea, [role=dialog] textarea').fill('차가 고장 났습니다'); await e.locator('dialog button[type=submit], [role=dialog] button[type=submit]').click(); await e.getByText('취소됨').first().waitFor(); await e.context().close()
    await c.reload(); await c.getByLabel(/환불받을 계좌/).fill('VCB 0123456 KHACH DEMO'); await c.locator('main form button[type=submit]').first().click(); await c.locator('.toast:not(.bad)').waitFor()
    await a.goto(CARE + '/admin/check/bookings?status=cancelled'); await mine().click()
    await a.getByText('VCB 0123456 KHACH DEMO').waitFor(); if (await a.getByLabel(/환불한 금액/).inputValue() !== '1.090.000') problems.push('남은 환불액이 채워지지 않음')
    await a.getByLabel(/거래번호/).fill('FT-UI-2'); await a.getByRole('button', { name: '환불 등록' }).click()
    await a.locator('input[type=password]').fill(PW); await a.locator('input[type=password]').locator('xpath=ancestor::form').locator('button[type=submit]').click(); await a.locator('.toast:not(.bad)').waitFor()
    await a.locator('.xbhero', { hasText: '환불 완료' }).waitFor(); await a.locator('.xback').click(); await mine().filter({ hasText: '환불 완료' }).waitFor() // 남은 환불액이 없어진다
    await c.reload(); await c.getByText('환불 완료').first().waitFor(); await check(c, 'k11-refunded', true)
    // 전문가가 취소한 예약은 차와 장소를 다시 적지 않고 다른 전문가에게 신청한다
    await c.getByRole('link', { name: '다른 전문가 찾기' }).click(); await c.locator('.expert').first().click(); await c.locator('.dock .btn').click(); await c.locator('.kept', { hasText: 'Vios' }).waitFor()
    await c.locator('.dock .btn').click(); need(await c.locator('input[name=address]').inputValue() === '99 Nguyễn Thị Thập', '다시 찾을 때 주소를 다시 물음')
    for (const [n, u] of [['a3-experts', 'experts'], ['a4-bookings', 'bookings'], ['a5-prices', 'prices'], ['a6-settings', 'settings']]) { await a.goto(`${CARE}/admin/check/${u}`); await a.locator('h1').waitFor(); await check(a, n) }
    await a.goto(CARE + '/admin/check/experts'); await a.locator('.xpcard').first().click(); await a.locator('.xhero').waitFor(); await check(a, 'a7-expert', true)
    await a.goto(CARE + '/admin/check/bookings'); await mine().click(); await a.locator('.ledger').first().waitFor(); await check(a, 'a8-ledger', true)
    await a.getByLabel(/지급할 출장비/).fill('50000'); await a.locator('form', { has: a.getByRole('button', { name: '출장비 저장' }) }).getByLabel(/사유/).fill('현장에 도착함'); await a.getByRole('button', { name: '출장비 저장' }).click(); await a.getByText('출장비 50.000 ₫ 포함').first().waitFor({ timeout: 8000 }).catch(() => problems.push('출장비가 저장되지 않음')); await check(a, 'a8-trip', true)
    await a.setViewportSize({ width: 390, height: 844 }); for (const u of ['', '/bookings', '/prices', '/settings']) { await a.goto(`${CARE}/admin/check${u}`); await a.locator('h1').waitFor(); await check(a, 'a9-m' + u.replace('/', '-')) }
    // 할인을 끄면 고객 화면에 정상가만 남고, 마지막 날을 넣으면 날짜가 보인다
    const promo = a.locator('.panel.promo'), see = await open(390); await a.goto(CARE + '/admin/check/prices'); await promo.getByLabel(/할인하기/).uncheck(); await promo.getByRole('button', { name: '저장' }).click(); await promo.getByText('할인 안 함').waitFor()
    await see.goto(CHECK + '/price'); await see.locator('.classes').waitFor(); need(!await see.locator('.classes del').count() && !await see.locator('.off').count() && (await see.locator('.classes').innerText()).includes('990.000'), '할인을 꺼도 정상가로 안 바뀜'); await check(see, 'k2-price-off'); await see.goto(CHECK + '/'); await see.locator('.finder').waitFor(); await see.waitForLoadState('networkidle'); need(!await see.locator('.ipromo').count(), '할인을 꺼도 홈에 표시가 남음'); await see.goto(CHECK + '/price')
    const last = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10); await promo.getByLabel(/할인하기/).check(); await promo.getByLabel(/마지막 날/).fill(last); await promo.getByRole('button', { name: '저장' }).click(); await promo.getByText('할인 중', { exact: true }).waitFor(); await see.reload(); await see.getByText(/할인은 .*까지입니다/).waitFor(); await check(a, 'a9-promo')
    await promo.getByLabel(/마지막 날/).fill(''); await promo.getByRole('button', { name: '저장' }).click(); await promo.getByText(/까지입니다/).waitFor({ state: 'detached' })
    const care = await open(390); await care.goto(CARE); const to = await care.locator('.cats a', { hasText: '구매 전 점검' }).getAttribute('href'); if (!to?.startsWith(CHECK)) problems.push('Care 홈이 CHECK로 연결되지 않음: ' + to)
    await a.context().close()
  })
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 700)); await c.screenshot({ path: `${OUT}/fail-check.png` }) }
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
