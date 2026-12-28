import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { existsSync } from 'node:fs'
import { app, car, cfg, Client, customer, key, one, pool, q } from './helpers.ts'

after(async () => { await app.close(); await pool.end() })

describe('CHECK 데이터', () => {
  it('하노이 지역은 CHECK 전용이고 가격은 비어 있다', async () => {
    assert.equal((await one(`SELECT count(*) n FROM regions WHERE city='HN' AND services='{check}'`))!.n, 12)
    assert.equal((await one(`SELECT count(*) n FROM check_classes WHERE price IS NULL`))!.n, 5)
    assert.ok((await one('SELECT count(*) n FROM check_models'))!.n >= 40)
  })
  it('장부는 고치거나 지울 수 없다', async () => {
    const u = (await one(`INSERT INTO users (name,phone) VALUES ('L','+84900000001') RETURNING id`))!.id
    const e = (await one(`INSERT INTO check_experts (user_id,intro,career_years,career,not_dealer) VALUES ($1,'x',5,'x',true) RETURNING id`, [u]))!.id
    const b = (await one(`INSERT INTO check_bookings (code,user_id,expert_id,vehicle,region_id,address,lat,lng,mode,contract,slot_start,slot_end,status,price_inspection,price_contract,travel_fee,total,commission_rate,accept_by,idempotency_key)
      VALUES ('K-LEDGER',$1,$2,'{}',5,'x',10,106,'proxy',false,now(),now()+interval '2 hours','cancelled',1,0,0,1,25,now(),'k') RETURNING id`, [u, e]))!.id
    await q(`INSERT INTO check_ledger (booking_id,kind,amount,bank_ref) VALUES ($1,'payment',100,'R1')`, [b])
    await assert.rejects(q('UPDATE check_ledger SET amount=1'), /append-only/)
    await assert.rejects(q('DELETE FROM check_ledger'), /append-only/)
  })
})

const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])

describe('두 주소', () => {
  it('지역은 서비스별로 나뉜다', async () => {
    const c = new Client()
    const care = (await c.get('/bootstrap')).json, check = (await c.get('/bootstrap?service=check')).json
    assert.ok(!care.regions.some((r: any) => /Hà Nội/.test(r.name_vi)))
    assert.equal(check.regions.filter((r: any) => /Hà Nội/.test(r.name_vi)).length, 12)
    assert.deepEqual(check.check, { url: cfg.checkOrigin, open: false })
  })
  it('두 주소의 변경 요청만 받는다', async () => {
    const c = await customer()
    assert.equal((await c.call('PATCH', '/me', { name: 'A' }, { origin: cfg.checkOrigin })).status, 200)
    err(await c.call('PATCH', '/me', { name: 'A' }, { origin: 'https://evil.example' }), 403, 'bad_origin')
  })
  it('CHECK 전용 지역은 Care 신청에 쓸 수 없다', async () => {
    const hn = (await one(`SELECT id FROM regions WHERE city='HN' LIMIT 1`))!.id
    const c = await customer()
    const v = await c.ok('POST', '/vehicles', car)
    err(await c.post('/quote-requests', { key: key(), vehicle_id: v.id, region_id: hn, category_id: 7, items: 'Sửa phanh' }), 400, 'invalid_input')
    err(await c.post('/partner/apply', { name: 'Gara HN', biz_no: '0312345678', representative: 'B', contact_name: 'B', phone: '0901234567', address: '12 Hoàn Kiếm, Hà Nội', region_id: hn, lat: 21, lng: 105.8 }), 400, 'invalid_input')
  })
  it('주소에 맞는 화면을 준다', { skip: !existsSync('dist') }, async () => {
    const page = async (host: string, url: string) => { const r = await app.inject({ url, headers: { host } }); return r.statusCode === 200 ? /<title>(.*?)<\/title>/.exec(r.body)?.[1] : r.statusCode }
    const h = new URL(cfg.checkOrigin).host
    assert.equal(await page(h, '/'), 'MOBIRO CHECK')
    assert.equal(await page(h, '/experts'), 'MOBIRO CHECK')
    assert.equal(await page(h, '/pro/x'), 'MOBIRO CHECK Pro')
    assert.equal(await page(h, '/admin'), 404)
    assert.equal(await page('localhost:4000', '/'), 'MOBIRO Care')
    assert.equal(await page('localhost:4000', '/admin'), 'MOBIRO Care Admin')
  })
})
