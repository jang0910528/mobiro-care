// 관리자의 약관·동의: 고친 글이 가입 화면에 나오고, 앞의 글을 볼 수 있다. 데모 서버 필요
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', password = process.env.DEMO_PASSWORD!
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const page = async (width: number, lang = 'ko') => {
  const p = await (await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' })).newPage(); p.setDefaultTimeout(8000)
  p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((l: string) => localStorage.setItem('lang', l), lang); return p
}
const admin = async (width: number, lang = 'ko') => {
  const p = await page(width, lang); await p.goto(CHECK + '/guide')
  need(await p.evaluate(async (b: string) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b })).ok, JSON.stringify({ email: 'admin@demo.care', password })), '관리자 로그인')
  await p.goto(CHECK + '/admin/check/terms'); await p.locator('#tmbody').waitFor(); return p
}
const wide = (p: any) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth), NEW = '1. 새 약관\n새로 적은 약관입니다. 스무 글자가 넘습니다.\n\n2. 둘째 항목\n둘째 내용입니다.'
try {
  const a = await admin(1360), save = a.locator('.tmact button[type=submit]'), tab = (l: string) => a.getByRole('tab', { name: l })
  need(await save.isDisabled(), '고친 것이 없는데 저장할 수 있음'); await a.screenshot({ path: OUT + '/terms-1360.png', fullPage: true })
  const asked: string[] = []; a.on('dialog', (d: any) => { asked.push(d.message()); d.accept() })
  await a.locator('#tmbody').fill('짧음'); await save.click(); await a.locator('.tmform .error').waitFor()
  await a.locator('#tmbody').fill(NEW); await a.locator('.tmform input[type=text]').fill('새 이용약관 동의')
  // 다른 문서를 보고 와도 고치던 글이 남는다
  await a.locator('.tmdocs button').nth(1).click(); await a.locator('.tmdocs button:nth-child(2)[aria-current=true]').waitFor(); need(!(await a.locator('#tmbody').inputValue()).includes('새 약관'), '다른 문서에 섞임'); await a.locator('.tmdocs button').nth(0).click(); await a.locator('.tmdocs button:nth-child(1)[aria-current=true]').waitFor(); need(await a.locator('#tmbody').inputValue() === NEW, '고치던 글이 사라짐')
  await a.getByRole('button', { name: '미리보기' }).click(); await a.locator('dialog .legal h3', { hasText: '1. 새 약관' }).waitFor(); await a.keyboard.press('Escape'); await a.locator('dialog.sheet').waitFor({ state: 'detached' })
  need(!await a.locator('.tmform input[type=checkbox]').count() && !(await a.locator('body').innerText()).includes('초안'), '초안 안내가 남음'); await a.screenshot({ path: OUT + '/terms-edit-1360.png' }); await save.click()
  await a.locator('dialog input[type=password]').fill(password); await a.locator('dialog button[type=submit]').click(); await a.locator('.toast:not(.bad)').waitFor()
  need(asked.length === 1 && /한국어/.test(asked[0]), '한 언어만 고쳤는데 묻지 않음: ' + asked.length); await a.locator('.grid tbody tr').nth(1).waitFor(); need(await save.isDisabled(), '저장한 뒤에도 저장 전으로 보임')
  await a.locator('.grid tbody tr').nth(1).getByRole('button').click(); await a.locator('dialog .legal h3').first().waitFor(); need(!(await a.locator('dialog .legal').innerText()).includes('새 약관'), '앞의 글이 아님'); await a.screenshot({ path: OUT + '/terms-old-1360.png' })
  await a.getByRole('button', { name: '이 글 불러오기' }).click(); need(!(await a.locator('#tmbody').inputValue()).includes('새 약관') && await save.isEnabled(), '앞의 글을 불러오지 못함'); await a.getByRole('button', { name: '고친 것 되돌리기' }).click(); need(await a.locator('#tmbody').inputValue() === NEW, '되돌리지 못함')
  await tab('English').click(); need(/purpose/i.test(await a.locator('#tmbody').inputValue()), '영어 글이 없음')
  // 가입 화면과 약관 화면
  const c = await page(390); await c.goto(CHECK + '/me'); await c.locator('.sifirst .link').click(); await c.locator('.agree', { hasText: '새 이용약관 동의' }).waitFor(); await c.locator('.agree .see').first().click(); await c.locator('dialog .legal h3', { hasText: '1. 새 약관' }).waitFor(); need(!await c.locator('dialog .legal .note.warn').count(), '초안 안내가 보임'); await c.screenshot({ path: OUT + '/terms-join-390.png' })
  await c.goto(CHECK + '/legal'); await c.locator('.legalbox').first().waitFor(); need(await c.locator('.legalbox').count() === 4 && !await c.locator('.legalbox .note.warn').count(), '약관 화면의 글이 넷이 아니거나 초안 안내가 보임')
  await a.goto(CHECK + '/admin/translations'); await a.locator('input[type=search]').fill('legal_terms_body'); await a.waitForTimeout(200); need(!await a.locator('.grid tbody tr').count(), '번역 화면에 약관이 나옴')
  // 전문가용은 따로다: 고쳐도 고객 화면은 그대로이고, 신청서와 전문가의 약관 화면에 나온다
  await a.goto(CHECK + '/admin/check/terms'); const pro = a.locator('.tmgroup', { has: a.getByRole('heading', { name: '전문가용', exact: true }) }); await pro.getByRole('button', { name: '이용약관' }).click(); await a.getByRole('heading', { name: '전문가용 이용약관' }).waitFor(); await a.screenshot({ path: OUT + '/terms-pro-1360.png' })
  const PRO = NEW.replace('새 약관', '전문가 약관'); await a.locator('#tmbody').fill(PRO); await save.click(); if (await a.locator('dialog input[type=password]').isVisible().catch(() => false)) { await a.locator('dialog input[type=password]').fill(password); await a.locator('dialog button[type=submit]').click() } await a.locator('.toast:not(.bad)').waitFor()
  await c.goto(CHECK + '/legal'); await c.locator('.legalbox h3', { hasText: '1. 새 약관' }).first().waitFor(); need(!(await c.locator('body').innerText()).includes('전문가 약관'), '전문가 약관이 고객 화면에 나옴')
  const x = await page(390); await x.goto(CHECK + '/guide'); await x.evaluate(async (b: string) => { await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b }) }, JSON.stringify({ email: 'khach2@demo.care', password }))
  await x.goto(CHECK + '/expert/apply'); await x.getByRole('button', { name: '신청서 작성하기' }).click(); const box = x.locator('.aform .agree:not(.pledge)'); await box.waitFor(); need(await box.locator('input').count() === 3, '신청서의 동의 칸이 셋이 아님'); await box.scrollIntoViewIfNeeded(); await x.screenshot({ path: OUT + '/terms-apply-390.png' })
  await box.locator('.see').first().click(); await x.locator('dialog .legal h3', { hasText: '1. 전문가 약관' }).waitFor(); await x.keyboard.press('Escape'); await box.locator('.all input').check(); need(await box.locator('input:checked').count() === 3, '전체 동의가 안 됨'); need(!await x.locator('.aform .pledge input').isChecked(), '서약은 따로 체크해야 함'); await x.locator('.aform .pledge').scrollIntoViewIfNeeded(); await x.screenshot({ path: OUT + '/terms-pledge-apply-390.png' })
  await x.evaluate(async (b: string) => { await fetch('/api/auth/logout', { method: 'POST' }); await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b }) }, JSON.stringify({ email: 'chuyengia1@demo.care', password })); await x.goto(CHECK + '/expert/profile'); await x.locator('.pset a', { hasText: '약관' }).waitFor(); await x.screenshot({ path: OUT + '/terms-me-390.png', fullPage: true }); await x.locator('.pset a', { hasText: '약관' }).click(); await x.locator('.legalbox h3', { hasText: '1. 전문가 약관' }).waitFor(); need(await x.locator('.legalbox').count() === 4 && !await x.locator('.note.warn').count() && await wide(x) <= 0, '전문가의 약관 화면'); await x.screenshot({ path: OUT + '/terms-pro-390.png' })
  // 서약서가 생기기 전부터 활동한 전문가: 앱을 열면 어느 화면이든 서약서가 먼저 나오고, 서약하면 보던 화면으로 이어지며 다시 묻지 않는다
  const db = new pg.Client(process.env.DATABASE_URL); await db.connect(); const forget = (email: string) => db.query(`DELETE FROM consents WHERE type='pro_pledge' AND user_id=(SELECT id FROM users WHERE email=$1)`, [email])
  for (const [w, l, mail] of [[390, 'ko', 'chuyengia2@demo.care'], [320, 'vi', 'chuyengia2@demo.care'], [1280, 'en', 'chuyengia2@demo.care']] as const) {
    await forget(mail); const g = await page(w, l); await g.goto(CHECK + '/guide'); await g.evaluate(async (b: string) => { await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b }) }, JSON.stringify({ email: mail, password }))
    await g.goto(CHECK + '/expert/payouts'); await g.locator('.plgate').waitFor(); need(!await g.locator('.tabs').count(), w + ': 서약 전에 메뉴가 보임'); need(await g.locator('.plgate .legal h3').count() === 7 && await g.locator('.pltext').evaluate((e: Element) => e.scrollHeight <= e.clientHeight + 1), w + ': 서약서 본문이 다 보이지 않음')
    need(await wide(g) <= 0, w + ': 서약 화면이 옆으로 넘침'); await g.screenshot({ path: `${OUT}/terms-gate-${w}.png`, fullPage: true }); await g.locator('.plgate form button[type=submit]').click(); await g.waitForTimeout(200); need(await g.locator('.plgate').count() === 1, w + ': 체크하지 않고 넘어감')
    await g.locator('.plgate .pledge input').check(); await g.locator('.plgate form button[type=submit]').click(); await g.locator('.tabs').waitFor(); need(/\/expert\/payouts$/.test(g.url()), w + ': 보던 화면이 아님'); await g.reload(); await g.locator('.tabs').waitFor(); need(!await g.locator('.plgate').count(), w + ': 서약을 다시 물음'); await g.context().close()
  }
  await forget('chuyengia3@demo.care'); await db.end()
  // 서약 명단: 서약 전과 서약함이 나뉘고, 이름을 누르면 전문가 상세에서 일시와 버전을 본다
  await a.evaluate(async (b: string) => { await fetch('/api/auth/logout', { method: 'POST' }); await fetch('/api/auth/email/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: b }) }, JSON.stringify({ name: 'Thợ Cam Kết', lang: 'vi', terms: true, privacy: true, marketing: false, pledge: true, as: 'expert', email: `camket${Date.now()}@demo.care`, password: 'mat-khau-dai-12', phone: '0901234567' }))
  for (const [w, l] of [[1360, 'ko'], [390, 'ko'], [320, 'vi']] as const) {
    const m = await admin(w, l); await m.goto(CHECK + '/admin/check/terms?doc=pro_pledge'); const tabs = m.locator('.satabs:not(.tmform *) button'), rows = m.locator('tr', { has: m.locator('.plid') }); await rows.first().waitFor(); const n = await rows.count(); await m.screenshot({ path: `${OUT}/terms-pledges-${w}.png`, fullPage: true }); need(await wide(m) <= 0, w + ': 명단이 옆으로 넘침'); need(!/\b(pl|tm|ss|cx)\.[a-z_]+/.test(await m.locator('body').innerText()), w + ': 명단 번역 누락')
    await tabs.nth(1).click(); need(await rows.count() >= 1 && await rows.count() < n && await rows.filter({ hasText: 'Thợ Cam Kết' }).count() === 1, w + ': 서약한 사람이 나오지 않음'); await tabs.nth(2).click(); await rows.first().locator('a').click(); await m.locator('.xcols .plid').waitFor(); await m.locator('.xbox', { has: m.locator('.plid') }).screenshot({ path: `${OUT}/terms-pledge-box-${w}.png` }); need(await wide(m) <= 0, w + ': 상세가 옆으로 넘침'); await m.close()
  }
  { // 전문가 관리: 카드에 서약 여부가 보이고 필터로 서약 전만 볼 수 있다
    const m = await admin(390); await m.goto(CHECK + '/admin/check/experts'); await m.locator('.xpcard').first().waitFor(); need(await m.locator('.xpcard .plno').count() === 1 && await m.locator('.xpcard .plyes').count() >= 2, '카드의 서약 여부가 다름'); await m.screenshot({ path: OUT + '/terms-cards-390.png' })
    await m.goto(CHECK + '/admin/check/experts?pledge=0'); await m.locator('.xpcard').first().waitFor(); need(await m.locator('.xpcard').count() === 1 && await m.locator('.xpcard .plno').count() === 1, '서약 전만 보는 필터'); await m.context().close()
  }
  for (const [w, l] of [[390, 'ko'], [320, 'vi']] as const) { const m = await admin(w, l); need(await wide(m) <= 0, w + ': 옆으로 넘침'); need((await m.locator('.tmdocs button').first().boundingBox())!.height < 90, w + ': 문서 고르는 칸이 눌림'); need(!/\btm\.[a-z_]+/.test(await m.locator('body').innerText()), w + ': 번역 누락'); await m.screenshot({ path: `${OUT}/terms-${w}.png`, fullPage: true }) }
} catch (e) { problems.push((e as Error).message.slice(0, 400)) }
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
