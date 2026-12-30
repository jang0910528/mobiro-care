import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { after, describe, it } from 'node:test'
import { fakeZalo } from './fake-zalo.ts'
const who: { id: string; name: string; limited?: 'name' | 'all' } = { id: '9001', name: 'Thợ Zalo' }, zalo = fakeZalo('zalo-secret', who)
await new Promise<void>((ok) => zalo.listen(0, '127.0.0.1', ok))
const at = 'http://127.0.0.1:' + (zalo.address() as AddressInfo).port
const { admin, app, cfg, hashPassword, one, pool, q } = await import('./helpers.ts')
after(async () => { zalo.close(); await app.close(); await pool.end() })
const host = new URL(cfg.checkOrigin).host
/** 쿠키를 모두 기억하는 브라우저 하나 */
class Browser {
  jar: Record<string, string> = {}
  async go(method: string, url: string, body?: any, h = host) {
    const r = await app.inject({ method: method as any, url, payload: body, headers: { host: h }, cookies: this.jar })
    for (const c of r.cookies) if (c.value) this.jar[c.name] = c.value; else delete this.jar[c.name]
    return r
  }
  /** Zalo 화면을 다녀온다. 돌아온 주소만 준다 */
  async trip() { const go = (await this.go('GET', '/check/api/auth/zalo')).headers.location as string; return (await fetch(go, { redirect: 'manual' })).headers.get('location')!.replace(cfg.checkOrigin, '') }
  async zalo() { return (await this.go('GET', await this.trip())).headers.location }
  me = async () => (await this.go('GET', '/check/api/me')).json().user
  login = (email: string) => this.go('POST', '/check/api/auth/login', { email, password: 'mat-khau-1' })
  waiting = async () => (await this.go('GET', '/check/api/auth/zalo/link')).json().name
}
const user = async (email: string, role = 'customer') => (await one(`INSERT INTO users (name,email,password_hash,role) VALUES ('Tho',$1,$2,$3) RETURNING id`, [email, await hashPassword('mat-khau-1'), role]))!.id
const on = () => Object.assign(cfg.zalo, { id: '123', secret: 'zalo-secret', oauth: at, graph: at })

describe('Zalo 로그인', () => {
  it('설정 전에는 꺼져 있고 첫 화면으로 돌려보낸다', async () => {
    const b = new Browser()
    assert.equal((await b.go('GET', '/check/api/bootstrap')).json().zalo, false)
    assert.equal((await b.go('GET', '/check/api/auth/zalo')).headers.location, '/check/expert?zalo=off')
    on(); assert.equal((await b.go('GET', '/check/api/bootstrap')).json().zalo, true)
    assert.equal((await b.go('GET', '/api/auth/zalo', undefined, 'localhost:4000')).headers.location, '/check/expert?zalo=off', 'Care 주소에서는 켜지지 않는다')
  })
  it('처음에는 연결을 기다리고, 쓰던 계정으로 로그인해 연결하면 다음부터 바로 들어간다', async () => {
    const id = await user('a@zalo.test'), b = new Browser()
    assert.equal(await b.zalo(), '/check/expert'); assert.equal(await b.me(), null, '연결 전에는 로그인되지 않는다'); assert.equal(await b.waiting(), 'Thợ Zalo')
    assert.equal((await b.go('POST', '/check/api/auth/zalo/link')).statusCode, 401)
    await b.login('a@zalo.test'); assert.equal((await b.go('POST', '/check/api/auth/zalo/link')).statusCode, 200); assert.equal(await b.waiting(), null)
    const other = new Browser(); assert.equal(await other.zalo(), '/check/expert'); assert.equal((await other.me()).id, id)
  })
  it('다른 브라우저가 시작한 로그인, 두 번 쓴 주소, 거절은 받지 않는다', async () => {
    const mine = new Browser(), victim = new Browser(), url = await mine.trip()
    assert.equal((await victim.go('GET', url)).headers.location, '/check/expert?zalo=failed')
    await victim.trip(); assert.equal((await victim.go('GET', url)).headers.location, '/check/expert?zalo=failed', '제 로그인을 시작한 브라우저라도 남의 주소는 거절')
    assert.equal(await victim.me(), null)
    assert.equal((await mine.go('GET', url)).headers.location, '/check/expert'); assert.equal((await mine.go('GET', url)).headers.location, '/check/expert?zalo=failed')
    const id = who.id; who.id = ''; assert.equal(await new Browser().zalo(), '/check/expert?zalo=failed'); who.id = id
  })
  it('이미 다른 Zalo가 연결된 계정, 관리자, 막힌 계정은 연결하거나 들어갈 수 없다', async () => {
    who.id = '9002'; const b = new Browser(); await b.zalo(); await b.login('a@zalo.test')
    assert.equal((await b.go('POST', '/check/api/auth/zalo/link')).json().error, 'zalo_taken')
    await user('ad@zalo.test', 'admin'); const c = new Browser(); await c.zalo(); await c.login('ad@zalo.test'); assert.equal((await c.go('POST', '/check/api/auth/zalo/link')).statusCode, 403)
    await q(`UPDATE users SET status='blocked' WHERE email='a@zalo.test'`); who.id = '9001'; const d = new Browser(); assert.equal(await d.zalo(), '/check/expert?zalo=blocked'); assert.equal(await d.me(), null)
  })
  it('기다리는 연결을 취소하거나 시간이 지나면 이어지지 않는다', async () => {
    who.id = '9003'; await user('b@zalo.test'); const b = new Browser(); await b.zalo(); await b.go('DELETE', '/check/api/auth/zalo/link'); assert.equal(await b.waiting(), null)
    await b.zalo(); await q(`UPDATE zalo_links SET expires_at=now()-interval '1 second'`); await b.login('b@zalo.test')
    assert.equal((await b.go('POST', '/check/api/auth/zalo/link')).json().error, 'ticket_expired')
  })
  it('신규 신청은 Zalo로 가입하고, 적은 연락처로는 로그인할 수 없다', async () => {
    who.id = '9010'; const b = new Browser(), form = { name: 'Moi', phone: '0901 555 666', lang: 'vi', terms: true, privacy: true, marketing: false }
    const start = async (x: Browser) => { const go = (await x.go('GET', '/check/api/auth/zalo?for=new')).headers.location as string; return (await x.go('GET', (await fetch(go, { redirect: 'manual' })).headers.get('location')!.replace(cfg.checkOrigin, ''))).headers.location }
    assert.equal((await new Browser().go('POST', '/check/api/auth/zalo/signup', form)).json().error, 'ticket_expired', 'Zalo 확인 없이 가입할 수 없다')
    assert.equal(await start(b), '/check/expert/apply')
    assert.equal((await b.go('POST', '/check/api/auth/zalo/signup', { ...form, terms: false })).statusCode, 400)
    assert.equal((await b.go('POST', '/check/api/auth/zalo/signup', { ...form, phone: '12345678' })).json().error, 'invalid_phone')
    assert.equal((await b.go('POST', '/check/api/auth/zalo/signup', form)).statusCode, 200)
    const me = await b.me(); assert.equal(me.phone, null, '인증하지 않은 번호는 로그인용 번호가 아니다'); assert.equal(await b.waiting(), null)
    const u = await one('SELECT contact_phone,zalo_user_id FROM users WHERE id=$1', [me.id]); assert.equal(u!.contact_phone, '+84901555666'); assert.equal(u!.zalo_user_id, '9010')
    assert.equal((await q('SELECT 1 FROM consents WHERE user_id=$1', [me.id])).length, 3)
    assert.equal((await b.go('POST', '/check/api/auth/zalo/signup', form)).json().error, 'ticket_expired')
    const other = new Browser(); assert.equal(await start(other), '/check/expert/apply'); assert.equal((await other.me()).id, me.id, '다음부터는 바로 들어간다')
    const o = new Browser(), { devCode } = (await o.go('POST', '/check/api/auth/otp/request', { phone: form.phone })).json()
    assert.ok((await o.go('POST', '/check/api/auth/otp/verify', { phone: form.phone, code: devCode })).json().signupTicket, '그 번호의 주인은 따로 가입할 수 있다')
    await q(`INSERT INTO check_experts (user_id,intro,career_years,career,not_dealer) VALUES ($1,'x',5,'x',true)`, [me.id]); assert.equal(await start(new Browser()), '/check/expert')
    assert.equal((await (await admin()).ok('GET', '/admin/check/experts?q=901555666'))[0].phone, '+84901555666', '관리자는 적은 연락처를 본다')
    who.id = ''; assert.equal(await start(new Browser()), '/check/expert/apply?zalo=failed')
  })
  it('Zalo가 베트남 밖이라며 이름을 주지 않으면 번호만으로 이어가고, 번호도 주지 않으면 까닭을 기록에 남긴다', async () => {
    Object.assign(who, { id: '9020', limited: 'name' }); const b = new Browser(); assert.equal(await b.zalo(), '/check/expert'); assert.equal(await b.waiting(), 'Zalo')
    who.limited = 'all'; const lines: string[] = [], { build } = await import('../server/app.ts'), logged = await build({ logger: true, stream: { write: (l) => { lines.push(l) } } })
    const c = new Browser(), url = await c.trip(), r = await logged.inject({ url, headers: { host }, cookies: c.jar }); await logged.close(); who.limited = undefined
    assert.equal(r.headers.location, '/check/expert?zalo=failed')
    const line = lines.map((l) => JSON.parse(l)).findLast((l) => l.zalo); assert.deepEqual([line.zalo, line.code], ['profile', -501]); assert.ok(!lines.join('').includes('at-9020'), '토큰은 남기지 않는다')
  })
  it('전화번호로 가입하면서 이메일과 비밀번호를 함께 정한다', async () => {
    const b = new Browser(), join = async (phone: string, more: any) => {
      const { devCode } = (await b.go('POST', '/check/api/auth/otp/request', { phone })).json(), { signupTicket: ticket } = (await b.go('POST', '/check/api/auth/otp/verify', { phone, code: devCode })).json()
      return (x = more) => b.go('POST', '/check/api/auth/signup', { ticket, name: 'Moi', lang: 'vi', terms: true, privacy: true, marketing: false, ...x })
    }
    const go = await join('0901112233', { email: 'B@zalo.test', password: 'mat-khau-1' })
    assert.equal((await go()).json().error, 'duplicate'); assert.equal((await go({ email: 'c@zalo.test' })).statusCode, 400)
    assert.equal((await go({ email: 'c@zalo.test', password: 'mat-khau-1' })).statusCode, 200, '이메일이 겹쳐도 인증을 다시 하지 않는다')
    const c = new Browser(); assert.equal((await c.login('c@zalo.test')).statusCode, 200); assert.equal((await c.me()).phone, '+84901112233')
  })
})
