// MOBIRO CHECK 정산 브라우저 시험. 데모 데이터가 들어간 서버가 필요: CHECK_URL, CARE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', CARE = process.env.CARE_URL || 'http://localhost:4000'
const PW = process.env.DEMO_PASSWORD!, OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(), problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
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
  const raw = await p.evaluate(() => document.body.innerText.match(/\b(?:cst|ck|cp|cpo|cka|ckq|nt|err|f|ok|wd|actor)\.[a-z_0-9]+\b|\{\w+\}|NaN|undefined|Invalid Date/g))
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
const e = await open(390), a = await open(1280, 900), sheet = a.locator('[role=dialog], dialog').first()
const row = (n: string) => a.locator('.grid tr', { hasText: n })
const field = (p: any, label: string | RegExp) => p.getByLabel(label).last()
const admin = async (path: string) => { await a.goto(CARE + '/admin/check' + path); await a.locator('h1').waitFor() }
try {
  await step('전문가: 계좌를 등록한다', async () => {
    await login(e, CHECK + '/expert/payouts', 'chuyengia1@demo.care')
    await e.goto(CHECK + '/expert/payouts'); await has(e, '정산받을 계좌를 등록하세요', '계좌 안내'); await check(e, 'p1-empty')
    await e.getByRole('link', { name: '계좌 등록하기' }).click()
    await field(e, /은행 이름/).selectOption({ label: 'Techcombank' }); await field(e, /계좌번호/).fill('1903 5566 77'); await field(e, /예금주/).fill('CHUYEN GIA 1'); await check(e, 'p2-bank')
    await e.getByRole('button', { name: '저장' }).click(); await has(e, /첫 정산 전에 모비로가 확인/, '확인 대기'); await has(e, /Techcombank, 1903556677/, '등록한 계좌')
  })
  await step('관리자: 보낼 돈이 없는 계좌는 목록에 없고, 전문가 상세에서 미리 확인할 수 있다', async () => {
    await login(a, CARE + '/admin', 'admin@demo.care'); await admin('')
    await check(a, 'p3-todo'); await a.locator('.todos summary').click(); await a.locator('.todo a', { hasText: '계좌 확인' }).click()
    await a.locator('.asubs').waitFor(); await row('Chuyên gia Demo 3').waitFor(); await check(a, 'p4-due'); if (await row('Chuyên gia Demo 1').count()) problems.push('보낼 돈이 없는 전문가가 지급 목록에 나옴')
    await admin('/experts'); await row('Chuyên gia Demo 1').getByRole('button').click(); await sheet.getByRole('link', { name: '계좌 보기' }).click(); await sheet.getByRole('button', { name: '계좌 확인' }).click()
    await a.locator('input[type=password]').fill(PW); await a.getByRole('button', { name: /^확인$/ }).click()
    await has(sheet, '확인됨', '계좌 확인 결과')
    await e.reload(); await has(e, /인증된 계좌입니다/, '확인된 계좌'); if (await e.getByText('첫 정산 전에 모비로가 확인').count()) problems.push('확인 뒤에도 전문가 화면이 대기 중')
  })
  await step('관리자: QR로 송금하고 지급을 등록한다', async () => {
    await admin('/payouts'); await row('Chuyên gia Demo 3').getByRole('button').click()
    await has(sheet, /395\.000/, '지급할 금액'); await sheet.locator('.payqr img').waitFor()
    const qr = await sheet.locator('.payqr img').getAttribute('src')
    await field(sheet, /^공제/).fill('67500'); await field(sheet, /공제 이유/).fill('Thuế TNCN'); await has(sheet, /327\.500/, '공제 뒤 금액')
    await a.waitForFunction((old: string) => document.querySelector('.payqr img')?.getAttribute('src') !== old, qr)
    // 화면을 연 사이 다른 창에서 차감이 등록되면, 은행 앱에서 돌아올 때 새 금액이 보인다
    const id = (await (await a.request.get(CARE + '/api/admin/check/payouts')).json()).experts.find((x: any) => x.name.endsWith('Demo 3')).id
    const debit = async (amount: number) => { const r = await a.evaluate(([u, n]: any) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: n, reason: 'Thử nghiệm', sent: false }) }).then((x) => x.status), [`/api/admin/check/experts/${id}/debit`, amount]); if (r !== 200) problems.push('차감 준비 실패 ' + r) }
    await debit(5000); await a.evaluate(() => dispatchEvent(new Event('focus'))); await has(sheet, /390\.000/, '돌아왔을 때 새 금액')
    await debit(-5000); await a.evaluate(() => dispatchEvent(new Event('focus'))); await sheet.locator('.ledger').getByText(/390\.000/).waitFor({ state: 'detached' })
    await field(sheet, /^공제/).fill('67500'); await field(sheet, /공제 이유/).fill('Thuế TNCN')
    await field(sheet, /은행 거래번호/).fill('FT-UI-1'); await check(a, 'p5-pay')
    await sheet.getByRole('button', { name: '송금 등록' }).click(); await has(sheet, /FT-UI-1/, '지급 기록'); await check(a, 'p6-paid')
  })
  await step('전문가: 받은 내역과 기다리는 이유를 본다', async () => {
    await e.context().clearCookies(); await login(e, CHECK + '/expert/payouts', 'chuyengia3@demo.care')
    await e.goto(CHECK + '/expert/payouts'); await has(e, /FT-UI-1/, '받은 내역'); await has(e, /Thuế TNCN/, '공제 이유'); await has(e, /문제 제기 기간이/, '기다리는 이유'); await has(e, /문제 제기를 확인/, '분쟁 중')
    // 지급 상태별로 나누어 보고, 건수와 줄 수가 같다
    for (const [name, tag] of [['지급 전', 'before'], ['확인 중', 'hold'], ['지급 완료', 'paid']]) { const b = e.getByRole('tab', { name }); await b.click(); await e.locator('.pseg [aria-selected=true]', { hasText: name }).waitFor(); const n = Number(await b.locator('small').innerText()); if (!n || await e.locator('.job').count() !== n || await e.locator('.paytag.' + tag).count() !== n) problems.push(name + ' 건수가 맞지 않음'); await check(e, 'p7-' + tag) }
    await e.getByRole('tab', { name: '전체' }).click()
    // 진행 관리와 이력
    await e.goto(CHECK + '/expert'); await e.getByRole('tab', { name: '진행', selected: true }).waitFor(); await check(e, 'p7-home'); await e.getByRole('tab', { name: '완료' }).click(); await e.getByRole('heading', { name: '완료 내역' }).waitFor(); if (await e.locator('.job').count() !== Number(await e.locator('.pcount [aria-selected=true] b').innerText())) problems.push('홈 완료 건수가 맞지 않음'); await check(e, 'p7-done'); await e.getByRole('tab', { name: '접수' }).click(); await e.getByText('새로운 예약 신청이 없습니다').waitFor(); await check(e, 'p7-new'); await e.goto(CHECK + '/expert/bookings'); await e.getByText('새로 접수된 예약이 없습니다').waitFor(); need(!await e.locator('.job').count(), '예약 탭에 접수 말고 다른 예약이 보임'); await check(e, 'p7-jobs')
    await e.goto(CHECK + '/expert/working'); for (const x of ['완료', '취소']) { await e.getByRole('tab', { name: x }).click(); await e.waitForFunction((x: string) => { const b = document.querySelector('.pseg [aria-selected=true]') as HTMLElement | null, n = document.querySelectorAll('.job').length; return b?.innerText.includes(x) && n > 0 && n === Number(b.querySelector('small')?.textContent) }, x).catch(() => problems.push(x + ' 건수가 맞지 않음')) } await check(e, 'p7-off')
    await e.goto(CHECK + '/expert/working'); await e.locator('.bcard').first().waitFor(); await check(e, 'p7-work'); await e.getByRole('tab', { name: '전체 이력' }).click(); await e.locator('.hist .ecard').first().waitFor()
    await e.getByLabel('검색').fill('없는차'); await e.getByText('조건에 맞는 이력이 없습니다').waitFor(); await e.getByLabel('검색').fill('K-DEMO'); await e.waitForURL(/q=K-DEMO/); await e.locator('.hist .ecard').first().waitFor(); await check(e, 'p7-history'); await e.locator('.hist .ecard').first().click(); await e.locator('.efoldcard summary').click(); await e.locator('.efoldcard li').first().waitFor(); await e.goto(CHECK + '/expert/payouts')
    await e.locator('details summary').first().click(); await check(e, 'p7-pro')
    await e.locator('details .link').first().click(); await has(e, /에 지급했습니다/, '예약의 지급 상태'); await has(e, '모비로 이용료 (50%)', '이용료 이름과 비율'); await check(e, 'p8-booking')
    await e.goto(CHECK + '/expert/notifications'); await has(e, /정산이 등록되었습니다. 보낸 금액 327\.500/, '지급 알림')
  })
  await step('관리자: 문제 제기를 결정할 때 전문가 지급액을 함께 본다', async () => {
    await admin('/bookings?status=disputed'); await a.locator('.grid tbody .link').first().click()
    await field(sheet, /^결정/).selectOption('refund'); await field(sheet, /환불할 금액/).fill('200000'); await has(sheet, /295\.000/, '비율대로 계산한 지급액')
    await sheet.getByLabel(/전문가 지급액 바꾸기/).check(); await field(sheet, /^금액/).fill('500000'); await sheet.locator('.next textarea').fill('Thoả thuận hai bên'); await check(a, 'p9-resolve')
    await sheet.locator('.next button[type=submit]').click(); await has(sheet, /지급할 수 있습니다/, '결정 뒤 지급 상태'); await has(sheet, /Thoả thuận hai bên/, '바꾼 이유')
  })
  await step('관리자: 되돌리고, 차감을 등록하고, 돈을 맞춰 본다', async () => {
    await admin('/payouts'); await a.getByRole('tab', { name: '지급 기록' }).click(); await a.locator('.entries li', { hasText: 'FT-UI-1' }).getByRole('button', { name: '지급 되돌리기' }).click()
    await field(a, /보낸 돈은/).selectOption('yes'); await field(a, /이유|사유/).fill('Bị ngân hàng trả lại'); await a.locator('.entries form button[type=submit]').click(); await has(a, /Bị ngân hàng trả lại/, '되돌린 기록'); await check(a, 'p10-history')
    await a.getByRole('tab', { name: '지급하기' }).click(); await row('Chuyên gia Demo 3').getByRole('button').click()
    await sheet.getByRole('button', { name: '차감 등록' }).click(); await field(sheet, /^금액/).fill('2000000'); await field(sheet, /어떤 돈/).selectOption('no'); await field(sheet, /이유|사유/).fill('Trả thừa'); await sheet.locator('form', { hasText: '어떤 돈' }).locator('button[type=submit]').click()
    await has(sheet, /이번에는 보낼 돈이 없습니다/, '차감이 더 큰 지급'); await sheet.getByRole('button', { name: '송금 등록' }).click(); await has(sheet, /1\.105\.000/, '남은 차감')
    await admin('/payouts'); await a.getByRole('tab', { name: '월별 돈 맞추기' }).click(); await a.getByLabel('시험용만 보기').check(); await a.locator('.ledger .sum').nth(1).waitFor(); await check(a, 'p11-money')
    const sums = await a.locator('.ledger .sum td').allInnerTexts(); if (sums[0] !== sums[1]) problems.push('월말 금액과 지금 잔액이 다름: ' + sums)
    const [d] = await Promise.all([a.waitForEvent('download'), a.getByRole('link', { name: 'CSV' }).click()]); if (!/check-money-/.test(d.suggestedFilename())) problems.push('CSV 이름 ' + d.suggestedFilename())
  })
  await step('화면 크기와 두 언어', async () => {
    const [es, as] = [await e.context().storageState(), await a.context().storageState()]
    await Promise.all(([[320, 'vi'], [390, 'vi'], [768, 'ko'], [1280, 'vi']] as const).map(async ([w, lang]) => {
      const p = await open(w, 800, lang, es), d = await open(w, 800, lang, as)
      await p.goto(CHECK + '/expert/payouts'); await p.locator('.payday').waitFor(); await check(p, `p-${w}-pro`); for (const [x, s] of [['', '.pcount'], ['/bookings', '.bar'], ['/working?tab=done', '.pseg'], ['/working', '.pseg'], ['/working?tab=history', '.hist'], ['/profile', '.apply .pid'], ['/profile/bank', '.aform'], ['/payouts?tab=hold', '.pseg']]) { await p.goto(CHECK + '/expert' + x); await p.locator(s).first().waitFor(); await check(p, `p-${w}-pro${x.replace(/\W+/g, '_')}`) }
      await d.goto(CARE + '/admin/check/payouts'); await d.locator('.grid').waitFor(); await check(d, `p-${w}-admin`)
      await d.locator('.grid tr', { hasText: 'Demo 3' }).getByRole('button').click(); await d.locator('[role=dialog] .entries, dialog .entries').first().waitFor(); await check(d, `p-${w}-sheet`)
      await d.goto(CARE + '/admin/check/payouts'); await d.locator('.asubs button').nth(2).click(); await d.locator('.moneys').waitFor(); await check(d, `p-${w}-money`)
      await Promise.all([p.context().close(), d.context().close()])
    }))
  })
} catch (x) { problems.push('중단: ' + (x as Error).message.slice(0, 600)); await Promise.all([a.screenshot({ path: OUT + '/p-stop-a.png' }), e.screenshot({ path: OUT + '/p-stop-e.png' })]) }
await browser.close()
console.log(problems.length ? '문제:\n- ' + problems.join('\n- ') : '문제 없음'); process.exit(problems.length ? 1 : 0)
