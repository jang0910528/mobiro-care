// 고객 로그인(잘로·이메일)과 옛 주소 브라우저 시험. 서버에 test/fake-zalo.ts를 잘로 주소로 넣어야 한다: CHECK_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { pickMake } from './make.ts'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', PW = process.env.DEMO_PASSWORD!, OUT = process.env.SHOTS || 'test/ui/shots', ORIGIN = new URL(CHECK).origin
const browser = await chromium.launch(), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }, stamp = Date.now()
const open = async (width: number, lang = 'ko') => {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, locale: 'vi-VN', serviceWorkers: 'block' })
  await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const p = await ctx.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  p.on('request', (r: any) => { const u = new URL(r.url()); if (u.origin === ORIGIN && /^\/check(\/|$)/.test(u.pathname)) problems.push('옛 주소를 부름: ' + u.pathname) })
  return p
}
const shot = async (p: any, name: string) => {
  await p.waitForLoadState('networkidle').catch(() => {})
  const [w, max, raw] = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.body.innerText.match(/\b(?:ck|cp|err|f)\.[a-z_]+\b/g)])
  need(w <= max, `${name}: 가로 스크롤 ${w} > ${max}`); need(!raw, `${name}: 번역 누락 ${raw}`); await p.screenshot({ path: `${OUT}/s-${name}.png`, fullPage: true })
}
const agree = async (p: any) => { for (const n of [1, 2]) await p.locator('.signin input[type=checkbox]').nth(n).check() } // 0은 전체 선택
const PIC = { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }
const run = async (n: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 400)) } console.log('✔', n, Date.now() - t + 'ms') }
await Promise.all([
  ...([[320, 'vi'], [390, 'ko'], [1280, 'ko']] as const).map(([w, lang]) => run(`이메일로 가입하고 연락처를 고친다 ${w}`, async () => {
    const p = await open(w, lang), mail = `moi${stamp}${w}@khach.test`; await p.goto(CHECK + '/me'); await p.locator('.signin .wbtn').first().waitFor(); need(await p.locator('.signin .wbtn').count() === 2 && !await p.locator('input').count(), '로그인 방법이 둘이 아님'); await shot(p, `${w}-login`)
    await p.locator('.sifirst .link').click(); await p.locator('input[type=email]').fill('khach2@demo.care'); await p.locator('input[autocomplete=name]').fill('Khách Mới'); await p.locator('input[type=password]').fill('mat-khau-1'); await p.locator('input[type=tel]').fill('0905 123 456'); await agree(p); await shot(p, `${w}-join`)
    await p.locator('.signin button[type=submit]').click(); await p.locator('.error', { hasText: lang === 'ko' ? '이미 가입된 이메일' : 'đã được đăng ký' }).waitFor()
    await p.locator('input[type=email]').fill(mail); await p.locator('.signin button[type=submit]').click(); await p.locator('.mecard', { hasText: 'Khách Mới' }).waitFor(); await shot(p, `${w}-me`)
    await p.locator('.mecard input[type=file]').setInputFiles(PIC); await p.locator('.mecard .aface img').waitFor(); await p.reload(); await p.locator('.mecard .aface img').waitFor(); need(await p.locator('.mecard .aface img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth > 0)), '사진이 보이지 않음'); await shot(p, `${w}-photo`)
    await p.locator('.mecard .link').click(); await p.locator('.mecard .aface img').waitFor({ state: 'detached' })
    await p.locator('.menu button').first().click(); await p.locator('dialog input[type=tel], [role=dialog] input[type=tel]').fill('0905 999 888'); await p.locator('dialog button[type=submit], [role=dialog] button[type=submit]').click(); await p.locator('.toast:not(.bad)').waitFor()
    need(await p.evaluate(async () => (await (await fetch('/api/me')).json()).user.contactPhone) === '+84905999888', '연락처가 바뀌지 않음'); await p.context().close()
  })),
  ...([[320, 'vi'], [390, 'ko']] as const).map(([w, lang]) => run(`약관을 보고 한 번에 고른다 ${w}`, async () => {
    const p = await open(w, lang); await p.goto(CHECK + '/me'); await p.locator('.sifirst .link').click(); const all = p.locator('.agree .all input'), each = p.locator('.agree input:not(.all input)'), on = async () => (await each.evaluateAll((x: HTMLInputElement[]) => x.map((i) => +i.checked).join('')))
    need(await each.count() === 3 && await p.locator('.agree .see').count() === 3, '동의 세 줄과 보기 버튼이 없음'); need((await p.locator('.agree').innerText()).replace(/\s+/g, ' ').trim() === (lang === 'ko' ? '약관 동의 전체 동의 (선택 항목 포함) [필수] 서비스 이용약관 동의 [필수] 개인정보 수집 및 이용 동의 [선택] 마케팅 정보 수신 동의 선택 항목에 동의하지 않아도 가입할 수 있어요.' : 'Đồng ý điều khoản Đồng ý tất cả (gồm mục tùy chọn) [Bắt buộc] Đồng ý Điều khoản sử dụng dịch vụ [Bắt buộc] Đồng ý thu thập và sử dụng dữ liệu cá nhân [Tùy chọn] Đồng ý nhận thông tin tiếp thị Bạn vẫn đăng ký được dù không đồng ý mục tùy chọn.'), '동의 문구가 다름: ' + await p.locator('.agree').innerText()); need(await p.locator('.withicon select').count() === 1, '언어 칸에 지구본이 없음'); await all.check(); need(await on() === '111', '전체 선택이 안 됨: ' + await on()); await each.nth(2).uncheck(); need(!await all.isChecked(), '하나를 빼도 전체 선택이 남음')
    await each.nth(2).check(); need(await all.isChecked(), '모두 골랐는데 전체 선택이 꺼짐'); await all.uncheck(); need(await on() === '000', '전체 선택을 풀어도 남음'); await p.locator('input[autocomplete=name]').fill('Giữ lại')
    for (const n of [0, 1, 2]) { await p.locator('.agree .see').nth(n).click(); await p.locator('dialog .legal h3').first().waitFor(); need((await p.locator('dialog .legal').innerText()).length > (n < 2 ? 900 : 100), n + ' 약관 내용이 짧음'); need(await p.locator('dialog').evaluate((d: Element) => d.scrollWidth <= d.clientWidth), '약관이 옆으로 넘침'); await shot(p, `${w}-doc${n}`); await p.locator('dialog .icon').click(); await p.locator('dialog').waitFor({ state: 'detached' }) }
    need(await on() === '000' && await p.locator('input[autocomplete=name]').inputValue() === 'Giữ lại', '약관을 보고 나니 적은 것이 바뀜'); need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '가로 스크롤'); await shot(p, `${w}-agree`); await p.context().close()
  })),
  run('예약하던 중에 잘로로 가입하면 그 자리로 돌아와 신청한다', async () => {
    const p = await open(390); await p.context().setExtraHTTPHeaders({ 'x-zalo-id': String(stamp) })
    await p.goto(CHECK + '/experts?all=1'); await p.locator('.expert').first().click(); await p.locator('.dock .btn').click()
    await pickMake(p, 'form', 'Toyota'); await p.locator('select[name=model]').selectOption({ label: 'Vios' }); await p.locator('.dock .btn').click()
    await p.locator('select[name=region]').selectOption({ index: 1 }); await p.locator('input[name=address]').fill('5 Lê Lợi'); await p.locator('input[name=seller_agreed]').check(); await p.locator('.dock .btn').click()
    await p.locator('.bcal .dates button').first().waitFor(); await p.getByRole('button', { name: '다음 달' }).click(); await p.locator('.bcal .dates button:not(:disabled)').nth(9).click(); await p.locator('.slots button:not(:disabled)').nth(2).click(); await p.locator('.dock .btn').click()
    await p.locator('.signin .wbtn').first().waitFor(); await shot(p, 'book'); await p.locator('.wbtn.zalo').click(); await p.locator('.signin .zdone', { hasText: '잘로 연결 완료' }).waitFor(); need((await p.locator('.zdone b').innerText()).includes('Thợ Zalo'), '잘로 이름이 없음'); need(/\/book\/.*step=4/.test(p.url()) && !p.url().includes('zalo'), '돌아온 곳이 다름: ' + p.url()); await p.waitForTimeout(200); need(await p.locator('.signin .zdone').evaluate((x: Element) => { const r = x.getBoundingClientRect(); return r.top >= 50 && r.bottom < innerHeight }), '가입 칸이 화면에 보이지 않음'); await shot(p, 'zalo-join')
    await p.locator('.signin input[type=tel]').fill('0905 222 333'); await agree(p); await p.locator('.signin button[type=submit]').click(); await p.locator('.signin').waitFor({ state: 'detached' })
    await p.locator('#book .agree input').check(); await p.locator('.dock .btn').click(); await p.waitForURL(/bookings\/[0-9a-f-]{36}/); await p.context().close()
  }),
  run('처음 쓰는 잘로를 쓰던 계정에 잇고, 다음에는 바로 들어온다', async () => {
    const p = await open(390), id = String(stamp + 7); await p.context().setExtraHTTPHeaders({ 'x-zalo-id': id }); await p.goto(CHECK + '/reports'); await p.locator('.state .btn').click(); await p.locator('.wbtn.zalo').click()
    await p.locator('.zdone .link').click(); await p.locator('.note.warn', { hasText: '로그아웃' }).waitFor(); need(!await p.locator('.zdone').count(), '다른 계정을 골랐는데 연결 표시가 남음'); await p.locator('.wbtn.zalo').click()
    await p.locator('.signin .link', { hasText: '이미 계정이' }).click(); await p.locator('input[type=email]').fill('khach2@demo.care'); await p.locator('input[type=password]').fill(PW); await p.locator('.signin button[type=submit]').click(); await p.locator('.toast', { hasText: '연결했습니다' }).waitFor()
    const list = p.locator('.replist .job'); await list.first().waitFor(); await shot(p, 'reports'); const at = await list.first().getAttribute('href'); need(/^\/bookings\/[\w-]+\/report$/.test(at), '리포트 링크가 다름: ' + at); await list.first().click(); await p.locator('.report').first().waitFor(); await p.context().close()
    const n = await open(390); await n.context().setExtraHTTPHeaders({ 'x-zalo-id': id }); await n.goto(CHECK + '/bookings?login'); await n.locator('.wbtn.zalo').click(); await n.locator('.mcard').first().waitFor(); await n.context().close()
  }),
  run('잘로 결과를 알리고, 준비 중이면 이메일로 안내한다', async () => {
    const p = await open(390, 'vi'); await p.goto(CHECK + '/me?zalo=failed'); await p.locator('.note.warn').waitFor(); await p.waitForFunction(() => !location.search); await shot(p, 'failed')
    const n = await open(390); await n.addInitScript(() => { const f = window.fetch; window.fetch = async (...a) => { const r = await f(...a); if (!String(a[0]).includes('/api/bootstrap')) return r; return Response.json({ ...await r.json(), zalo: false }) } })
    await n.goto(CHECK + '/me'); await n.locator('.wbtn.zalo').click(); await n.locator('.note.warn', { hasText: '준비 중' }).waitFor(); await shot(n, 'off'); await n.context().close(); await p.context().close()
  }),
  run('모비로 회원은 약관 동의만 받는다', async () => {
    const p = await open(390); await p.route('**/api/auth/mobiro', (r: any) => r.fulfill({ status: 409, json: { error: 'signup_required' } })); await p.route('**/api/auth/mobiro/join', (r: any) => r.fulfill({ json: { name: '모비로 회원' } })); let sent: any
    await p.route('**/api/auth/mobiro/signup', (r: any) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { ok: true } }) })
    await p.route('**/api/auth/zalo/link', (r: any) => r.fulfill({ json: { name: null } }))
    await p.addInitScript(() => { const f = window.fetch; window.fetch = async (...a) => { const r = await f(...a); if (!String(a[0]).includes('/api/bootstrap')) return r; const j = await r.json(); j.mobiro.sso = true; return Response.json(j) } })
    await p.goto(CHECK + '/#mobiro_code=abcdefghijklmnop'); await p.locator('.signin .note', { hasText: '모비로 회원' }).waitFor(); need(!await p.locator('.signin input[type=tel]').count(), '모비로 회원에게 번호를 다시 물음'); await shot(p, 'mobiro'); await agree(p); await p.locator('.signin button[type=submit]').click()
    for (let i = 0; i < 30 && !sent; i++) await new Promise((ok) => setTimeout(ok, 100)); need(sent?.terms && sent.privacy && sent.name === '모비로 회원', '동의가 전송되지 않음'); await p.context().close()
  }),
])
{ // 옛 주소로 들어와도 새 주소가 열린다
  const p = await browser.newPage(); for (const [a, z] of [['/check', '/'], ['/check/bookings', '/bookings'], ['/pro/working', '/expert/working'], ['/pro', '/expert']]) { await p.goto(ORIGIN + a); need(new URL(p.url()).pathname === z, `${a}가 ${p.url()}로 감`) }
}
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
