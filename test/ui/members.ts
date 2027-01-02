// 관리자의 회원·최근 접속: 고객이 앱을 열면 이력이 남고, 신청서를 내지 않은 가입자가 따로 보이는지. 데모 서버 필요: DATABASE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', PW = process.env.DEMO_PASSWORD || 'demo-pass-1'
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }, browser = await chromium.launch()
const login = async (email: string, more = {}) => { const x = await browser.newContext({ serviceWorkers: 'block', ...more }), p = await x.newPage(); await p.goto(CHECK + '/admin'); need(await p.evaluate(([email, password]: string[]) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email, password }) }).then((r) => r.ok), [email, PW]), email + ' 로그인 실패'); return { x, p } }
try {
  const { rows: [{ id }] } = await db.query(`INSERT INTO users (name,email,contact_phone,last_active_at) VALUES ('Thợ Chưa Nộp','chuanop@that.vn','+84909000111',now()-interval '1 day') RETURNING id`)
  await db.query(`INSERT INTO consents (user_id,type,version,granted) VALUES ($1,'pro_terms','x',true)`, [id]); await db.query(`INSERT INTO check_access (user_id,at,last_at) VALUES ($1,now()-interval '1 day',now()-interval '1 day')`, [id])
  // 데모 계정은 모두 시험용이라 수에서 빠진다. 여기서는 실제 회원인 것처럼 본다
  await db.query(`UPDATE users SET is_test=false WHERE role='customer'`); await db.query('UPDATE check_experts SET is_test=false')
  const guest = await login('khach@demo.care', { userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-S921) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36' }); await guest.p.goto(CHECK + '/'); await guest.p.waitForLoadState('networkidle'); await guest.x.close()
  const { x } = await login('admin@demo.care'), state = await x.storageState()
  for (const [w, lang] of [[1280, 'ko'], [390, 'ko'], [320, 'vi']] as const) {
    const c = await browser.newContext({ viewport: { width: w, height: 844 }, serviceWorkers: 'block', storageState: state }), p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
    const shot = async (k: string) => { const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); need(over <= 0, `${w} ${k} 넘침 ${over}`); need(!/\bmb\./.test(await p.locator('body').innerText()), `${w} ${k} 번역 없음`); await p.screenshot({ path: `${OUT}/mb-${w}-${k}.png` }) }
    // 할 일의 회원 현황
    await p.goto(CHECK + '/admin/check'); await p.locator('.ptab tbody tr').first().waitFor(); const now = p.locator('.pnow'), chip = p.locator('.pbar .chip'); if (lang === 'ko') need(/일반 회원\s+2명/.test(await now.innerText()) && /전문가\s+3명/.test(await now.innerText()), `${w} 지금 수 ` + await now.innerText())
    for (const [i, k, n] of [[0, 'day', 30], [1, 'month', 12], [2, 'year', 1]] as const) { await chip.nth(i).click(); await p.waitForFunction((n: number) => document.querySelectorAll('.pgrow .kplot > div').length === n, n); await now.scrollIntoViewIfNeeded(); await shot('people-' + k) }
    need(await p.locator('.pbar select').count() === 0, `${w} 연도별에는 고르는 칸이 없다`); await chip.nth(0).click(); await p.locator('.pbar select').selectOption({ index: 1 }); await p.locator('.ptab tbody tr').first().waitFor(); need(!/\bpp\./.test(await p.locator('main').innerText()), `${w} 회원 현황 번역 없음`)
    await p.goto(CHECK + '/admin/check/members'); const line = p.locator('.mbcard'); await line.first().waitFor(); await shot('list'); need(!(await p.locator('.mblist').innerText()).includes('Thợ Chưa Nộp'), `${w} 미완료 가입자가 고객에 섞임`)
    if (lang === 'ko') need(/오늘/.test(await line.first().innerText()), `${w} 최근 접속이 없음`)
    if (lang === 'ko') { const c1 = await line.first().innerText(); need(/오늘 \d\d:\d\d/.test(c1) && /30일 접속 \d+회/.test(c1) && /예약 \d+건/.test(c1), `${w} 카드 내용 ${c1}`); need(new RegExp(`총 ${await line.count()}명`).test(await p.locator('.mbbar').innerText()), `${w} 전체 수`) }
    await line.first().locator('.mbname').click(); await line.first().locator('.xrows').waitFor(); await shot('more'); await line.first().locator('.mbname').click(); await line.first().locator('.xrows').waitFor({ state: 'detached' })
    await p.locator('.mbbar select').selectOption('bookings'); await p.waitForURL(/sort=bookings/); await line.first().waitFor(); await p.locator('.mbbar select').selectOption('seen'); await p.waitForURL((u: URL) => !u.search.includes('sort')); await line.first().waitFor()
    await line.first().locator('.mbopen').click(); await p.locator('.mbhist li').first().waitFor(); await p.waitForTimeout(300); await shot('one'); if (lang === 'ko') need(/고객 화면, 휴대폰, 안드로이드/.test(await p.locator('.mbhist').innerText()), `${w} 접속 이력 ` + await p.locator('.mbhist').innerText()); await p.keyboard.press('Escape'); await p.locator('dialog').waitFor({ state: 'detached' })
    await p.goto(CHECK + '/admin/check/experts'); await p.locator('.xcount .unfinished').click(); await p.locator('.xpcard', { hasText: 'Thợ Chưa Nộp' }).click(); await p.locator('.xone .mbhist li').first().waitFor(); await shot('xone'); await p.goto(CHECK + '/admin/check/members?kind=unfinished'); await p.locator('.mbcard', { hasText: 'Thợ Chưa Nộp' }).waitFor(); need(await line.count() === 1, `${w} 미완료 수 ${await line.count()}`); await shot('unfinished')
    await line.first().locator('.mbopen').click(); await p.locator('.mbhist li').first().waitFor(); await p.waitForTimeout(300); await shot('unone'); await p.keyboard.press('Escape'); await p.locator('dialog').waitFor({ state: 'detached' })
    // 테스트 회원으로 정하면 목록과 수에서 빠지고, 되돌리면 다시 나온다
    await p.goto(CHECK + '/admin/check/members'); await line.nth(1).waitFor(); await line.first().locator('.mbopen').click(); await p.locator('.mbtest .btn').click(); await p.waitForFunction(() => document.querySelectorAll('.mbcard').length === 1); await p.locator('.mbtest .btn').waitFor(); await shot('test'); await p.keyboard.press('Escape'); await p.locator('dialog').waitFor({ state: 'detached' })
    await shot('out'); await p.goto(CHECK + '/admin/check'); await p.locator('.ptests').waitFor(); if (lang === 'ko') need(/일반 회원\s+1명/.test(await now.innerText()), `${w} 테스트 회원이 수에 남음`)
    await p.goto(CHECK + '/admin/check/members'); await p.locator('.mbnote .link').click(); await p.waitForURL(/test=1/); await line.first().locator('.mbopen').click(); await p.locator('.mbtest .btn').click(); await p.locator('.mblist').waitFor({ state: 'detached' }); await p.keyboard.press('Escape'); await p.locator('dialog').waitFor({ state: 'detached' }); await p.locator('.mbnote .link').click(); await line.nth(1).waitFor()
    await p.goto(CHECK + '/admin/check/experts?status=approved'); await p.locator('.xpcard').first().click(); await p.locator('.mbtest').scrollIntoViewIfNeeded(); await shot('xtest'); await p.goto(CHECK + '/admin/check/members')
    await p.locator('input[type=search]').fill('없는 사람'); await p.keyboard.press('Enter'); await p.locator('.state').waitFor(); await c.close()
  }
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 600)) }
await browser.close(); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
