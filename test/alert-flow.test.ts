import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { fakeMail, type Mail } from './fake-mail.ts'
const box: Mail[] = [], srv = fakeMail(box); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
process.env.MAIL_API_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`; process.env.RESEND_API_KEY = 'mail-key'; process.env.MAIL_FROM = 'no-reply@that.vn'
const { app, admin, cfg, checkOrder, Client, customer, elevate, expert, expertProfile, one, openCheck, png, pool, q } = await import('./helpers.ts')
after(async () => { await app.close(); await pool.end(); srv.close() })
/** 메일이 나간다면 응답을 보낸 뒤이므로 잠시 기다려 본다 */
const noMail = async () => { await new Promise((ok) => setTimeout(ok, 300)); assert.deepEqual(box.map((m) => m.subject), []) }
const mailOf = async (c: any) => (await c.get('/me')).json.user.email as string

const boss = await admin(), staff = await admin('admin'), off = await admin('admin')
await q(`UPDATE users SET status='blocked' WHERE email=$1`, [await mailOf(off)])
const here = async (c: any, path: string) => (await c.call('GET', path, undefined, { host: new URL(cfg.checkOrigin).host })).json, newest = async (c: any) => (await here(c, '/notifications'))[0]

describe('관리자와 전문가에게 가는 앱 알림. 안내 메일은 보내지 않는다', () => {
  it('한 계정이라도 앱마다 제 알림만 세고, 하나씩 또는 모두 읽는다', async () => {
    const c = await customer(), { id } = (await c.get('/me')).json.user, B = '11111111-1111-4111-8111-111111111111'
    for (const [type, link] of [['check_booking_confirmed', `/bookings/${B}`], ['check_review_ask', `/bookings/${B}#review`], ['check_booking_tomorrow', '/bookings/x'], ['check_pro_requested', `/pro/bookings/${B}`], ['check_admin_applied', '/admin/check/experts?id=1'], ['inquiry_answered', '/support']]) await q('INSERT INTO notifications (user_id,type,link) VALUES ($1,$2,$3)', [id, type, link])
    const n = async () => { const x = []; for (const a of ['customer', 'expert', 'admin']) { const u = (await here(c, `/me?app=${a}`)).unread; assert.equal((await here(c, `/notifications?app=${a}`)).filter((y: any) => !y.read_at).length, u); x.push(u) } return x }
    const read = async (b: object) => assert.equal((await c.call('POST', '/notifications/read', b, { host: new URL(cfg.checkOrigin).host })).status, 200)
    assert.deepEqual(await n(), [4, 2, 1]); assert.equal((await here(c, '/me')).unread, 6)
    await read({ app: 'customer', link: `/bookings/${B}` }); assert.deepEqual(await n(), [2, 2, 1])
    const one = (await here(c, '/notifications?app=expert')).find((x: any) => x.type === 'check_pro_requested'); await (await customer()).call('POST', '/notifications/read', { id: one.id }, { host: new URL(cfg.checkOrigin).host }); assert.deepEqual(await n(), [2, 2, 1])
    await read({ app: 'expert', id: one.id }); assert.deepEqual(await n(), [2, 1, 1])
    await read({ app: 'customer' }); assert.deepEqual(await n(), [0, 0, 1]); await read({}); assert.deepEqual(await n(), [0, 0, 0])
  })
  it('전문가가 신청하면 관리자와 운영자 모두에게 알림이 간다', async () => {
    const c = await customer('Lê Bí Mật'), doc = (await c.upload('expert_cert', await png())).json.id
    const { id } = await c.ok('POST', '/check/pro/apply', { ...expertProfile, certs: [doc] })
    for (const a of [boss, staff]) { const n = await newest(a); assert.deepEqual([n.type, n.link], ['check_admin_applied', `/admin/check/experts?id=${id}`]); assert.equal((await here(a, '/me')).unread, 1) }
    // 신청하지 못했으면 아무에게도 가지 않는다. 쓰지 않는 계정에는 남기지 않는다
    assert.equal((await c.post('/check/pro/apply', { ...expertProfile, certs: [doc] })).status, 409); assert.equal((await here(boss, '/me')).unread, 1)
    assert.equal((await q(`SELECT 1 FROM notifications n JOIN users u ON u.id=n.user_id WHERE u.status='blocked'`)).length, 0); await noMail()
  })
  it('승인된 전문가가 경력을 고쳐 다시 심사를 받게 되면 관리자에게 알린다', async () => {
    const e = await expert(boss), was = (await here(boss, '/me')).unread
    await e.ok('PUT', '/check/pro/profile', { ...expertProfile, certs: [], docs: [], intro: 'Giới thiệu mới của tôi.' }); assert.equal((await here(boss, '/me')).unread, was)
    await e.ok('PUT', '/check/pro/profile', { ...expertProfile, certs: [], docs: [], career: 'Kỹ thuật viên hãng 9 năm' })
    assert.equal((await here(boss, '/me')).unread, was + 1); assert.equal((await newest(boss)).link, `/admin/check/experts?id=${e.expertId}`); await noMail()
  })
  it('예약 요청이 들어오면 관리자와 그 전문가에게 알린다. 같은 요청은 한 번만', async () => {
    await elevate(boss); await openCheck()
    const e = await expert(boss); await q(`UPDATE users SET email='tho@that.vn' WHERE id=(SELECT user_id FROM check_experts WHERE id=$1)`, [e.expertId])
    const c = await customer('Phạm Hoa'), order = await checkOrder(e.expertId), { id } = await c.ok('POST', '/check/bookings', order), { code } = (await one('SELECT code FROM check_bookings WHERE id=$1', [id]))!
    const n = await newest(boss), was = (await here(boss, '/me')).unread; assert.deepEqual([n.type, n.params.code, n.link], ['check_admin_requested', code, `/admin/check/bookings?id=${id}`])
    assert.equal((await newest(e)).link, `/pro/bookings/${id}`)
    assert.equal((await c.ok('POST', '/check/bookings', order)).id, id); assert.equal((await here(boss, '/me')).unread, was); await noMail()
  })
  it('비밀번호 찾기 번호는 그대로 메일로 간다', async () => {
    assert.equal((await new Client().post('/auth/password/forgot', { email: 'tho@that.vn', lang: 'ko' })).status, 200)
    for (let i = 0; i < 40 && !box.length; i++) await new Promise((ok) => setTimeout(ok, 50)); assert.deepEqual(box.splice(0).map((m) => m.to[0]), ['tho@that.vn'])
  })
})
