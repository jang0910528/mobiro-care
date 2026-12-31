import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { fakeMail, type Mail } from './fake-mail.ts'
const box: Mail[] = [], srv = fakeMail(box); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
process.env.MAIL_API_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`; process.env.RESEND_API_KEY = 'mail-key'; process.env.MAIL_FROM = 'no-reply@that.vn'
const { app, admin, cfg, checkBooking, checkOrder, customer, elevate, expert, expertProfile, one, openCheck, png, pool, q } = await import('./helpers.ts')
after(async () => { await app.close(); await pool.end(); srv.close() })
/** 메일은 응답을 보낸 뒤에 나가므로 올 때까지 기다린다 */
const mails = async (n: number) => { for (let i = 0; i < 40 && box.length < n; i++) await new Promise((ok) => setTimeout(ok, 50)); await new Promise((ok) => setTimeout(ok, 150)); return box.splice(0) }
const mailOf = async (c: any) => (await c.get('/me')).json.user.email as string

const boss = await admin(), staff = await admin('admin'), off = await admin('admin')
const [bossMail, staffMail] = [await mailOf(boss), await mailOf(staff)]
await q(`UPDATE users SET lang='ko' WHERE email=$1`, [bossMail]); await q(`UPDATE users SET status='blocked' WHERE email=$1`, [await mailOf(off)])
const here = async (c: any, path: string) => (await c.call('GET', path, undefined, { host: new URL(cfg.checkOrigin).host })).json, newest = async (c: any) => (await here(c, '/notifications'))[0]

describe('관리자와 전문가에게 가는 알림', () => {
  it('전문가가 신청하면 관리자와 운영자 모두에게 알림과 메일이 간다', async () => {
    const c = await customer('Lê Bí Mật'), doc = (await c.upload('expert_cert', await png())).json.id
    const { id } = await c.ok('POST', '/check/pro/apply', { ...expertProfile, certs: [doc] })
    const got = await mails(2)
    assert.deepEqual(got.map((m) => m.to).flat().sort(), [bossMail, staffMail].sort())
    const ko = got.find((m) => m.to[0] === bossMail)!, vi = got.find((m) => m.to[0] === staffMail)!
    assert.match(ko.subject, /전문가 심사/); assert.doesNotMatch(vi.subject, /[가-힣]/); assert.ok(ko.text.includes(`/admin/check/experts?id=${id}`))
    // 메일에는 신청한 사람의 이름과 연락처를 넣지 않는다
    for (const m of got) assert.ok(!m.text.includes('Bí Mật') && !m.text.includes(c.phone.slice(-8)))
    for (const a of [boss, staff]) { const n = await newest(a); assert.deepEqual([n.type, n.link], ['check_admin_applied', `/admin/check/experts?id=${id}`]); assert.equal((await here(a, '/me')).unread, 1) }
    // 신청하지 못했으면 아무에게도 가지 않는다
    assert.equal((await c.post('/check/pro/apply', { ...expertProfile, certs: [doc] })).status, 409); assert.equal((await mails(0)).length, 0)
  })
  it('승인된 전문가가 경력을 고쳐 다시 심사를 받게 되면 관리자에게 알린다', async () => {
    const e = await expert(boss); await mails(2)
    await e.ok('PUT', '/check/pro/profile', { ...expertProfile, certs: [], docs: [], intro: 'Giới thiệu mới của tôi.' }); assert.equal((await mails(0)).length, 0)
    await e.ok('PUT', '/check/pro/profile', { ...expertProfile, certs: [], docs: [], career: 'Kỹ thuật viên hãng 9 năm' })
    assert.equal((await mails(2)).length, 2); assert.equal((await newest(boss)).link, `/admin/check/experts?id=${e.expertId}`)
  })
  it('예약 요청이 들어오면 관리자와 그 전문가에게 알린다. 같은 요청은 한 번만', async () => {
    await elevate(boss); await openCheck()
    const e = await expert(boss); await mails(2); await q(`UPDATE users SET email='tho@that.vn', lang='en' WHERE id=(SELECT user_id FROM check_experts WHERE id=$1)`, [e.expertId])
    const c = await customer('Phạm Hoa'), order = await checkOrder(e.expertId), { id } = await c.ok('POST', '/check/bookings', order), { code } = (await one('SELECT code FROM check_bookings WHERE id=$1', [id]))!
    const got = await mails(3), pro = got.find((m) => m.to[0] === 'tho@that.vn')!
    assert.equal(got.length, 3); assert.match(pro.subject, /booking/i); assert.ok(pro.text.includes(`/expert/bookings/${id}`) && pro.text.includes(code) && pro.text.includes('10:00'))
    const adm = got.find((m) => m.to[0] === bossMail)!; assert.ok(adm.text.includes(`/admin/check/bookings?id=${id}`) && adm.text.includes('Toyota Vios'))
    for (const m of got) assert.ok(!m.text.includes('Phạm Hoa') && !m.text.includes('Nguyễn Thị Thập') && m.to.length === 1)
    const n = await newest(boss); assert.deepEqual([n.type, n.params.code, n.link], ['check_admin_requested', code, `/admin/check/bookings?id=${id}`])
    assert.equal((await c.ok('POST', '/check/bookings', order)).id, id); assert.equal((await mails(0)).length, 0)
  })
  it('메일을 보내지 못해도 예약과 앱 알림은 그대로다', async () => {
    const e = await expert(boss); await mails(2); await q(`UPDATE users SET email='hong@that.vn' WHERE id=(SELECT user_id FROM check_experts WHERE id=$1)`, [e.expertId])
    const { id } = await checkBooking(e, 'requested', { time: '14:00' }); assert.equal((await mails(2)).length, 2)
    assert.equal((await newest(e)).link, `/pro/bookings/${id}`)
  })
})
