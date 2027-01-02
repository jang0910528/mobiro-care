// 목록의 필터: 관리자 예약·전문가·회원·후기·지급 내역, 고객의 전문가 찾기와 후기
import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { payState } from '../shared/check.ts'
import { admin, app, checkBooking, Client, customer, expert, one, openCheck, pool, q, tomorrow } from './helpers.ts'

after(async () => { await app.close(); await pool.end() })
await openCheck()
const adm = await admin(), guest = new Client()
const a = await expert(adm), b = await expert(adm, {}, { regions: [{ region_id: 5, travel_fee: 0 }, { region_id: 1, travel_fee: 50_000 }] })
await q('UPDATE check_experts SET ev=(id=$1)', [b.expertId])
const list = async (s: string) => (await adm.ok('GET', '/admin/check/bookings?' + s)).map((r: any) => r.id as string)
const pay = (id: string, amount: number, ref: string) => adm.ok('POST', `/admin/check/bookings/${id}/payment`, { amount, bank_ref: ref, note: '' })
const x = await checkBooking(a, 'requested', { date: tomorrow(3) }), y = await checkBooking(a, 'accepted', { date: tomorrow(5) }), z = await checkBooking(b, 'accepted', { date: tomorrow(3), expected_total: 1_100_000 })

it('예약을 입금 상태로 거르면 화면에 보이는 상태와 같은 예약만 나온다', async () => {
  const told = await checkBooking(a, 'accepted', { date: tomorrow(6) }); await told.c.ok('POST', `/check/bookings/${told.id}/transfer-reported`)
  const part = await checkBooking(a, 'accepted', { date: tomorrow(7) }); await pay(part.id, 500_000, 'F-PART')
  const late = await checkBooking(a, 'accepted', { date: tomorrow(8) }); await late.c.ok('POST', `/check/bookings/${late.id}/cancel`, { expected_refund: 0 })
  const back = await checkBooking(a, 'accepted', { date: tomorrow(9) }); await back.c.ok('POST', `/check/bookings/${back.id}/cancel`, { expected_refund: 0 }); await pay(back.id, 300_000, 'F-BACK')
  await pay(z.id, 1_100_000, 'F-DONE')
  for (const [s, id] of [['later', x.id], ['before', y.id], ['checking', told.id], ['part', part.id], ['none', late.id], ['refund_due', back.id], ['done', z.id]]) assert.deepEqual(await list('pay=' + s), [id], s)
  const made = async () => { for (const r of await q(`SELECT b.*, (SELECT coalesce(sum(amount),0)::int FROM check_ledger l WHERE l.booking_id=b.id AND kind='payment') AS paid,(SELECT coalesce(sum(amount),0)::int FROM check_ledger l WHERE l.booking_id=b.id AND kind='refund') AS refunded FROM check_bookings b`)) assert.deepEqual(await list(`q=${r.code}&pay=${payState(r as any, r as any)}`), [r.id], r.code) }
  await made(); await q('UPDATE check_bookings SET refund_due=0 WHERE id=$1', [back.id]); await made(); assert.ok((await list('pay=done')).includes(back.id))
})
it('예약을 기간, 지역, 전문가로 거르고 시험 예약을 뺀다', async () => {
  const day = tomorrow(3), today = tomorrow(0)
  assert.deepEqual(new Set(await list(`by=slot&from=${day}&to=${day}`)), new Set([x.id, z.id])); assert.deepEqual(await list(`by=slot&from=${day}&to=${day}&expert=${b.expertId}`), [z.id])
  assert.ok((await list(`from=${today}&to=${today}`)).includes(y.id)); assert.deepEqual(await list(`from=${tomorrow(1)}`), []); assert.deepEqual(await list(`to=${tomorrow(-1)}`), [])
  // 베트남 날짜로 자른다: 한국이나 UTC로는 다른 날이어도 베트남에서 그날이면 들어온다
  await q(`UPDATE check_bookings SET created_at='2027-01-31T17:30:00Z' WHERE id=$1`, [y.id]); assert.deepEqual(await list('from=2027-02-01&to=2027-02-01'), [y.id])
  assert.deepEqual(await list('region=1'), []); assert.ok((await list('region=5')).length >= 3)
  await q('UPDATE check_bookings SET is_test=true WHERE id=$1', [x.id]); assert.ok(!(await list('real=1')).includes(x.id)); assert.ok((await list('')).includes(x.id))
  assert.equal((await adm.get('/admin/check/bookings?from=abc')).status, 400); assert.equal((await adm.get('/admin/check/bookings?pay=x')).status, 400)
})
it('전문가를 지역과 전기차로 거른다', async () => {
  const of = async (s: string) => (await adm.ok('GET', '/admin/check/experts?' + s)).map((r: any) => r.id)
  assert.deepEqual(await of('region=1'), [b.expertId]); assert.deepEqual(await of('ev=1'), [b.expertId]); assert.deepEqual(await of('ev=0'), [a.expertId]); assert.equal((await of('region=5')).length, 2)
})
it('전문가 관리: 상태마다 인원을 세고, 신청서를 내지 않은 사람은 청할 때만 함께 준다', async () => {
  const get = (s: string) => adm.ok('GET', '/admin/check/experts' + s), was = await get('/counts')
  const u = (await one(`INSERT INTO users (name,email,contact_phone) VALUES ('Chưa Nộp Đơn','chuanopdon@that.vn','0912345678') RETURNING id`))!.id; await q(`INSERT INTO consents (user_id,type,version,granted) VALUES ($1,'pro_terms','x',true)`, [u])
  await q(`UPDATE check_experts SET status='reviewing' WHERE id=$1`, [a.expertId])
  assert.deepEqual(await get('/counts'), { all: was.all + 1, waiting: was.waiting + 1, approved: was.approved - 1, unfinished: was.unfinished + 1 })
  const all = await get('?all=1'), me = all.find((r: any) => r.id === u); assert.equal(all.length, was.all + 1); assert.deepEqual([me.status, me.phone, me.regions, me.career_years], ['unfinished', '091 *** 678', null, null])
  assert.ok(!(await get('')).some((r: any) => r.id === u)); assert.deepEqual((await get('?status=unfinished')).map((r: any) => r.id), [u]); assert.ok(!(await get('?all=1&region=5')).some((r: any) => r.id === u)); assert.ok(!(await get('?all=1&ev=0')).some((r: any) => r.id === u))
  const row = all.find((r: any) => r.id === b.expertId); assert.ok(Array.isArray(row.regions) && row.regions.length && !/\d{7}/.test(row.phone.replace(/\s/g, '')), '목록에 전체 번호가 있다')
  const seen = await get('/' + b.expertId); assert.ok(!seen.expert.phone.includes('*')); assert.deepEqual(Object.keys(seen.stats).sort(), ['completed', 'rating', 'reviews'])
  assert.equal((await x.c.get('/admin/check/experts/counts')).status, 403); await q(`UPDATE check_experts SET status='approved' WHERE id=$1`, [a.expertId])
})
it('회원을 최근 접속과 예약으로 거른다', async () => {
  const old = await customer('Lâu Rồi'), id = (await old.ok('GET', '/me')).user.id, of = async (s: string) => (await adm.ok('GET', '/admin/check/members?' + s)).rows.map((r: any) => r.id)
  const at = (v: string) => q(`UPDATE users SET last_active_at=now()-$2::interval WHERE id=$1`, [id, v])
  for (const [v, d7, d30, away] of [['2 days', true, true, false], ['10 days', false, true, false], ['40 days', false, false, true]] as const) { await at(v); assert.deepEqual([(await of('seen=d7')).includes(id), (await of('seen=d30')).includes(id), (await of('seen=away')).includes(id)], [d7, d30, away], v) }
  // 찾은 수와 정렬
  const all = await adm.ok('GET', '/admin/check/members'); assert.equal(all.total, all.rows.length); assert.ok(!('total' in all.rows[0])); assert.equal((await adm.ok('GET', '/admin/check/members?q=khong-co-ai')).total, 0)
  for (const [s, k] of [['seen', 'seen_at'], ['joined', 'created_at'], ['opens', 'opens'], ['bookings', 'bookings']] as const) { const v = (await adm.ok('GET', '/admin/check/members?sort=' + s)).rows.map((r: any) => r[k]).filter((n: any) => n !== null); assert.deepEqual(v, [...v].sort((a: any, b: any) => (a < b ? 1 : a > b ? -1 : 0)), s) }
  assert.equal((await adm.get('/admin/check/members?sort=name')).status, 400)
  const has = (await x.c.ok('GET', '/me')).user.id; assert.ok((await of('booked=yes')).includes(has) && !(await of('booked=yes')).includes(id)); assert.ok((await of('booked=no')).includes(id) && !(await of('booked=no')).includes(has))
})
it('평점순으로 전문가를 찾고, 없어진 출장비 무료 조건은 무시한다', async () => {
  const find = async (s: string) => { const r = await guest.ok('GET', '/check/experts?' + s); return [r.experts.map((e: any) => e.id), r.eased] }
  for (const s of ['', 'region=5', 'region=1']) assert.deepEqual(await find(s + '&free=1'), await find(s)); assert.equal((await find('free=1'))[0].length, 2)
  const rate = (bid: string, e: string, n: number) => q(`INSERT INTO check_reviews (booking_id,user_id,expert_id,rating,body) SELECT id,user_id,$2,$3,'Tốt' FROM check_bookings WHERE id=$1`, [bid, e, n])
  await rate(y.id, a.expertId, 5); await rate(z.id, b.expertId, 3); assert.deepEqual((await find('sort=rating'))[0], [a.expertId, b.expertId])
  await q('UPDATE check_reviews SET rating=6-rating'); await q('UPDATE check_reviews SET rating=4 WHERE rating=3'); assert.deepEqual((await find('sort=rating'))[0], [b.expertId, a.expertId])
})
it('후기를 별점, 차종, 전문가로 거른다', async () => {
  await q(`UPDATE check_reviews SET rating=CASE WHEN expert_id=$1 THEN 5 ELSE 2 END`, [a.expertId]); await q(`UPDATE check_bookings SET vehicle=vehicle||'{"make":"Kia","model":"Morning"}' WHERE id=$1`, [z.id])
  const of = async (s: string) => { const r = await guest.ok('GET', '/check/reviews?' + s); assert.deepEqual(r.makes, ['Kia', 'Toyota']); return r.reviews.map((v: any) => v.rating) }
  assert.equal((await of('')).length, 2); assert.deepEqual(await of('stars=5'), [5]); assert.deepEqual(await of('stars=4'), []); assert.deepEqual(await of('stars=low'), [2]); assert.deepEqual(await of('make=Kia'), [2]); assert.deepEqual(await of('make=Kia&stars=5'), [])
  const all = async (s: string) => (await adm.ok('GET', '/admin/check/reviews?' + s)).map((v: any) => v.rating); assert.deepEqual(await all('rating=2'), [2]); assert.deepEqual(await all(`expert=${a.expertId}`), [5])
})
it('지급 내역을 기간으로 거른다', async () => {
  const has = await one('SELECT 1 FROM check_payouts'); assert.ok(!has)
  await q(`INSERT INTO check_payouts (expert_id,gross,offset_amount,deduction,bank,bank_ref,is_test,at,created_by) SELECT $1,100000,0,0,'{}','P-1',false,'2027-01-31T17:30:00Z',id FROM users WHERE role='super_admin' LIMIT 1`, [a.expertId])
  const of = async (s: string) => (await adm.ok('GET', '/admin/check/payouts/history?' + s)).length
  assert.deepEqual([await of(''), await of('from=2027-02-01&to=2027-02-28'), await of('to=2027-01-31'), await of('from=2027-02-01&q=없음')], [1, 1, 0, 0])
})
it('예약 관리: 위의 건수가 그 칸을 눌렀을 때 나오는 예약 수와 같고, 전문가 연락처로도 찾는다', async () => {
  const n = await adm.ok('GET', '/admin/check/bookings/counts'), of = async (s: string) => (await list('status=' + s)).length
  assert.deepEqual([n.all, n.new, n.work, n.done, n.off], [await of(''), await of('requested,accepted'), await of('confirmed,inspecting,reporting,disputed'), await of('completed'), await of('cancelled,no_show')])
  assert.equal(n.all, n.new + n.work + n.done + n.off); assert.ok(n.all > 0 && n.new > 0)
  const phone = (await one('SELECT coalesce(u.phone,u.contact_phone) AS p FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1', [b.expertId]))!.p
  assert.deepEqual((await list('q=' + encodeURIComponent(phone))).sort(), (await list('expert=' + b.expertId)).sort())
  await q(`UPDATE check_bookings SET mode='proxy' WHERE id=$1`, [x.id]); assert.deepEqual(await list('mode=proxy'), [x.id]); assert.equal((await list('mode=accompany')).length, n.all - 1)
  const row = (await adm.ok('GET', '/admin/check/bookings?expert=' + b.expertId))[0]; assert.equal(row.mode, 'accompany'); assert.ok(row.region_ko && row.region_vi && row.vehicle.make)
  assert.equal((await x.c.get('/admin/check/bookings/counts')).status, 403)
})
