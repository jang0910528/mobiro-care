// 승인된 전문가의 첫 입력: 승인 알림에서 예약 탭의 양식으로 가서 활동 지역과 시간을 한 번 저장하고, 그 뒤로는 내 정보에서만 고친다. 데모 서버 필요: DATABASE_URL. chuyengia2의 지역과 시간을 지우고 다시 넣으므로 check와 함께 돌리지 않는다
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', password = process.env.DEMO_PASSWORD!
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const browser = await chromium.launch(), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const call = (p: any, method: string, path: string, body: unknown) => p.evaluate(async ([m, u, b]: string[]) => (await fetch('/api' + u, { method: m, headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: b })).ok, [method, path, JSON.stringify(body)])
const open = async (email: string, path: string, width: number, lang = 'ko') => {
  const p = await (await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' })).newPage(); p.setDefaultTimeout(8000)
  p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  await p.goto(CHECK + '/guide'); need(await call(p, 'POST', '/auth/login', { email, password }), email + ' 로그인'); await p.goto(CHECK + path); return p
}
try {
  const { rows: [e] } = await db.query(`SELECT e.id FROM check_experts e JOIN users u ON u.id=e.user_id WHERE u.email='chuyengia2@demo.care'`)
  await db.query('DELETE FROM check_expert_regions WHERE expert_id=$1', [e.id]); await db.query(`UPDATE check_experts SET hours='{}', status='reviewing', approved_at=NULL WHERE id=$1`, [e.id])
  const early = await open('chuyengia2@demo.care', '/expert/bookings', 390); await early.locator('.pfresh').waitFor(); await early.waitForTimeout(500); need(!await early.locator('.aform').count(), '승인 전에 예약 탭에 양식이 나옴')
  const adm = await open('admin@demo.care', '/guide', 390); need(await call(adm, 'POST', `/admin/check/experts/${e.id}`, { status: 'approved' }), '승인하지 못함')
  await Promise.all([[320, 'vi'], [390, 'vi'], [390, 'en'], [1360, 'ko']].map(async ([w, lang]) => {
    const p = await open('chuyengia2@demo.care', '/expert/bookings', w as number, lang as string); await p.locator('.aform').waitFor(); await p.waitForTimeout(300)
    need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang} ${w}: 화면이 옆으로 넘침`); await p.screenshot({ path: `${OUT}/start-${w}-${lang}.png` })
  }))
  const p = await open('chuyengia2@demo.care', '/expert', 390)
  await p.getByRole('link', { name: '활동 지역과 시간 입력' }).waitFor(); await p.locator('.bell').first().click()
  await p.getByText('눌러서 활동 지역과 시간을 입력하면').click(); await p.waitForURL('**/expert/bookings'); await p.locator('.aform').waitFor(); await p.screenshot({ path: OUT + '/start-390-ko.png', fullPage: true })
  await p.getByRole('button', { name: '저장', exact: true }).click(); await p.getByText('활동 지역을 하나 이상 선택해 주세요.').waitFor()
  await p.locator('.aform details summary').first().click(); await p.locator('.aform details .fee input[type=checkbox]').first().check(); const fee = p.locator('.aform details .fee input[inputmode=numeric]').first()
  await fee.fill('200001'); await p.getByRole('button', { name: '저장', exact: true }).click(); await p.getByText('출장비는 지역마다 최대').waitFor(); await p.screenshot({ path: OUT + '/start-fee.png', fullPage: true }); await fee.fill('200000'); await p.getByRole('button', { name: '저장', exact: true }).click()
  await p.getByText('저장했어요. 수정은 내 정보에서').waitFor(); await p.locator('.pfresh').waitFor(); need(!await p.locator('.aform').count(), '저장한 뒤에도 예약 탭에 양식이 남음')
  await p.reload(); await p.locator('.pfresh').waitFor(); await p.waitForTimeout(600); need(!await p.locator('.aform').count(), '다시 열면 예약 탭에 양식이 나옴'); await p.screenshot({ path: OUT + '/start-saved.png' })
  await p.locator('.tabs a').first().click(); await p.getByText('활동 중', { exact: true }).waitFor(); need(!await p.getByRole('link', { name: '활동 지역과 시간 입력' }).count(), '저장한 뒤에도 홈에 입력 안내가 남음')
  await p.locator('.tabs a').last().click(); await p.getByText('활동 지역과 시간').click(); await p.waitForURL('**/profile/schedule'); await p.locator('.aform details .fee input[type=checkbox]:checked').first().waitFor()
} catch (e) { problems.push((e as Error).message.slice(0, 400)) }
await browser.close(); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
