// 관리자 전문가 관리: 상태별 인원, 한 화면에 다섯 명, 필터와 찾기, 카드를 눌러 여는 상세, 심사. 데모 서버 필요: DATABASE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots', PW = process.env.DEMO_PASSWORD || 'demo-pass-1', URL_ = CHECK + '/admin/check/experts'
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect()
const problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }, b = await chromium.launch()
try {
  for (const [name, n, status] of [['Nguyễn Nhựt Duy Khang Trường Sơn', 1, 'applied'], ['Võ Anh Trí', 12, 'reviewing'], ['Trần Minh', 0, 'needs_info']] as const) {
    const u = (await db.query(`INSERT INTO users (name,email,contact_phone,is_test) VALUES ($1,$2,'+84945123602',true) RETURNING id`, [name, `x${n}@demo.care`])).rows[0].id
    const e = (await db.query(`INSERT INTO check_experts (user_id,intro,career_years,career,not_dealer,status,is_test) VALUES ($1,'Xin chào',8,'Garage A',true,$2,true) RETURNING id`, [u, status])).rows[0].id
    await db.query('INSERT INTO check_expert_regions (expert_id,region_id) SELECT $1,id FROM regions WHERE active ORDER BY sort LIMIT $2', [e, n])
  }
  const left = (await db.query(`INSERT INTO users (name,email,contact_phone,is_test) VALUES ('Thợ Mới','moi@demo.care','+84912000345',true) RETURNING id`)).rows[0].id; await db.query(`INSERT INTO consents (user_id,type,version,granted) VALUES ($1,'pro_terms','x',true)`, [left])
  const first = await b.newContext({ serviceWorkers: 'block' }), l = await first.newPage(); await l.goto(CHECK + '/admin'); need(await l.evaluate((password: string) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email: 'admin@demo.care', password }) }).then((r) => r.ok), PW), '로그인 실패'); const state = await first.storageState()
  for (const [w, lang] of [[390, 'ko'], [1440, 'ko'], [320, 'vi'], [768, 'vi'], [900, 'vi']] as const) {
    const c = await b.newContext({ viewport: { width: w, height: w > 860 ? 900 : 844 }, serviceWorkers: 'block', storageState: state, reducedMotion: 'reduce' }), p = await c.newPage(); p.setDefaultTimeout(9000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.addInitScript((x: string) => localStorage.setItem('lang', x), lang)
    const look = async (k: string) => { await p.waitForLoadState('networkidle'); const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); need(over <= 0, `${w} ${k} 넘침 ${over}`); const miss = (await p.locator('body').innerText()).match(/\b(cx|mb|ss|cp|ck|af)\.[a-z_]+\b/); need(!miss, `${w} ${k} 번역 없음 ${miss?.[0]}`); await p.screenshot({ path: `${OUT}/xp-${w}-${k}.png`, fullPage: k !== 'list' }) }
    const cards = p.locator('.xpcard'), box = async (k: string) => Number(await p.locator(`.xcount .${k} b`).innerText())
    await p.goto(URL_); await cards.first().waitFor(); await p.waitForFunction(() => /\d/.test(document.querySelector('.xcount b')!.textContent!)); await look('list')
    need(await cards.count() === await box('all') && await box('waiting') === 2 && await box('unfinished') === 1, `${w} 인원이 목록과 다름`); need(!/\d{7}/.test((await p.locator('.xlist').innerText()).replace(/ /g, '')), `${w} 목록에 전체 연락처가 보임`)
    if (w === 390) { const end = await cards.nth(4).boundingBox(), bar = await p.locator('.atabs').boundingBox(); need(end!.y + end!.height <= bar!.y - 30, `다섯 명이 한 화면에 안 들어감 ${end!.y + end!.height} > ${bar!.y}`) }
    if (lang === 'ko') { const t = await cards.filter({ hasText: 'Võ Anh Trí' }).innerText(); need(/심사 대기/.test(t) && /경력 8년 · [^,]+, [^,]+ 외 10곳/.test(t), '카드 글이 다름: ' + t) }
    for (const k of ['waiting', 'approved', 'unfinished']) { await p.locator(`.xcount .${k}`).click(); await p.waitForURL(/status=/); const n = await box(k); await p.waitForFunction((n: number) => document.querySelectorAll('.xpcard').length === n, n) }
    await cards.first().click(); await p.locator('.xone dl').waitFor(); await look('left'); await p.locator('.xback').click(); await cards.first().waitFor(); need(/status=unfinished/.test(p.url()), `${w} 돌아오면 고른 칸이 풀림`)
    await p.locator('.xcount .all').click(); await p.locator('.xfind .btn').click(); await p.locator('select[name=status]').selectOption('needs_info'); await p.waitForFunction(() => document.querySelectorAll('.xpcard').length === 1); await look('filter'); await p.locator('.xfilter .link').click(); await p.waitForFunction(() => document.querySelectorAll('.xpcard').length > 3)
    await p.locator('.xfind input').fill('Võ Anh'); await p.waitForFunction(() => document.querySelectorAll('.xpcard').length === 1); await cards.first().click({ position: { x: 8, y: 8 } }); await p.locator('.xhero').waitFor(); await look('wait'); need(await p.locator('dialog').count() === 0 && (await p.locator('.xhero').innerText()).includes('+84945123602'), `${w} 상세가 화면이 아니거나 연락처가 없음`)
    await p.locator('.xacts .btn').nth(1).click(); await p.locator('dialog textarea').waitFor(); await look('ask'); await p.locator('dialog button[type=submit]').click(); need(await p.locator('dialog').count() === 1, `${w} 사유 없이 보완 요청이 됨`); await p.keyboard.press('Escape'); await p.locator('dialog').waitFor({ state: 'detached' })
    await p.goto(URL_ + '?status=approved'); await cards.last().scrollIntoViewIfNeeded(); await cards.last().click(); await p.locator('.xhero').waitFor(); need(await p.evaluate(() => scrollY) === 0, `${w} 상세가 맨 위가 아님`); await look('detail')
    if (w === 390) {
      await p.goto(URL_ + '?status=applied'); await cards.first().click(); await p.locator('.xacts .main').click(); await p.locator('dialog button[type=submit]').click(); await p.locator('dialog').waitFor({ state: 'detached' }); await p.locator('.xhero .status.ok').waitFor()
      await p.locator('.xback').click(); await p.locator('.state').waitFor(); need(await box('waiting') === 1, '승인했는데 심사 대기가 줄지 않음'); await db.query(`UPDATE check_experts SET status='applied' WHERE career='Garage A' AND status='approved'`)
    }
    await c.close(); console.log('✔', w, lang)
  }
} catch (e) { problems.push('중단: ' + (e as Error).message.slice(0, 600)) }
await b.close(); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
