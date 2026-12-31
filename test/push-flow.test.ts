import assert from 'node:assert/strict'
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { admin, app, cfg, checkBooking, customer, elevate, expert, one, openCheck, pool, q } from './helpers.ts'
import { encrypt, pushDue, vapid } from '../server/push.ts'
const b64 = (s: string) => Buffer.from(s, 'base64url')
type Hit = { path: string; headers: Record<string, any>; body: Buffer }
const hits: Hit[] = [], codes: Record<string, number> = {}
const srv = createServer(async (req, res) => { const l: Buffer[] = []; for await (const c of req) l.push(c as Buffer); hits.push({ path: req.url!, headers: req.headers, body: Buffer.concat(l) }); res.writeHead(codes[req.url!] ?? 201).end() })
await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); const HOST = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`
after(async () => { await app.close(); await pool.end(); srv.close() })
/** 휴대폰이 푸는 것과 같은 순서(RFC 8291)로 푼다 */
function open(body: Buffer, ua: ReturnType<typeof createECDH>, auth: Buffer) {
  const salt = body.subarray(0, 16), len = body[20]!, as = body.subarray(21, 21 + len), data = body.subarray(21 + len)
  const ikm = Buffer.from(hkdfSync('sha256', ua.computeSecret(as), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), as]), 32))
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16)), iv = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12))
  const d = createDecipheriv('aes-128-gcm', key, iv); d.setAuthTag(data.subarray(-16)); const p = Buffer.concat([d.update(data.subarray(0, -16)), d.final()])
  assert.equal(p.at(-1), 2); return p.subarray(0, -1).toString()
}
const H = { host: new URL(cfg.checkOrigin).host }
let n = 0
const phone = (kind: string, lang = 'ko') => { const ua = createECDH('prime256v1'); ua.generateKeys(); const auth = randomBytes(16), path = `/p${++n}`; return { ua, auth, path, sub: { app: kind, lang, endpoint: HOST + path, keys: { p256dh: ua.getPublicKey('base64url'), auth: auth.toString('base64url') } } } }
const on = async (c: any, kind: string, lang = 'ko') => { const p = phone(kind, lang), r = await c.call('POST', '/push', p.sub, H); assert.equal(r.status, 200, r.text); return p }
const got = async (p: ReturnType<typeof phone>, want = 1) => { for (let i = 0; i < 40 && hits.filter((h) => h.path === p.path).length < want; i++) await new Promise((ok) => setTimeout(ok, 25)); await new Promise((ok) => setTimeout(ok, 60)); const mine = hits.filter((h) => h.path === p.path); for (const h of mine) hits.splice(hits.indexOf(h), 1); return mine.map((h) => ({ ...JSON.parse(open(h.body, p.ua, p.auth)), h })) }
const boss = await admin()

describe('휴대폰 푸시 알림', () => {
  it('RFC 8291의 예제와 똑같이 잠근다', () => {
    const out = encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { salt: b64('DGv6ra1nlYgDCS1FRnbzlw'), key: b64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') })
    assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })
  it('예약 요청이 들어오면 관리자와 그 전문가의 휴대폰에 뜨고, 고객에게는 가지 않는다', async () => {
    await elevate(boss); await openCheck(); const e = await expert(boss), a = await on(boss, 'admin'), p = await on(e, 'expert', 'en'), wrong = await on(e, 'customer')
    const { id, c } = await checkBooking(e, 'requested'), mine = await on(c, 'customer'), code = (await one('SELECT code FROM check_bookings WHERE id=$1', [id]))!.code
    const [x] = await got(a), [y] = await got(p)
    assert.ok(x.body.includes(code) && x.body.includes('예약 요청')); assert.equal(x.url, `/admin/check/bookings?id=${id}`); assert.equal(y.url, `/expert/bookings/${id}`); assert.match(y.body, /inspection request/); assert.equal((await got(wrong, 0)).length, 0)
    // 서명: 받는 곳의 주소로, 우리 열쇠로 한 것이어야 한다
    const m = /^vapid t=(\S+), k=(\S+)$/.exec(x.h.headers.authorization)!, [h, b, s] = m[1]!.split('.'), pub = b64(m[2]!), claim = JSON.parse(b64(b!).toString())
    assert.equal(m[2], vapid().publicKey); assert.equal(claim.aud, HOST); assert.ok(claim.exp > Date.now() / 1000 && claim.exp < Date.now() / 1000 + 86400)
    assert.ok(verify('sha256', Buffer.from(`${h}.${b}`), { key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } }), dsaEncoding: 'ieee-p1363' }, b64(s!)))
    assert.equal(x.h.headers['content-encoding'], 'aes128gcm'); assert.ok(Number(x.h.headers.ttl) > 0)
    // 같은 알림은 한 번만. 수락하면 이번에는 고객에게
    await pushDue(); assert.equal((await got(a, 0)).length, 0)
    await e.ok('POST', `/check/pro/bookings/${id}/accept`); assert.equal((await got(mine))[0].url, `/bookings/${id}`)
  })
  it('로그아웃하거나 막힌 계정의 휴대폰에는 보내지 않는다', async () => {
    const e = await expert(boss), p = await on(e, 'expert'); await e.ok('POST', '/auth/logout'); hits.length = 0
    await q(`INSERT INTO notifications (user_id,type,link) SELECT user_id,'check_expert_approved','/pro' FROM check_experts WHERE id=$1`, [e.expertId]); await pushDue(); assert.equal((await got(p, 0)).length, 0)
  })
  it('끄면 멈추고, 없어진 휴대폰은 지운다. 받는 곳이 고장 나도 하던 일은 된다', async () => {
    const e = await expert(boss), p = await on(e, 'expert'), gone = await on(e, 'expert'), sick = await on(e, 'expert'); codes[gone.path] = 410; codes[sick.path] = 500
    assert.equal((await e.call('DELETE', '/push', { endpoint: p.sub.endpoint }, H)).status, 200); hits.length = 0
    await checkBooking(e, 'requested', { time: '14:00' }); await new Promise((ok) => setTimeout(ok, 400)); assert.equal((await got(p, 0)).length, 0)
    const left = (await q('SELECT endpoint FROM push_subs WHERE user_id=(SELECT user_id FROM check_experts WHERE id=$1)', [e.expertId])).map((r) => r.endpoint); assert.deepEqual(left, [sick.sub.endpoint])
  })
  it('한 휴대폰은 마지막에 켠 사람의 것이고, 남의 휴대폰을 끌 수 없다', async () => {
    const [a, b] = [await customer(), await customer()], p = phone('customer'); await a.call('POST', '/push', p.sub, H); await b.call('POST', '/push', p.sub, H)
    assert.equal((await q('SELECT 1 FROM push_subs WHERE endpoint=$1', [p.sub.endpoint])).length, 1); await a.call('DELETE', '/push', { endpoint: p.sub.endpoint }, H); assert.equal((await q('SELECT 1 FROM push_subs WHERE endpoint=$1', [p.sub.endpoint])).length, 1)
    hits.length = 0; assert.equal((await a.call('POST', '/push/test', { endpoint: p.sub.endpoint }, H)).status, 404); assert.equal((await b.call('POST', '/push/test', { endpoint: p.sub.endpoint }, H)).status, 200); assert.equal((await got(p)).length, 1)
  })
  it('아무 주소로나 보내게 할 수 없고, 권한과 주소를 지킨다', async () => {
    const c = await customer(), p = phone('customer').sub
    for (const endpoint of ['https://that.vn/x', 'https://evil-fcm.googleapis.com.that.vn/x', 'http://169.254.169.254/x', 'https://user@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x']) assert.equal((await c.call('POST', '/push', { ...p, endpoint }, H)).status, 400, endpoint)
    for (const endpoint of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/wpush/v2/a', 'https://sg2p.notify.windows.com/w/?token=a']) { assert.equal((await c.call('POST', '/push', { ...p, endpoint }, H)).status, 200, endpoint); await c.call('DELETE', '/push', { endpoint }, H) }
    assert.equal((await c.call('POST', '/push', { ...p, app: 'admin' }, H)).status, 403); assert.equal((await c.call('POST', '/push', { ...p, keys: { p256dh: 'AAAA', auth: 'AAAA' } }, H)).status, 400)
    assert.equal((await c.call('POST', '/push', p)).status, 404) // Care에는 없다
    // 화면이 아직 앞 사람의 정보를 들고 있으면 새로 로그인한 사람에게 이어 붙이지 않는다
    assert.equal((await c.call('POST', '/push', { ...p, user: '00000000-0000-4000-8000-000000000000' }, H)).status, 401)
    c.cookie = ''; assert.equal((await c.call('POST', '/push', p, H)).status, 401)
  })
})
