// 오픈 기념 할인: 켜져 있는 동안 할인가를 받고, 끄거나 마지막 날이 지나면 정상가를 받는다
import assert from 'node:assert/strict'
import { after, before, it } from 'node:test'
import { admin, app, checkBooking, Client, elevate, expert, one, openCheck, pool, q } from './helpers.ts'
after(async () => { await app.close(); await pool.end() })
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
let adm: Client, e: Awaited<ReturnType<typeof expert>>
const day = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
const catalog = async () => (await new Client().get('/check/catalog')).json, small = async () => (await catalog()).classes.find((c: any) => c.code === 'small')
const promo = (on: boolean, until: string | null = null) => adm.ok('PUT', '/admin/check/promo', { on, until })

it('처음 값: A~D등급은 정상가가 20만 동 높고 E등급은 별도 문의다', async () => {
  const rows = await q(`SELECT code, price::int AS price, regular_price::int AS regular FROM check_classes ORDER BY sort`)
  assert.deepEqual(rows.map((r) => [r.code, r.regular, r.price]), [['small', 990_000, 790_000], ['mid', 1_190_000, 990_000], ['large', 1_490_000, 1_290_000], ['premium', 2_090_000, 1_890_000], ['sport', null, null]])
  assert.deepEqual((await catalog()).promo, { until: null })
})
before(async () => { adm = await admin(); await elevate(adm) })
it('예약은 할인가로 고정되고, 전문가 몫도 할인가로 셈한다', async () => {
  await openCheck(); await q(`UPDATE check_classes SET price=790000, regular_price=990000 WHERE code='small'`); e = await expert(adm)
  const { id } = await checkBooking(e, 'accepted', { contract: false, expected_total: 890_000 }), b = (await one('SELECT price_inspection::int AS price, price_regular::int AS regular, travel_fee::int AS travel, total::int AS total FROM check_bookings WHERE id=$1', [id]))!
  assert.deepEqual([b.price, b.regular, b.total], [790_000, 990_000, 790_000 + b.travel])
  const seen = await adm.ok('GET', `/admin/check/bookings/${id}`); assert.equal(seen.booking.share, 790_000 * .5 + b.travel)
  await promo(false)
  assert.equal((await one('SELECT total::int AS total FROM check_bookings WHERE id=$1', [id]))!.total, b.total, '이미 받은 예약은 그대로다')
})
it('끄면 모든 곳에서 정상가만 나오고, 새 예약도 정상가다', async () => {
  const c = await small(); assert.equal(c.price, 990_000); assert.equal(c.regular, null); assert.equal((await catalog()).promo, null)
  const m = (await one(`SELECT id FROM check_models WHERE model='Vios'`))!.id, find = async () => (await new Client().get(`/check/experts?model=${m}&region=5`)).json.experts[0]
  const off = await find(); assert.equal(off.regular, null)
  await promo(true); const on = await find(); assert.equal(off.price - on.price, 200_000); assert.equal(on.regular, off.price)
})
it('마지막 날까지 할인하고 다음 날부터 정상가다', async () => {
  await promo(true, day(0)); assert.equal((await small()).price, 790_000); assert.deepEqual((await catalog()).promo, { until: day(0) })
  await q(`UPDATE settings SET value=to_jsonb($1::text) WHERE key='check_promo_until'`, [day(-1)]); assert.equal((await small()).price, 990_000); assert.equal((await catalog()).promo, null)
  err(await adm.put('/admin/check/promo', { on: true, until: day(-1) }), 400, 'promo_past')
  await promo(true); assert.equal((await one(`SELECT count(*)::int AS n FROM audit_logs WHERE action='check_promo.update'`))!.n >= 4, true)
})
it('정상가는 할인가보다 낮을 수 없고, 다시 확인한 관리자만 바꾼다', async () => {
  err(await adm.put('/admin/check/classes/small', { price: 790_000, regular_price: 700_000 }), 400, 'regular_below')
  await adm.ok('PUT', '/admin/check/classes/small', { price: 750_000, regular_price: 990_000 }); assert.deepEqual([(await small()).price, (await small()).regular], [750_000, 990_000])
  const other = await admin(); err(await other.put('/admin/check/promo', { on: false, until: null }), 403, 'elevation_required')
})
