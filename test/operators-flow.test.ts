import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { fakeMail, type Mail } from './fake-mail.ts'
const box: Mail[] = [], srv = fakeMail(box); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
process.env.MAIL_API_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`; process.env.RESEND_API_KEY = 'mail-key'; process.env.MAIL_FROM = 'no-reply@that.vn'
const { app, Client, admin, customer, elevate, one, pool, q } = await import('./helpers.ts')
after(async () => { await app.close(); await pool.end(); srv.close() })
const boss = await admin(), pw = 'mat-khau-dai-12', L = '/admin/operators'
const keyOf = (link: string) => new URL(link).searchParams.get('invite')!
const join = (key: string, password = pw, c = new Client()) => c.call('POST', '/auth/admin/invite', { key, password }).then((r) => ({ ...r, c }))
const find = async (email: string) => (await boss.ok('GET', L)).find((x: any) => x.email === email)

describe('운영자 지정', () => {
  it('최고 관리자만 할 수 있고 비밀번호를 다시 확인한다', async () => {
    const op = await admin('admin'); await elevate(op)
    for (const c of [op, await customer()]) { assert.equal((await c.get(L)).status, 403); assert.equal((await c.post(L, { name: 'A', email: 'a@that.vn' })).status, 403) }
    assert.equal((await new Client().get(L)).status, 401)
    assert.equal((await boss.post(L, { name: 'A', email: 'a@that.vn' })).json.error, 'elevation_required'); await elevate(boss)
  })
  it('초대 메일의 링크로 비밀번호를 정하면 운영자가 되고, 링크는 한 번만 쓴다', async () => {
    const r = await boss.ok('POST', L, { name: 'Lan', email: 'LAN@that.vn', lang: 'ko' }), key = keyOf(r.link); assert.equal(r.mailed, true)
    assert.match(box.at(-1)!.subject, /운영자 초대/); assert.ok(box.at(-1)!.text.includes(r.link)); assert.equal((await find('lan@that.vn')).state, 'invited')
    assert.doesNotMatch(JSON.stringify(await q('SELECT * FROM admin_invites')) + JSON.stringify(await q('SELECT detail FROM audit_logs')), new RegExp(key))
    assert.deepEqual((await new Client().get('/auth/admin/invite?key=' + key)).json, { open: true, name: 'Lan', email: 'lan@that.vn' })
    assert.equal((await join(key, 'ngan-123')).status, 400)
    const both = await Promise.all([join(key), join(key)]); assert.deepEqual(both.map((x) => x.status).sort(), [200, 404])
    const c = both.find((x) => x.status === 200)!.c; assert.equal((await c.get('/me')).json.user.role, 'admin'); assert.equal((await c.get('/admin/check/todo')).status, 200); assert.equal((await c.get(L)).status, 403)
    await c.ok('POST', '/auth/elevate', { password: pw }); assert.equal((await c.put('/admin/settings', {})).status, 403)
    assert.equal((await find('lan@that.vn')).state, 'active'); assert.equal((await new Client().get('/auth/admin/invite?key=' + key)).json.open, false)
  })
  it('사용 중지하면 바로 막히고, 다시 사용하면 전 비밀번호로 들어온다', async () => {
    const c = new Client(), login = () => c.post('/auth/login', { email: 'lan@that.vn', password: pw }), id = (await find('lan@that.vn')).id; assert.equal((await login()).status, 200)
    await boss.ok('POST', `${L}/${id}`, { do: 'stop' }); assert.equal((await c.get('/admin/check/todo')).status, 401); assert.equal((await login()).status, 403); assert.equal((await find('lan@that.vn')).state, 'stopped')
    assert.equal((await boss.post(`${L}/${id}`, { do: 'stop' })).status, 409); assert.equal((await boss.post(`${L}/${id}`, { do: 'cancel' })).status, 409)
    await boss.ok('POST', `${L}/${id}`, { do: 'resume' }); assert.equal((await login()).status, 200)
  })
  it('다시 초대하면 전 링크가 막히고, 기한이 지나거나 취소한 링크도 쓸 수 없다', async () => {
    const old = keyOf((await boss.ok('POST', L, { name: 'Minh', email: 'minh@that.vn' })).link), { id } = await find('minh@that.vn')
    const next = keyOf((await boss.ok('POST', `${L}/${id}`, { do: 'invite' })).link); assert.equal((await join(old)).status, 404)
    await q(`UPDATE admin_invites SET expires_at=now()-interval '1 minute' WHERE user_id=$1`, [id]); assert.equal((await join(next)).status, 404); assert.equal((await find('minh@that.vn')).state, 'expired')
    const last = keyOf((await boss.ok('POST', `${L}/${id}`, { do: 'invite' })).link); await boss.ok('POST', `${L}/${id}`, { do: 'cancel' }); assert.equal((await join(last)).status, 404); assert.equal(await find('minh@that.vn'), undefined)
  })
  it('고객이 쓰는 이메일은 받지 않고, 회원 화면이나 다른 최고 관리자에게는 쓸 수 없다', async () => {
    const k = await customer(), kid = (await k.get('/me')).json.user.id; await q(`UPDATE users SET email='khach@that.vn' WHERE id=$1`, [kid])
    assert.equal((await boss.post(L, { name: 'K', email: 'khach@that.vn' })).json.error, 'operator_email'); assert.equal((await boss.post('/admin/users/' + kid, { role: 'admin', reason: 'thử' })).status, 400)
    const lan = (await find('lan@that.vn')).id; assert.equal((await boss.post('/admin/users/' + lan, { role: 'customer', reason: 'thử' })).status, 409)
    const other = await one(`SELECT id FROM users WHERE role='super_admin' LIMIT 1`); for (const id of [other!.id, kid]) assert.equal((await boss.post(`${L}/${id}`, { do: 'stop' })).status, 404)
  })
  it('메일이 가지 않아도 링크는 준다', async () => {
    const was = globalThis.fetch; globalThis.fetch = async () => { throw new Error('down') }
    try { const r = await boss.ok('POST', L, { name: 'Hoa', email: 'hoa@that.vn' }); assert.equal(r.mailed, false); assert.equal((await join(keyOf(r.link))).status, 200) } finally { globalThis.fetch = was }
  })
})
