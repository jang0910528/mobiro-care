import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { app, one, pool, q } from './helpers.ts'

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
