import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { fakeMail, type Mail } from './fake-mail.ts'
const box: Mail[] = [], srv = fakeMail(box); await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok))
process.env.MAIL_API_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/`; process.env.RESEND_API_KEY = 'mail-key'; process.env.MAIL_FROM = 'no-reply@that.vn'
const { app, Client, cfg, hashPassword, one, pool, q } = await import('./helpers.ts')
after(async () => { await app.close(); await pool.end(); srv.close() })
const user = async (email: string, role = 'customer', status = 'active') => (await one('INSERT INTO users (name,email,role,status,password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id', [email, email, role, status, await hashPassword('mat-khau-cu')]))!.id as string
const until = async (f: () => unknown) => { for (let i = 0; i < 60 && !await f(); i++) await new Promise((ok) => setTimeout(ok, 25)) }
const ask = async (c: InstanceType<typeof Client>, email: string, lang = 'ko') => { const n = box.length, r = await c.call('POST', '/auth/password/forgot', { email, lang }); await until(() => box.length > n); return { r, code: /\d{6}/.exec(box.at(-1)?.subject ?? '')?.[0] ?? '' } }
const reset = (c: InstanceType<typeof Client>, email: string, code: string, password = 'mat-khau-moi') => c.call('POST', '/auth/password/reset', { email, code, password })
const wrong = (code: string) => String((Number(code) + 1) % 1e6).padStart(6, '0')
await user('an@that.vn'); await user('sep@that.vn', 'super_admin'); await user('khoa@that.vn', 'customer', 'blocked'); await user('hong@that.vn'); await user('en@that.vn')

describe('비밀번호 찾기', () => {
  it('영어를 고르면 영어 메일이 온다', async () => { const { code } = await ask(new Client(), 'en@that.vn', 'en'), m = box.pop()!; assert.match(m.subject, new RegExp(`Password reset code ${code}$`)); assert.match(m.text, /valid for 10 minutes/); assert.doesNotMatch(m.subject + m.text, /[가-힣]/); await q('DELETE FROM email_codes') })
  it('메일로 받은 번호로 비밀번호를 바꾸면 로그인되고 다른 기기는 로그아웃된다', async () => {
    const old = new Client(), c = new Client(); assert.equal((await old.call('POST', '/auth/login', { email: 'an@that.vn', password: 'mat-khau-cu' })).status, 200)
    const { r, code } = await ask(c, 'AN@that.vn'); assert.equal(r.status, 200); assert.equal(box.length, 1)
    assert.deepEqual([box[0].to, box[0].auth, /<no-reply@that\.vn>$/.test(box[0].from), box[0].text.includes(code)], [['an@that.vn'], 'Bearer mail-key', true, true])
    assert.ok(!JSON.stringify(await q('SELECT * FROM email_codes')).includes(code), '번호가 DB에 그대로 남음')
    assert.equal((await reset(c, 'an@that.vn', wrong(code))).json.error, 'reset_wrong')
    assert.equal((await reset(c, 'an@that.vn', code)).status, 200); assert.equal((await c.call('GET', '/me')).json.user.email, 'an@that.vn')
    assert.equal((await old.call('GET', '/me')).json.user ?? null, null)
    assert.equal((await reset(new Client(), 'an@that.vn', code, 'lan-hai-123')).json.error, 'reset_wrong', '같은 번호를 두 번 씀')
    const n = new Client(); assert.equal((await n.call('POST', '/auth/login', { email: 'an@that.vn', password: 'mat-khau-cu' })).status, 400); assert.equal((await n.call('POST', '/auth/login', { email: 'an@that.vn', password: 'mat-khau-moi' })).status, 200)
  })
  it('없는 이메일이나 막힌 계정, 보내지 못한 경우도 답이 같고 메일은 가지 않는다', async () => {
    const n = box.length
    for (const e of ['khong@that.vn', 'khoa@that.vn', 'hong@that.vn']) { const r = await new Client().call('POST', '/auth/password/forgot', { email: e }); assert.deepEqual([r.status, r.json], [200, { ok: true }]) }
    await new Promise((ok) => setTimeout(ok, 200)); assert.equal(box.length, n)
  })
  it('다섯 번 틀리거나 10분이 지나면 맞는 번호도 받지 않는다', async () => {
    const id = await user('b@that.vn'), c = new Client(); let { code } = await ask(c, 'b@that.vn', 'vi'); assert.match(box.at(-1)!.subject, /Mã đặt lại/)
    await Promise.all(Array.from({ length: 5 }, () => reset(c, 'b@that.vn', wrong(code)))); assert.equal((await reset(c, 'b@that.vn', code)).status, 400)
    ;({ code } = await ask(c, 'b@that.vn')); await q(`UPDATE email_codes SET expires_at=now()-interval '1 second' WHERE user_id=$1`, [id]); assert.equal((await reset(c, 'b@that.vn', code)).status, 400)
  })
  it('새 번호를 받으면 앞의 번호는 쓸 수 없고, 15분에 세 번까지만 보낸다', async () => {
    await user('c@that.vn'); const c = new Client(), a = await ask(c, 'c@that.vn'), b = await ask(c, 'c@that.vn')
    if (a.code !== b.code) assert.equal((await reset(c, 'c@that.vn', a.code)).status, 400)
    await ask(c, 'c@that.vn'); assert.equal((await c.call('POST', '/auth/password/forgot', { email: 'c@that.vn' })).status, 429)
  })
  it('관리자는 12자 이상이어야 하고 기록이 남는다', async () => {
    const c = new Client(), { code } = await ask(c, 'sep@that.vn')
    assert.equal((await reset(c, 'sep@that.vn', code, 'ngan-12345')).json.error, 'password_short'); assert.equal((await reset(c, 'sep@that.vn', code, 'mat-khau-dai-12')).status, 200)
    assert.equal((await one(`SELECT count(*)::int AS n FROM audit_logs WHERE action='password.reset'`))!.n, 1)
  })
  it('배포할 때 시험 주소로 한 통 보내 설정을 확인한다', async () => {
    const { checkMail } = await import('../server/check-mail.ts')
    assert.equal(await checkMail(), '메일 확인됨'); assert.deepEqual(box.at(-1)!.to, ['delivered@resend.dev'])
  })
  it('메일 키가 없으면 꺼지고 버튼도 숨긴다', async () => {
    assert.equal((await new Client().call('GET', '/bootstrap')).json.mail, true); const was = cfg.mail.key; (cfg.mail as any).key = ''
    assert.equal((await new Client().call('GET', '/bootstrap')).json.mail, false); assert.equal((await new Client().call('POST', '/auth/password/forgot', { email: 'an@that.vn' })).status, 503); (cfg.mail as any).key = was
  })
})
