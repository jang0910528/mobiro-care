import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { admin, app, Client, customer, pool, q, tomorrow } from './helpers.ts'
import { cityKo, deviceOf, isServerHost, KINDS, osOf, PAGES, pageOf, SECTIONS, SOURCES, sourceOf, viaOf } from '../shared/visit.ts'
import { isBot, purgeVisits } from '../server/check/visits.ts'

after(async () => { delete process.env.VERCEL; await app.close(); await pool.end() })
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
const HCM = { 'x-vercel-ip-country': 'VN', 'x-vercel-ip-country-region': 'SG', 'x-vercel-ip-city': 'Ho%20Chi%20Minh%20City' }, SEOUL = { 'x-vercel-ip-country': 'KR', 'x-vercel-ip-country-region': '11', 'x-vercel-ip-city': 'Seoul' }
const visit = (o: any = {}) => ({ id: crypto.randomUUID(), visitor: crypto.randomUUID(), area: 'customer', landing: 'home', lang: 'vi', views: 1, pages: { home: 0 }, from: {}, ...o })
const hit = (b: any, h: any = {}, c = new Client()) => c.call('POST', '/check/visit', b, { 'user-agent': PHONE, ...h })
const today = tomorrow(0), range = `from=${today}&to=${today}`

it('들어온 곳을 가른다', () => {
  const s = (f: any, ua = PHONE) => sourceOf(f, ua)
  assert.deepEqual([s({ utm: 'Zalo' }), s({ utm: 'fb', ref: 'www.google.com' }), s({ utm: 'Banner-Tet' }), s({ click: 'google', ref: 'x.com' })], ['zalo', 'facebook', 'banner-tet', 'google'])
  assert.deepEqual(['l.facebook.com', 'www.google.com.vn', 'com.zing.zalo', 'm.search.naver.com', 'mobiro.co', 'www.mobiro.co', 'care.mobiro.co', 'mail.google.com', 'www.chotot.com', 't.me', 'l.instagram.com'].map((ref) => s({ ref })), ['facebook', 'google', 'zalo', 'naver', 'mobiro', 'mobiro', 'care', 'email', 'chotot.com', 'telegram', 'instagram'])
  assert.deepEqual([s({}, PHONE + ' Zalo iOS/500'), s({}, PHONE + ' KAKAOTALK 11'), s({}, PHONE + ' [FBAN/FBIOS]'), s({ app: true }), s({})], ['zalo', 'kakao', 'facebook', 'app', 'direct'])
})
it('모비로 앱에서 온 방문을 모비로 웹사이트와 나누어 남긴다', async () => {
  assert.deepEqual([{ ref: 'com.fixed.mobiro.prod.app' }, { utm: 'mobiro-app' }, { utm: 'Mobiro_App' }, { utm: 'mobiro-web' }, { utm: 'mobiro' }, { ref: 'mobiro.co' }, { utm: 'mobirocare' }, { ref: 'com.zing.zalo' }].map((f) => sourceOf(f, PHONE)), ['mobiro_app', 'mobiro_app', 'mobiro_app', 'mobiro', 'mobiro', 'mobiro', 'care', 'zalo'])
  const adm = await admin(), a = visit({ from: { ref: 'com.fixed.mobiro.prod.app' } }), b = visit({ from: { utm: 'mobiro-app', medium: 'banner' } }); await hit(a); await hit(b)
  const own = (await adm.ok('GET', `/admin/check/visits?${range}`)).sources.find((x: any) => x.key === 'own'), rows = await q('SELECT source,via,ref FROM check_visits WHERE id=ANY($1)', [[a.id, b.id]])
  assert.deepEqual(own.items.map((x: any) => [x.key, x.visits, x.items.map((y: any) => y.key).sort()]), [['mobiro_app', 2, ['inapp', 'inapp|banner']]]); assert.deepEqual(rows, [1, 2].map(() => ({ source: 'mobiro_app', via: 'inapp', ref: null })))
  await q('DELETE FROM check_visits WHERE id=ANY($1)', [[a.id, b.id]])
})
it('세부 인입경로, 운영체제, 묶음을 가른다', () => {
  assert.equal(sourceOf({ utm: 'pwa', app: true }, PHONE), 'app')
  assert.deepEqual([{ utm: 'zalo' }, { click: 'facebook' as const, ref: 'l.facebook.com' }, { ref: 'www.google.com' }, { utm: 'pwa' }, {}].map((f) => viaOf(f, PHONE)), ['link', 'ad', 'site', null, null]); assert.equal(viaOf({}, PHONE + ' Zalo iOS/500'), 'inapp')
  assert.deepEqual([PHONE, PC, 'Mozilla/5.0 (Linux; Android 15; SM-S921) Mobile', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'x'].map(osOf), ['ios', 'windows', 'android', 'mac', 'other'])
  assert.deepEqual(['Goyang-si', 'Seoul', 'Ho Chi Minh City', 'San Jose'].map(cityKo), ['고양', '서울', '호찌민', 'San Jose'])
  for (const x of SOURCES) assert.ok(KINDS[x], x); for (const x of PAGES) assert.ok(SECTIONS[x], x)
})
it('주소의 번호와 열쇠는 화면 이름에 남지 않는다', () => {
  assert.deepEqual([['customer', '/'], ['customer', '/experts'], ['customer', '/experts/abc'], ['customer', '/bookings/1/report'], ['customer', '/s/secret'], ['customer', '/price'], ['customer', '/nowhere'], ['expert', '/'], ['expert', '/inspect/1/2'], ['expert', '/legal']].map(([a, p]) => pageOf(a as any, p)),
    ['home', 'experts', 'expert', 'booking', 'shared', 'price', 'other', 'pro_home', 'pro_inspect', 'legal'])
  assert.deepEqual([PHONE, PC, 'Mozilla/5.0 (Linux; Android 15; SM-X710) Safari', 'Mozilla/5.0 (Linux; Android 15; SM-S921) Mobile Safari'].map(deviceOf), ['phone', 'pc', 'tablet', 'phone'])
  assert.deepEqual([PHONE, 'Mozilla/5.0 (Linux; Android 13; CUBOT P80) Mobile Safari', 'Googlebot/2.1', 'facebookexternalhit/1.1', ''].map(isBot), [false, false, true, true, true])
})
it('나라, 지역, 인입경로, 본 화면과 시간을 남기고 통계에 보인다', async () => {
  process.env.VERCEL = '1'
  const adm = await admin(), a = visit({ from: { ref: 'l.facebook.com', campaign: 'Tết' } }), b = visit({ landing: 'price', pages: { price: 0 }, lang: 'ko' })
  for (const r of [await hit(a, HCM), await hit({ ...a, views: 1, pages: { home: 20, price: 40 } }, HCM), await hit({ ...a, views: 0, pages: { price: 10 } }, HCM), await hit(b, { ...SEOUL, 'user-agent': PC }), await hit(visit({ visitor: b.visitor }), { ...SEOUL, 'user-agent': PC })]) assert.equal(r.status, 200)
  const d = await adm.ok('GET', `/admin/check/visits?${range}`)
  assert.deepEqual([d.total.visits, d.total.visitors, d.total.fresh, d.total.back, d.total.seconds], [3, 2, 2, 0, 23])
  const flat = (g: any[]): any[] => g.map((x) => [x.key, x.visits, x.visitors, ...(x.items.length ? [flat(x.items)] : [])])
  assert.deepEqual(flat(d.sources), [['direct', 2, 1, [['direct', 2, 1, [[null, 2, 1]]]]], ['sns', 1, 1, [['facebook', 1, 1, [['site|Tết', 1, 1]]]]]]); assert.equal(d.sources[1].seconds, 70)
  // 나라 아래에 도시가 들어간다
  assert.deepEqual(flat(d.places), [['KR', 2, 1, [['Seoul', 2, 1]]], ['VN', 1, 1, [['Ho Chi Minh City', 1, 1]]]])
  assert.deepEqual(flat(d.devices), [['pc', 2, 1, [['windows', 2, 1]]], ['phone', 1, 1, [['ios', 1, 1]]]]); assert.deepEqual(flat(d.langs).map((x) => x[0]).sort(), ['ko', 'vi'])
  const look = d.pages.find((r: any) => r.key === 'look'); assert.deepEqual([look.visits, look.items.find((r: any) => r.key === 'price').visits], [3, 2]); assert.equal(d.hours.reduce((n: number, r: any) => n + r.visits, 0), 3); assert.equal(d.rows[0].visits, 3)
  const { rows } = await adm.ok('GET', `/admin/check/visits/list?${range}`), v = rows.find((r: any) => r.id === a.id)
  assert.deepEqual([v.seconds, v.views, v.pages, v.campaign, v.device, v.lang, v.back], [70, 2, { home: 20, price: 50 }, 'Tết', 'phone', 'vi', false]); assert.equal(rows[0].back, true)
  const file = await adm.get(`/admin/check/visits.csv?${range}`); assert.match(file.text, /sns,facebook,site,l\.facebook\.com,,Tết,home/); assert.match(file.text, /Ho Chi Minh City/)
  assert.equal((await adm.ok('GET', `/admin/check/visits?${range}&area=expert`)).total.visits, 0)
  // 예전에 왔던 사람은 다시 온 사람으로 센다
  await q(`INSERT INTO check_visits (id,visitor,area,at,source,landing,device,lang) VALUES (gen_random_uuid(),$1,'customer',now()-interval '3 days','direct','home','pc','ko')`, [b.visitor])
  const again = (await adm.ok('GET', `/admin/check/visits?${range}`)).total; assert.deepEqual([again.fresh, again.back], [1, 1])
})
it('접속 주소와 회원은 남기지 않고, 관리자와 로봇은 세지 않는다', async () => {
  const cols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='check_visits'`)).map((r) => r.c); assert.ok(!cols.some((c) => /ip|user/.test(c)))
  const n = async () => (await q('SELECT 1 FROM check_visits')).length, was = await n(), adm = await admin()
  await hit(visit(), {}, adm); await hit(visit(), { 'user-agent': 'Googlebot/2.1' }); assert.equal(await n(), was)
  await hit(visit(), {}, await customer()); assert.equal(await n(), was + 1)
  // Vercel이 아닌 서버에서는 머리글의 나라를 믿지 않는다
  delete process.env.VERCEL; const x = visit(); await hit(x, HCM); assert.equal((await q('SELECT country FROM check_visits WHERE id=$1', [x.id]))[0].country, null)
})
it('시험한 기기의 방문은 지난 것과 앞으로의 것이 모두 빠지고, 되돌릴 수 있다', async () => {
  const adm = await admin(), n = async () => (await adm.ok('GET', `/admin/check/visits?${range}`)).total.visits, was = await n()
  const list = async (t = '') => (await adm.ok('GET', `/admin/check/visits/list?${range}${t}`)).rows.map((r: any) => r.id)
  const a = visit(), b = visit(); await hit(a); await hit(b); assert.equal(await n(), was + 2)
  await adm.ok('PUT', `/admin/check/visits/${a.id}/test`, { test: true }); await hit(visit({ visitor: a.visitor })); assert.equal(await n(), was + 1)
  assert.ok(!(await list()).includes(a.id)); assert.ok((await list('&show=tests')).includes(a.id)); assert.ok(!(await adm.get(`/admin/check/visits.csv?${range}`)).text.includes(a.id))
  await adm.ok('PUT', `/admin/check/visits/${a.id}/test`, { test: false }); assert.equal(await n(), was + 3)
  // 관리자 화면을 연 기기, 관리자로 로그인한 채 연 손님 화면, 시험 링크
  await adm.ok('POST', '/admin/check/visits/mine', { visitor: a.visitor }); assert.equal(await n(), was + 1)
  await hit(visit({ visitor: b.visitor }), {}, adm); assert.equal(await n(), was)
  const c = visit({ from: { utm: 'test' } }); await hit(c); await hit(visit({ visitor: c.visitor })); assert.equal(await n(), was)
  const u = await customer(); assert.equal((await u.call('PUT', `/admin/check/visits/${a.id}/test`, { test: false })).status, 403); assert.equal((await u.call('POST', '/admin/check/visits/mine', { visitor: a.visitor })).status, 403)
  assert.equal((await adm.call('PUT', `/admin/check/visits/${crypto.randomUUID()}/test`, { test: true })).status, 404)
})
it('자동 접속으로 의심되는 방문은 따로 빼고, 실제 손님이면 되돌린다', async () => {
  process.env.VERCEL = '1'
  const LULEA = { 'x-vercel-ip-country': 'SE', 'x-vercel-ip-country-region': 'BD', 'x-vercel-ip-city': 'Lule%C3%A5' }
  const adm = await admin(), sum = () => adm.ok('GET', `/admin/check/visits?${range}`), was = await sum(), list = async (show: string) => (await adm.ok('GET', `/admin/check/visits/list?${range}&show=${show}`)).rows
  const fb = visit({ from: { click: 'facebook' }, pages: { home: 26 } }), utc = visit({ tz: 'UTC' }), auto = visit({ auto: true }), vn = visit({ tz: 'Asia/Ho_Chi_Minh' }), swede = visit({ tz: 'Europe/Stockholm' })
  await hit(fb, LULEA); await hit(utc, HCM); await hit(auto, HCM); await hit(vn, HCM); await hit(swede, LULEA); await hit({ ...swede, pages: { price: 30 } }, LULEA)
  let now = await sum(); assert.deepEqual([now.total.visits - was.total.visits, now.bots - was.bots], [2, 3], '둘째 화면까지 본 스웨덴 손님은 센다')
  const why = Object.fromEntries((await list('bots')).map((r: any) => [r.id, r.why])); assert.deepEqual([why[fb.id], why[utc.id], why[auto.id], why[vn.id], why[swede.id]], ['city', 'clock', 'auto', undefined, undefined])
  const real = (await list('real')).map((r: any) => r.id); assert.ok(real.includes(vn.id) && !real.includes(fb.id)); assert.ok(!(await adm.get(`/admin/check/visits.csv?${range}`)).text.includes('Luleå,sns,facebook'))
  await adm.ok('PUT', `/admin/check/visits/${fb.id}/real`); await hit(visit({ visitor: fb.visitor }), LULEA); now = await sum(); assert.deepEqual([now.total.visits - was.total.visits, now.bots - was.bots], [4, 2])
  assert.equal((await (await customer()).call('PUT', `/admin/check/visits/${fb.id}/real`)).status, 403); assert.equal((await adm.call('PUT', `/admin/check/visits/${crypto.randomUUID()}/real`)).status, 404)
  assert.deepEqual(['fwdproxy-lla-001.fbsv.net', 'ec2-1-2-3-4.compute-1.amazonaws.com', 'static.vnpt.vn', 'notfbsv.net', 'dynamic-ip.viettel.vn'].map(isServerHost), [true, true, false, false, false])
})
it('잘못된 값과 남의 방문은 받지 않고, 지나치게 많으면 더 적지 않는다', async () => {
  for (const b of [{}, visit({ pages: { '/secret': 1 } }), visit({ area: 'admin' }), visit({ pages: { home: -5 } }), visit({ id: 'x' })]) assert.equal((await hit(b)).status, 400)
  const v = visit({ pages: { home: 5 } }); await hit(v); await hit({ ...v, visitor: crypto.randomUUID(), pages: { home: 500 } })
  assert.equal((await q('SELECT seconds FROM check_visits WHERE id=$1', [v.id]))[0].seconds, 5)
  const c = new Client(); await q(`INSERT INTO login_attempts (key) SELECT 'visit:'||$1 FROM generate_series(1,200)`, [c.ip])
  const w = visit(); assert.equal((await hit(w, {}, c)).status, 200); assert.equal((await q('SELECT 1 FROM check_visits WHERE id=$1', [w.id])).length, 0)
})
it('관리자만 보고, 오래된 기록은 지운다', async () => {
  const c = await customer(); for (const u of ['visits', 'visits/list', 'visits.csv']) { assert.equal((await c.get(`/admin/check/${u}?${range}`)).status, 403); assert.equal((await new Client().get(`/admin/check/${u}?${range}`)).status, 401) }
  await q(`UPDATE check_visits SET at=now()-interval '401 days' WHERE id=(SELECT id FROM check_visits LIMIT 1)`); const n = (await q('SELECT 1 FROM check_visits')).length
  await purgeVisits(); assert.equal((await q('SELECT 1 FROM check_visits')).length, n - 1)
})
