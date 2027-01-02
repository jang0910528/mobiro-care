// 방문 현황: 손님이 들어와 화면을 옮기고 나가면 기록되는지, 관리자 화면에 나라·인입경로·본 시간이 보이는지. 데모 서버 필요: DATABASE_URL, DEMO_PASSWORD
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import pg from 'pg'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', CARE = process.env.CARE_URL || 'http://localhost:4000', OUT = process.env.SHOTS || 'test/ui/shots'
mkdirSync(OUT, { recursive: true })
const db = new pg.Client(process.env.DATABASE_URL); await db.connect(); await db.query('DELETE FROM check_visits')
const UA = 'Mozilla/5.0 (Linux; Android 15; SM-S921) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36'
// 나가는 순간의 요청에는 창마다 정한 이름이 아니라 브라우저의 이름이 붙으므로, 손님 브라우저는 처음부터 휴대폰 이름으로 띄운다
const browser = await chromium.launch(), guest = await chromium.launch({ args: [`--user-agent=${UA}`, '--disable-blink-features=AutomationControlled'] }), problems: string[] = [], need = (ok: unknown, m: string) => { if (!ok) problems.push(m) }
const open = async (width: number, lang: string, more = {}, by = browser) => { const p = await (await by.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh', ...more })).newPage(); await p.addInitScript((l: string) => { if (location.protocol !== 'about:') localStorage.setItem('lang', l) }, lang); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); return p }
const rows = async () => (await db.query('SELECT * FROM check_visits ORDER BY at')).rows
const until = async (ok: (r: any[]) => boolean, m: string) => { for (let i = 0; i < 40; i++) { const r = await rows(); if (ok(r)) return r; await new Promise((z) => setTimeout(z, 150)) } problems.push(m + ' ' + JSON.stringify(await rows())); return rows() }
try {
  const c = await open(390, 'ko', {}, guest)
  await c.goto(CHECK + '/?utm_source=zalo&utm_campaign=open', { referer: 'https://www.google.com/' }); await until((r) => r.length === 1, '들어온 기록이 없음')
  await c.waitForTimeout(1500); await c.locator('a[href="/price"]').first().click(); await c.waitForURL('**/price')
  let [v] = await until((r) => r[0]?.pages.price !== undefined, '옮긴 화면이 없음')
  need(v.source === 'zalo' && v.campaign === 'open' && v.landing === 'home' && v.device === 'phone' && v.lang === 'ko' && v.area === 'customer', '기록 값 ' + JSON.stringify(v)); need(v.pages.home >= 2 && v.pages.home <= 8, '홈을 본 시간 ' + v.pages.home); need(v.views === 2, '본 화면 수 ' + v.views)
  await c.waitForTimeout(2200); await c.goto('about:blank'); [v] = await until((r) => r[0]?.pages.price >= 2, '나갈 때 본 시간이 없음')
  // 돌아오면 같은 방문, 30분 뒤면 새 방문
  await c.goto(CHECK + '/guide'); await until((r) => r.length === 1 && r[0].pages.guide !== undefined, '돌아온 것이 새 방문이 됨')
  await c.evaluate(() => { const k = 'visit_customer', x = JSON.parse(localStorage.getItem(k)!); localStorage.setItem(k, JSON.stringify({ ...x, last: x.last - 31 * 60_000 })) })
  await c.goto(CHECK + '/reviews'); const two = await until((r) => r.length === 2, '쉬었다 온 것이 새 방문이 아님'); need(two[0].visitor === two[1]?.visitor && two[1]?.source === 'direct', '다시 온 사람 ' + JSON.stringify(two[1]))
  await c.goto(CHECK + '/expert/'); await until((r) => r.some((x) => x.area === 'expert' && x.landing === 'pro_home'), '정비사 화면 기록이 없음')
  // 안드로이드의 모비로 앱이 열면 앞 사이트 자리에 앱 이름이 온다
  const m = await open(390, 'ko', {}, guest); await m.addInitScript(() => Object.defineProperty(document, 'referrer', { get: () => 'android-app://com.fixed.mobiro.prod.app/' })); await m.goto(CHECK + '/'); await until((r) => r.some((x) => x.source === 'mobiro_app' && x.via === 'inapp' && !x.ref), '모비로 앱에서 온 기록이 없음'); await m.context().close(); await new Promise((z) => setTimeout(z, 400)); await db.query(`DELETE FROM check_visits WHERE source='mobiro_app'`)
  // 로봇과 관리자 화면은 세지 않는다
  const n = (await rows()).length, bot = await open(390, 'vi'); await bot.goto(CHECK + '/'); await bot.waitForTimeout(1500); await bot.goto(CHECK + '/admin'); await bot.waitForTimeout(1000); need((await rows()).length === n, '로봇이나 관리자 화면을 셈')

  // 손님 화면을 열어 본 기기에서 관리자 화면을 열면 그 기기의 방문이 빠진다
  const own = await open(1280, 'ko', {}, guest); await own.goto(CHECK + '/'); await until((r) => r.length === n + 1, '대표의 방문 기록이 없음'); await own.evaluate((pw: string) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email: 'admin@demo.care', password: pw }) }), process.env.DEMO_PASSWORD || 'demo-pass-1')
  await own.goto(CHECK + '/admin/check/visits'); await own.locator('.vtree').first().waitFor(); need((await own.locator('.kbig').first().innerText()) === '2회', '대표 기기의 방문이 빠지지 않음 ' + await own.locator('.kbig').first().innerText()); await own.context().close()

  const put = (country: string, region: string, city: string, source: string, device: string, sec: number, ago: number, count: number, page = 'price') => db.query(`INSERT INTO check_visits (id,visitor,area,at,country,region,city,source,landing,pages,views,seconds,device,lang,via,os) SELECT gen_random_uuid(),gen_random_uuid(),'customer',now()-make_interval(hours=>$1),$2,$3,$4,$5,'home',$6,3,$7::int,$8,'vi',$10,$11 FROM generate_series(1,$9)`, [ago, country, region, city, source, { home: 10, [page]: sec - 10 }, sec, device, count, source === 'facebook' ? 'ad' : 'site', device === 'pc' ? 'windows' : 'ios'])
  await put('VN', 'SG', 'Ho Chi Minh City', 'facebook', 'phone', 130, 30, 14); await put('VN', 'HN', 'Hanoi', 'google', 'pc', 75, 55, 6, 'experts'); await put('KR', '41', 'Goyang-si', 'kakao', 'phone', 320, 80, 5, 'example'); await put('US', 'CA', 'San Jose', 'chotot.com', 'pc', 40, 100, 1)
  await db.query(`INSERT INTO check_visits (id,visitor,area,at,country,region,city,source,landing,pages,views,seconds,device,lang,via,os) SELECT gen_random_uuid(),gen_random_uuid(),'customer',now()-interval '20 hours','SE','BD','Luleå','facebook','home','{"home":4}',1,4,'phone','vi','ad','android' FROM generate_series(1,3)`)
  const a = await open(1280, 'ko'); await a.goto(CARE + '/login'); await a.evaluate((pw: string) => fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email: 'admin@demo.care', password: pw }) }), process.env.DEMO_PASSWORD || 'demo-pass-1')
  const state = await a.context().storageState()
  for (const [w, lang] of [[1280, 'ko'], [390, 'ko'], [320, 'vi'], [768, 'vi']] as const) {
    const p = await open(w, lang, { storageState: state }); await p.goto(CARE + '/admin/check/visits'); await p.locator('.vtree').first().waitFor()
    const fits = async (k: string) => { const x = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); need(x <= 0, `${w} ${k} 넘침 ${x}`); await p.screenshot({ path: `${OUT}/v-${w}-${k}.png`, fullPage: true }) }
    await fits('sum'); const t = await p.locator('main').innerText(); need(!/vs\.|ks\./.test(t), `${w} 번역 없는 글 ${t.match(/\S*[vk]s\.\S*/)}`)
    if (lang === 'ko') for (const s of ['SNS', '페이스북', '광고 클릭', '메신저', '카카오톡', '대한민국', '호찌민', '고양', 'chotot.com', '평균 2분 10초', '알 수 없음', '아이폰', '윈도']) need(t.includes(s), `${w} 요약에 ${s} 없음`)
    if (lang === 'ko') need(/베트남[\s\S]*호찌민[\s\S]*하노이/.test(await p.locator('.vtree').first().locator('> ul > li').first().innerText()), '도시가 나라 아래에 없음')
    await p.locator('.asubs button').nth(1).click(); await p.locator('.vlist tbody tr').first().waitFor(); await fits('list')
    if (lang === 'ko') { const l = await p.locator('.vlist').innerText(); for (const s of ['베트남 › 호찌민', '2분 10초', '이름 붙인 링크: open', '메신저 › 잘로', '다시 옴', '손님 ']) need(l.includes(s), `${w} 기록에 ${s} 없음`) }
    if (w === 1280) {
      const count = () => p.locator('.vlist tbody tr').count(), all = await count(); await p.locator('.vlist tbody .link').nth(4).click(); await p.waitForFunction((n: number) => document.querySelectorAll('.vlist tbody tr').length === n - 1, all)
      await p.locator('.vtests input').check(); await p.waitForFunction(() => document.querySelectorAll('.vlist tbody tr').length === 2); await fits('tests'); await p.locator('.vlist tbody .link').last().click(); await p.waitForFunction(() => document.querySelectorAll('.vlist tbody tr').length === 1)
      await p.locator('.vtests input').uncheck(); await p.waitForFunction((n: number) => document.querySelectorAll('.vlist tbody tr').length === n, all)
    }
    need(!(await p.locator('.vlist').innerText()).includes('Luleå'), `${w} 자동 접속이 기록에 섞임`); await p.locator('.asubs button').first().click(); await p.locator('.note .link').click(); await p.waitForFunction(() => document.querySelectorAll('.vlist tbody tr').length === 3); need(await p.locator('.vbots input').isChecked(), `${w} 자동 접속 의심이 골라지지 않음`); await fits('bots')
    if (w === 768) { await p.locator('.vlist tbody .link').first().click(); await p.waitForFunction(() => document.querySelectorAll('.vlist tbody tr').length === 2) } // 마지막 폭에서 되돌린다
    await p.locator('.vbots input').uncheck(); await p.locator('.vlist tbody tr').nth(3).waitFor()
    await p.locator('.kbar select').last().selectOption('expert'); await p.waitForTimeout(500); need((await p.locator('.vlist tbody tr').count()) === 1, '정비사 화면만 고르지 못함')
    await p.context().close()
  }
} catch (x) { problems.push('중단: ' + (x as Error).message.slice(0, 600)) }
await Promise.all([browser.close(), guest.close()]); await db.end()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n${problems.join('\n')}` : '✔ 문제 없음'); process.exit(problems.length ? 1 : 0)
