import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
const KEY = process.env.ADMIN_SETUP_KEY = 'k'.repeat(43)
const { app, Client, cfg, one, pool, q } = await import('./helpers.ts')
after(async () => { await app.close(); await pool.end() })
const me = { key: KEY, name: 'Đại diện', email: 'Sep@that.vn', password: 'mat-khau-dai-12' }

describe('관리자 첫 가입', () => {
  it('열쇠가 틀리거나 없으면 열리지 않는다', async () => {
    const c = new Client()
    for (const key of ['', 'x', 'x'.repeat(43)]) assert.equal((await c.call('POST', '/auth/admin/setup', { ...me, key })).status, 404)
    assert.equal((await c.call('GET', '/auth/admin/setup?key=x')).json.open, false)
    const was = cfg.adminSetupKey; (cfg as any).adminSetupKey = ''
    assert.equal((await c.call('POST', '/auth/admin/setup', { ...me, key: '' })).status, 404); (cfg as any).adminSetupKey = was
    assert.equal((await one('SELECT count(*)::int AS n FROM users'))!.n, 0)
  })
  it('데모 관리자가 있어도 열리고, 짧은 비밀번호는 받지 않는다', async () => {
    await q(`INSERT INTO users (name,role,email,password_hash,is_test) VALUES ('Demo','super_admin','demo@x.vn','x',true)`)
    const c = new Client()
    assert.equal((await c.call('GET', '/auth/admin/setup?key=' + KEY)).json.open, true)
    assert.equal((await c.call('POST', '/auth/admin/setup', { ...me, password: 'ngan-12345' })).status, 400)
    assert.equal((await c.call('POST', '/auth/admin/setup', { ...me, email: 'demo@x.vn' })).json.error, 'email_taken')
  })
  it('동시에 눌러도 한 명만 최고 관리자가 되고, 그 뒤에는 닫힌다', async () => {
    const a = new Client(), b = new Client()
    const r = await Promise.all([a.call('POST', '/auth/admin/setup', me), b.call('POST', '/auth/admin/setup', { ...me, email: 'khac@that.vn' })])
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 404])
    const real = await q(`SELECT role,is_test FROM users WHERE NOT is_test`)
    assert.deepEqual(real, [{ role: 'super_admin', is_test: false }])
    const won = r[0].status === 200 ? a : b
    assert.equal((await won.call('GET', '/me')).json.user.role, 'super_admin')
    assert.equal((await won.call('GET', '/auth/admin/setup?key=' + KEY)).json.open, false)
    assert.equal((await one(`SELECT count(*)::int AS n FROM audit_logs WHERE action='admin.setup'`))!.n, 1)
  })
})
