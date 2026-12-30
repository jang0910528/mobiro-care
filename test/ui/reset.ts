// 비밀번호 찾기 화면. 서버에 RESEND_API_KEY, MAIL_FROM과 MAIL_API_URL(test/fake-mail.ts)을 넣어야 한다: CHECK_URL, BASE_URL, DEMO_PASSWORD, MAIL_API_URL
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', CARE = process.env.BASE_URL || 'http://localhost:4000', MAIL = process.env.MAIL_API_URL || 'http://127.0.0.1:4557', OUT = process.env.SHOTS || 'test/ui/shots'
const browser = await chromium.launch(), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const LINK = { ko: '비밀번호를 잊으셨나요?', vi: 'Quên mật khẩu?' }
const codeFor = async (to: string) => { for (let i = 0; i < 40; i++) { const m: any = await (await fetch(`${MAIL}/last?to=${encodeURIComponent(to)}`)).json(); if (m) return /\d{6}/.exec(m.subject)![0]; await new Promise((ok) => setTimeout(ok, 100)) } throw new Error('메일이 오지 않음') }
const go = async (name: string, w: number, lang: 'ko' | 'vi', url: string, to: string, open: string | null, done: string, pw = 'mat-khau-moi-12') => {
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, serviceWorkers: 'block' }); await ctx.addInitScript((l: string) => localStorage.setItem('lang', l), lang)
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message))
  const shot = async (n: string) => { need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${n}: 가로 스크롤`); await p.screenshot({ path: `${OUT}/r-${name}-${n}.png`, fullPage: true }) }
  try {
    await p.goto(url); if (open) await p.getByRole('button', { name: open }).click()
    await p.getByRole('button', { name: LINK[lang] }).click(); await shot('1'); await p.locator('input[type=email]').fill(to); await p.locator('button[type=submit]').click()
    const code = p.locator('input[autocomplete=one-time-code]'); await code.waitFor(); await shot('2'); const right = await codeFor(to)
    await code.fill(right === '000000' ? '000001' : '000000'); await p.locator('input[type=password]').fill(pw); await p.locator('button[type=submit]').click(); await p.locator('.error').first().waitFor()
    await code.fill(right); await p.locator('button[type=submit]').click(); await p.locator(done).first().waitFor()
  } catch (e) { problems.push(name + ': ' + (e as Error).message.slice(0, 300)) }
  await ctx.close()
}
await Promise.all([
  go('customer', 390, 'ko', CHECK + '/me', 'khach@demo.care', '이메일로 로그인', '.mecard'), go('expert', 320, 'vi', CHECK + '/expert', 'chuyengia1@demo.care', 'email', '.pcount'), go('admin', 1280, 'ko', CHECK + '/admin', 'admin@demo.care', null, '.desk.adm'),
  (async () => { const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); await p.addInitScript(() => localStorage.setItem('lang', 'ko')); await p.goto(CARE + '/me'); await p.getByRole('button', { name: '이메일로 로그인' }).click(); await p.locator('input[type=password]').waitFor(); need(!await p.getByText(LINK.ko).count(), 'Care 화면이 바뀜') })().catch((e) => problems.push('Care: ' + e.message.slice(0, 200))),
])
await browser.close(); console.log(problems.length ? '문제:\n' + problems.join('\n') : '문제 없음'); process.exit(problems.length ? 1 : 0)
