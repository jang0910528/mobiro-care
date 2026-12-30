import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import sharp from 'sharp'
const { app, customer, one, pool, q } = await import('./helpers.ts')
after(async () => { await app.close(); await pool.end() })
const pic = () => sharp({ create: { width: 40, height: 40, channels: 3, background: '#315ff5' } }).png().toBuffer()
const face = async (c: any): Promise<string> => (await c.upload('user_photo', await pic())).json.id
const mine = async (c: any) => (await c.get('/me')).json.user.photo

describe('내 사진', () => {
  it('올리고 바꾸고 지운다. 앞의 사진은 남기지 않는다', async () => {
    const c = await customer(); assert.equal(await mine(c), null)
    const a = await face(c); await c.ok('PATCH', '/me', { photo: a }); assert.equal(await mine(c), a)
    await c.ok('PATCH', '/me', { photo: a }); assert.equal(await mine(c), a, '같은 사진을 다시 저장해도 그대로다')
    const b = await face(c); await c.ok('PATCH', '/me', { photo: b }); assert.equal(await mine(c), b); assert.equal((await c.get('/files/' + a)).status, 404)
    await c.ok('PATCH', '/me', { name: 'Tên Mới' }); assert.equal(await mine(c), b, '이름만 고치면 사진은 그대로다')
    await c.ok('PATCH', '/me', { photo: null }); assert.equal(await mine(c), null); assert.equal((await c.get('/files/' + b)).status, 404)
  })
  it('남의 사진이나 다른 용도의 파일은 쓸 수 없고, 남은 내 사진을 볼 수 없다', async () => {
    const c = await customer(), other = await customer(), a = await face(c)
    assert.equal((await other.call('PATCH', '/me', { photo: a })).status, 400)
    const doc = (await c.upload('vehicle', await pic())).json.id; assert.equal((await c.call('PATCH', '/me', { photo: doc })).status, 400)
    await c.ok('PATCH', '/me', { photo: a }); assert.equal((await c.get('/files/' + a)).status, 200); assert.equal((await other.get('/files/' + a)).status, 404)
  })
  it('탈퇴하면 사진도 지운다', async () => {
    const c = await customer(), a = await face(c); await c.ok('PATCH', '/me', { photo: a }); await c.ok('DELETE', '/me')
    assert.equal(await one('SELECT 1 FROM files WHERE id=$1', [a]), undefined)
  })
  it('전문가는 신청서를 다시 내지 않고 고객에게 보이는 사진을 바꾼다', async () => {
    const c = await customer(), id = (await c.get('/me')).json.user.id, up = async () => (await c.upload('expert_photo', await pic())).json.id
    assert.equal((await c.put('/check/pro/photo', { photo: await up() })).status, 404)
    const e = (await one(`INSERT INTO check_experts (user_id,status,career_years,intro,career,not_dealer) VALUES ($1,'approved',5,'a','b',true) RETURNING id`, [id]))!
    const a = await up(), b = await up(); await c.ok('PUT', '/check/pro/photo', { photo: a }); await c.ok('PUT', '/check/pro/photo', { photo: b })
    const p = (await c.get('/check/pro/profile')).json; assert.equal(p.photos.at(-1).id, b); assert.equal(p.expert.status, 'approved', '사진만 바꾸면 다시 심사하지 않는다')
    const other = await customer(); assert.equal((await c.put('/check/pro/photo', { photo: (await other.upload('expert_photo', await pic())).json.id })).status, 400)
    await q('DELETE FROM check_experts WHERE id=$1', [e.id])
  })
})
