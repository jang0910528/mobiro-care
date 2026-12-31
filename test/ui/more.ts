// MOBIRO CHECK PDF, 공유, 상담, 통계, AI 브라우저 시험. 서버에 OPENAI_*를 test/fake-ai.ts 주소로 넣어야 한다. 데모 데이터가 들어간 서버가 필요: CHECK_URL, CARE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', CARE = process.env.CARE_URL || 'http://localhost:4000'
const PW = process.env.DEMO_PASSWORD!, OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(), problems: string[] = []
const open = async (width: number, height = 844, lang = 'ko', storageState?: any) => {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'vi-VN', serviceWorkers: 'block', storageState })
  await ctx.addInitScript((l: string) => { try { localStorage.setItem('lang', l) } catch {} }, lang)
  const p = await ctx.newPage()
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  p.on('console', (m: any) => m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text()) && problems.push('콘솔: ' + m.text().slice(0, 300)))
  return p
}
const check = async (p: any, name: string) => {
  await p.waitForLoadState('networkidle').catch(() => {})
  const [w, max] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  if (w > max) problems.push(`${name}: 가로 스크롤 ${w} > ${max}`)
  const raw = await p.evaluate(() => document.body.innerText.match(/\b(?:cst|ck|ci|cr|cp|cpo|cka|ckq|sh|cs|css|csa|ckst|cai|nt|err|f|ok|wd|actor)\.[a-z_0-9]+\b|\{\w+\}|NaN|undefined|Invalid Date/g))
  if (raw) problems.push(`${name}: 번역·값 누락 ${raw}`)
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: true })
}
const login = async (p: any, url: string, email: string) => {
  await p.goto(url)
  const by = p.getByRole('button', { name: /이메일로 로그인|bằng email/ })
  await p.locator('input[type=tel], input[type=email], .wbtn').first().waitFor()
  if (await by.count()) await by.click()
  await p.locator('input[type=email]').fill(email); await p.locator('input[type=password]').fill(PW)
  await p.locator('form button[type=submit]').click(); await p.locator('input[type=password]').waitFor({ state: 'detached' })
}
const has = async (l: any, text: string | RegExp, why: string) => { try { await l.getByText(text).first().waitFor() } catch { problems.push(`${why}: '${text}' 없음`) } }
const step = async (n: string, f: () => Promise<void>) => { const t = Date.now(); await f(); console.log('✔', n, Date.now() - t + 'ms') }
const c = await open(390), a = await open(1280, 900), sheet = a.locator('[role=dialog], dialog').first()
const need = (ok: unknown, why: string) => { if (!ok) problems.push(why) }
const field = (p: any, label: string | RegExp) => p.getByLabel(label).last()
const admin = async (path: string) => { await a.goto(CARE + '/admin/check' + path); await a.locator('h1').waitFor() }
let id = '', link = ''
try {
  await step('고객: 번역과 원문을 함께 보고 PDF를 받는다', async () => {
    await login(c, CHECK + '/bookings?login', 'khach2@demo.care')
    id = await c.evaluate(async () => (await (await fetch('/api/check/bookings')).json()).find((b: any) => b.code === 'K-DEMO7').id)
    await c.goto(`${CHECK}/bookings/${id}/report`); await has(c, /앞 브레이크 패드가 30% 정도 남았습니다/, '번역'); await c.locator('.issue', { hasText: '앞 브레이크 패드' }).locator('summary').click(); await has(c, /원문: Má phanh trước còn khoảng 30%/, '원문'); await has(c, /전문가가 쓴 원문이 우선합니다/, '번역 안내'); await check(c, 'x1-report')
    const [d] = await Promise.all([c.waitForEvent('download'), c.getByRole('button', { name: 'PDF 저장' }).click()])
    need(d.suggestedFilename() === 'mobiro-check-K-DEMO7.pdf', 'PDF 이름 ' + d.suggestedFilename()); await d.saveAs(`${OUT}/x1.pdf`)
  })
  await step('고객: 사진을 골라 링크를 만들고, 받은 사람은 로그인 없이 본다', async () => {
    await c.getByRole('button', { name: 'Zalo·링크 공유' }).click(); const s = c.locator('dialog'); await s.locator('.shpicks img').first().waitFor()
    const n = await s.locator('.shpicks input').count(); need(!await s.locator('.shpicks input:checked').count(), '고르지 않은 사진이 골라져 있음'); await s.getByRole('button', { name: '모두 고르기' }).click(); await s.locator('.shpicks input').first().uncheck(); await s.locator('summary').click(); await has(s, '앞 브레이크 패드가 30% 정도 남았습니다.', '받는 사람에게 보이는 번역'); await check(c, 'x2-share')
    await s.getByRole('button', { name: '링크 만들고 복사하기' }).click(); link = await s.locator('.links input').inputValue(); await s.locator('.qrbox img').waitFor(); need(await s.locator('.links .actions .btn').first().evaluate((b: Element) => getComputedStyle(b).color !== getComputedStyle(b).backgroundColor), '버튼 글자가 보이지 않음'); need(await s.locator('.qrbox img').evaluate(async (i: HTMLImageElement) => { await i.decode(); return i.naturalWidth >= 400 }), 'QR이 그려지지 않음'); await check(c, 'x3-links')
    await c.evaluate(() => { Object.defineProperty(navigator, 'share', { configurable: true, value: async (x: any) => { (window as any).sent = x.url } }) }); await s.getByRole('button', { name: 'Zalo로 보내기' }).click()
    need((await c.evaluate(() => (window as any).sent)) === link, 'Zalo로 보낸 주소가 다름')
    await c.context().grantPermissions(['clipboard-read', 'clipboard-write']); await c.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })); await s.getByRole('button', { name: 'Zalo로 보내기' }).click(); await c.getByText('Zalo 대화창에 붙여 넣으세요').waitFor(); need((await c.evaluate(() => navigator.clipboard.readText())) === link, '복사한 주소가 다름')
    await s.getByRole('button', { name: '새 주소로 바꾸기' }).click(); await check(c, 'x3-renew'); await s.locator('.sure .btn').last().click(); await c.getByText('앞의 주소는 닫혔습니다').waitFor(); await s.locator('.sure').waitFor({ state: 'detached' }); await c.waitForFunction((old: string) => document.querySelector<HTMLInputElement>('.links input')?.value !== old, link); const old = link; link = await s.locator('.links input').inputValue()
    const g = await open(390); await g.goto(old); await has(g, /닫힌 링크입니다/, '바꾼 뒤의 앞 주소'); await g.goto(link); await g.locator('.showroom').waitFor(); await check(g, 'x4-room'); need(!await g.locator('.showroom a[href*="/bookings/"], .showroom a[href*="/experts"], .chat').count() && !/검수 지역/.test(await g.locator('.showroom').innerText()), '받은 사람에게 보이면 안 되는 것이 있음'); need((await g.locator('.showroom .carshots img').count()) > 5, '쇼룸에 사진이 없음')
    await g.locator('.shtabs button').last().click(); await has(g, /검수 리포트를 공유받았습니다/, '공유 안내'); await g.locator('.carshots img').first().waitFor(); await check(g, 'x4-shared')
    need((await g.locator('.carshots img').count()) + (await g.locator('.ritems .thumb').count()) >= n - 1, '고른 사진이 안 보임')
    need(await g.evaluate(async () => { for (const i of document.querySelectorAll('img')) { i.loading = 'eager'; await i.decode().catch(() => {}) } return [...document.querySelectorAll('img')].every((i) => i.naturalWidth > 0) }), '공유 사진이 열리지 않음')
    need(!/51K-000|DEMO00000|K-DEMO7|Địa chỉ/.test(await g.content()), '공유 화면에 개인정보')
    await s.getByRole('button', { name: '링크 취소' }).click(); await s.locator('.links').waitFor({ state: 'detached' }); await g.reload(); await has(g, /닫힌 링크입니다/, '닫힌 링크'); await check(g, 'x5-closed'); await g.context().close()
  })
  await step('고객: 대출 상담을 신청한다', async () => {
    await c.goto(`${CHECK}/bookings/${id}`); await c.getByRole('button', { name: '상담 신청하기' }).click(); const s = c.locator('dialog')
    await field(s, /연락받기 좋은 시간/).fill('평일 저녁'); await field(s, /남길 말/).fill('3억 동 정도'); await s.getByRole('button', { name: '신청 보내기' }).click()
    need(await s.isVisible(), '동의하지 않았는데 신청됨'); await s.getByRole('checkbox').check(); await check(c, 'x6-consult'); await s.getByRole('button', { name: '신청 보내기' }).click(); await s.waitFor({ state: 'detached' }); await has(c, '접수', '접수 상태')
  })
  await step('관리자: 제휴사 동의를 묻고, 동의한 뒤에만 전달로 적는다', async () => {
    await login(a, CARE + '/admin', 'admin@demo.care'); await admin(''); await a.locator('.todo a', { hasText: '새 상담 신청' }).click()
    await a.locator('.grid tr', { hasText: 'K-DEMO7' }).getByRole('button').click(); await has(sheet, '3억 동 정도', '상담 내용'); need(!(await sheet.getByRole('button', { name: '전달했음으로 기록' }).count()), '동의 전에 전달 버튼이 보임')
    await field(sheet, /^제휴사/).selectOption({ label: 'Ngân hàng Demo (mẫu)' }); await sheet.getByRole('button', { name: '고객에게 동의 묻기' }).click(); await has(sheet, /답 기다리는 중/, '동의 대기'); await check(a, 'x7-consult-admin')
    await c.reload(); await c.getByRole('button', { name: '확인하기' }).click(); await check(c, 'x8-partner'); await c.locator('dialog').getByRole('button', { name: '동의하고 전달하기' }).click(); await has(c, /전달하는 데 동의했습니다/, '동의 결과')
    a.on('dialog', (d: any) => d.accept()); await a.reload(); await a.locator('.grid tr', { hasText: 'K-DEMO7' }).getByRole('button').click(); await sheet.getByRole('button', { name: '전달했음으로 기록' }).click(); await has(sheet, '제휴사 전달', '전달 상태')
    c.on('dialog', (d: any) => d.accept()); await c.reload(); await c.getByRole('button', { name: '상담 취소' }).first().click(); await has(c, '취소', '취소 상태')
    await admin(''); await a.locator('.todo a', { hasText: '제휴사에 취소 알리기' }).click(); await a.locator('.grid tr', { hasText: 'K-DEMO7' }).getByRole('button').click(); await sheet.getByRole('button', { name: '제휴사에 알렸음' }).click(); await sheet.locator('.next').waitFor({ state: 'detached' })
  })
  await step('고객이 동의한 뒤 취소하면, 이미 보낸 경우만 기록한다', async () => {
    await c.reload(); await c.getByRole('button', { name: '상담 신청하기' }).click(); let s = c.locator('dialog'); await s.getByRole('checkbox').check(); await s.getByRole('button', { name: '신청 보내기' }).click(); await s.waitFor({ state: 'detached' })
    await a.goto(CARE + '/admin/check/consults?status=todo'); await a.locator('.grid tr', { hasText: 'K-DEMO7' }).getByRole('button').click(); await field(sheet, /^제휴사/).selectOption({ label: 'Ngân hàng Demo (mẫu)' }); await sheet.getByRole('button', { name: '고객에게 동의 묻기' }).click(); await has(sheet, /답 기다리는 중/, '동의 대기')
    await c.reload(); await c.getByRole('button', { name: '확인하기' }).click(); s = c.locator('dialog'); await s.getByRole('button', { name: '동의하고 전달하기' }).click(); await s.waitFor({ state: 'detached' }); await c.getByRole('button', { name: '상담 취소' }).first().click(); await c.getByRole('button', { name: '상담 취소' }).waitFor({ state: 'detached' })
    await a.goto(CARE + '/admin/check/consults?status=cancelled'); await a.locator('.grid tr', { hasText: 'K-DEMO7' }).first().getByRole('button').click(); await has(sheet, /정보를 보내지 마세요/, '취소 안내'); await check(a, 'x15-late'); await sheet.getByRole('button', { name: '전달했음으로 기록' }).click(); await has(sheet, /지워 달라고 알리세요/, '삭제 요청 안내')
  })
  await step('전문가: 초안을 받아, 읽었다고 확인하고 발행한다', async () => {
    const e = await open(360); e.on('dialog', (d: any) => d.accept()); await login(e, CHECK + '/expert', 'chuyengia3@demo.care'); await e.goto(`${CHECK}/expert/bookings/${id}`)
    await e.getByRole('button', { name: '리포트 고치기' }).click(); await e.waitForURL(/inspect/); await e.locator('.job', { hasText: '종합 의견' }).click()
    let go = () => {}; const held = new Promise<void>((ok) => { go = ok }); await e.route('**/inspection/draft', async (r: any) => { await held; await r.continue() })
    await e.getByRole('button', { name: '의견 초안 만들기' }).click(); await e.getByText('초안을 만드는 중입니다').waitFor(); need(!(await e.locator('textarea').isEditable()), '초안을 기다리는 동안 쓴 글이 사라질 수 있음'); go(); await e.waitForFunction(() => document.querySelector('textarea')?.value.startsWith('Xe đã được')); await check(e, 'x9-draft'); await e.locator('.dock .btn').click()
    // 다 보내면 안내가 사라져 서명 칸이 움직인다. 그 뒤에 위치를 잰다
    await field(e, /이유|바꾼/).fill('Bổ sung nhận xét'); await e.locator('section', { has: e.locator('.sign') }).locator('.note.warn').waitFor({ state: 'detached' }); const pad = e.locator('.sign svg'); await pad.scrollIntoViewIfNeeded(); const b = (await pad.boundingBox())!; await e.mouse.move(b.x + 40, b.y + 60); await e.mouse.down(); for (let i = 0; i < 14; i++) await e.mouse.move(b.x + 40 + i * 14, b.y + 60 + (i % 2 ? 25 : -20)); await e.mouse.up()
    await e.getByRole('checkbox').check(); await e.locator('form button[type=submit]').click(); const s = e.locator('dialog'); await s.locator('.btn').last().click()
    await has(s, /바뀐 곳이 없습니다/, '그대로 발행 경고'); need(await s.locator('.btn').last().isDisabled(), '읽지 않아도 발행 버튼이 눌림'); await check(e, 'x10-unread'); await s.getByRole('checkbox').check(); await s.locator('.btn').last().click(); await e.waitForURL(/bookings/); await e.context().close()
  })
  await step('관리자: 고객의 공유 링크를 닫으면 바로 열리지 않는다', async () => {
    const token = await c.evaluate(async (id: string) => { const h = { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }; return (await (await fetch(`/api/check/bookings/${id}/shares`, { method: 'POST', headers: h, body: JSON.stringify({ days: 1, photos: [] }) })).json()).token }, id); need(token, '링크를 만들지 못함')
    await admin('/bookings?q=K-DEMO7'); await a.locator('.grid tbody .link').first().click(); await sheet.getByRole('button', { name: '링크 닫기' }).click(); const top = a.locator('dialog').last(); await field(top, /사유|이유/).fill('시험으로 닫음'); await check(a, 'x12-close'); await top.getByRole('button', { name: '링크 닫기' }).click(); await a.getByText('관리자가 닫음').first().waitFor(); await check(a, 'x12-shares')
    const g = await open(390); await g.goto(`${CHECK}/s/${token}`); await has(g, /닫힌 링크입니다/, '관리자가 닫은 링크'); await g.context().close()
  })
  await step('관리자: 통계와 번역, AI 사용을 본다', async () => {
    const tab = (name: string) => a.getByRole('tab', { name, exact: true }), shut = async () => { await a.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }) }
    await admin('/stats?view=entries'); await a.locator('.asubs [aria-selected=true]', { hasText: '입금 내역' }).waitFor(); await admin('/stats'); await a.getByRole('button', { name: '시험용만 보기' }).click(); need(await a.getByLabel('시험용만 보기').isChecked(), '시험용만 보기로 바뀌지 않음'); await a.locator('.kplot > div').first().waitFor(); need(await a.locator('.ksum.full > div').count() === 4 && await a.locator('.ksdays tbody tr').count() > 0, '현황이 없음'); await a.locator('.kplot > div').last().hover(); need(await a.locator('.kplot .on').count() === 1, '막대의 값이 안 나옴')
    await a.getByRole('button', { name: '최근 90일' }).click(); await a.getByRole('heading', { name: '월별' }).waitFor(); await a.getByRole('button', { name: '최근 30일' }).click(); await a.getByRole('heading', { name: '날짜별' }).waitFor(); await check(a, 'x11-stats')
    await tab('입금 내역').click(); await a.locator('.ksentries tbody tr').first().waitFor(); await check(a, 'x11-entries'); await a.locator('.ksentries tbody .link').first().click(); await sheet.locator('.ledger').first().waitFor(); await shut()
    await tab('지역·차종별').click(); await a.getByLabel('묶는 기준').selectOption('model'); await a.locator('.stats thead th', { hasText: '차종' }).first().waitFor(); await check(a, 'x12-model')
    const [d] = await Promise.all([a.waitForEvent('download'), a.getByRole('link', { name: 'CSV' }).click()]); need(/check-stats-model/.test(d.suggestedFilename()), 'CSV 이름 ' + d.suggestedFilename())
    // 전문가 실적: 기간을 바꾸면 숫자가 바뀌고, 상세에 예약별 근거가 있다
    await admin('/performance?test=1'); const line = a.locator('.kperf tbody tr', { hasText: 'Chuyên gia Demo 3' }); await line.waitFor(); need(!/^0/.test(await line.locator('td').nth(2).innerText()), '완료 건수가 없음'); await a.getByLabel('정렬').selectOption('unpaid'); await check(a, 'x12-perf'); await line.click({ position: { x: 20, y: 12 } }); await sheet.locator('.kbasis li').first().waitFor(); need(await sheet.locator('.kfacts > div').count() === 10, '실적 항목이 열 개가 아님'); await check(a, 'x12-perf-one'); await shut()
    await a.getByLabel('시작일').fill('2020-01-01'); await a.getByLabel('종료일').fill('2020-01-31'); await a.waitForFunction(() => [...document.querySelectorAll('.kperf tbody tr td:nth-child(3)')].every((x) => x.textContent === '0')).catch(() => problems.push('기간을 바꿔도 실적이 그대로임'))
    await admin('/bookings?q=K-DEMO7'); await a.locator('.grid tbody .link').first().click(); await sheet.getByRole('button', { name: '리포트 보기' }).click(); await a.locator('dialog .next.calm', { hasText: '자동 번역' }).waitFor(); await check(a, 'x13-translation')
    await admin('/settings'); await a.locator('#ai p').first().waitFor(); await has(a, /이번 달 500회 중/, 'AI 사용량'); await check(a, 'x14-settings')
  })
  await step('화면 크기와 두 언어', async () => {
    const [cs, as] = [await c.context().storageState(), await a.context().storageState()]
    await Promise.all(([[320, 'vi'], [390, 'vi'], [768, 'ko'], [1280, 'vi']] as const).map(async ([w, lang]) => {
      const p = await open(w, 800, lang, cs), d = await open(w, 800, lang, as)
      await p.goto(`${CHECK}/bookings/${id}/report`); await p.locator('.tools .btn').last().click(); await p.locator('dialog .shpicks img').first().waitFor(); await check(p, `x-${w}-share`)
      await p.goto(`${CHECK}/bookings/${id}`); await p.locator('.creview').first().waitFor(); await check(p, `x-${w}-booking`)
      await d.goto(CARE + '/admin/check/stats?test=1'); await d.locator('.ksdays').waitFor(); await check(d, `x-${w}-stats`); for (const [i, k] of [[1, 'ksentries'], [2, 'stats']] as const) { await d.locator('.asubs button').nth(i).click(); await d.locator(`.${k} tbody tr`).first().waitFor(); await check(d, `x-${w}-${k}`) }
      await d.goto(CARE + '/admin/check/performance?test=1'); await d.locator('.kperf tbody tr').first().waitFor(); await check(d, `x-${w}-perf`); await d.locator('.kperf tbody .link').first().click(); await d.locator('.kbasis li').first().waitFor(); await check(d, `x-${w}-perf-one`)
      await d.goto(CARE + '/admin/check/consults'); await d.locator('.grid tbody .link').first().click(); await d.locator('dialog .info').waitFor(); await check(d, `x-${w}-consult`)
      await Promise.all([p.context().close(), d.context().close()])
    }))
  })
} catch (x) { problems.push('중단: ' + (x as Error).message.slice(0, 600)); await Promise.all([a.screenshot({ path: OUT + '/x-stop-a.png' }), c.screenshot({ path: OUT + '/x-stop-c.png' }), ...browser.contexts().slice(2).map((x: any, i: number) => x.pages()[0]?.screenshot({ path: `${OUT}/x-stop-${i}.png` }))]) }
await browser.close()
console.log(problems.length ? '문제:\n- ' + problems.join('\n- ') : '문제 없음'); process.exit(problems.length ? 1 : 0)
