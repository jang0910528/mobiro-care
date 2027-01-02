import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { after, describe, it } from 'node:test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://care:care@localhost:5432/mobiro_care_test'
if (!/_test(\?|$)/.test(process.env.DATABASE_URL)) throw new Error('테스트 DB 이름은 _test로 끝나야 합니다')
process.env.FILE_STORE = 'db'; process.env.UPLOAD_DIR = '/tmp/purge-uploads-' + process.pid
const { pool, q, one } = await import('../server/core.ts')
const { purgeDemo } = await import('../server/purge-demo.ts')
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
const run = (file: string, env = {}) => execFileSync('node', [file], { env: { ...process.env, ...env }, encoding: 'utf8' })
run('server/seed-demo.ts', { DEMO_PASSWORD: 'thu-nghiem-1' })
after(() => pool.end())

// 실제 회원, 실제 전문가, 실제 예약. 하나는 데모 전문가에게 넣은 예약이다
const user = async (name: string, role = 'customer') => (await one('INSERT INTO users (name,role,email) VALUES ($1,$2,$3) RETURNING id', [name, role, `${name}@that.vn`]))!.id as string
const real = await user('khach'), pro = await user('tho')
const expert = (await one(`INSERT INTO check_experts (user_id,intro,career,career_years,status,not_dealer) VALUES ($1,'x','x',5,'approved',true) RETURNING id`, [pro]))!.id
const copy = async (code: string, to: string) => (await one(`INSERT INTO check_bookings SELECT (jsonb_populate_record(b, jsonb_build_object('id',gen_random_uuid(),'code',$1::text,'idempotency_key',$1::text,'user_id',$2::uuid,'expert_id',$3::uuid,'is_test',$4::bool,'slot_start',b.slot_start+interval '90 days','slot_end',b.slot_end+interval '90 days'))).* FROM check_bookings b WHERE code='K-DEMO7' RETURNING id`, [code, real, to, to !== expert]))!.id as string
const kept = await copy('K-REAL1', expert), gone = await copy('K-REAL2', (await one('SELECT id FROM check_experts WHERE is_test LIMIT 1'))!.id)
const boss = (await one(`SELECT id FROM users WHERE is_test AND role='super_admin'`))!.id
for (const id of [kept, gone]) {
  await q(`INSERT INTO check_ledger (booking_id,kind,amount,bank_ref,created_by) VALUES ($1,'payment',900000,$2,$3)`, [id, 'FT' + id, boss])
  await q(`INSERT INTO check_booking_events (booking_id,to_status,actor_role,actor_id) VALUES ($1,'confirmed','admin',$2)`, [id, boss])
}
await q(`INSERT INTO files (owner_id,kind,ref_id,path,mime,size) VALUES ($1,'user_photo',$1,'real.webp','image/webp',1)`, [real])
await q(`INSERT INTO file_blobs (path,data) VALUES ('real.webp','x')`)
const count = async () => Object.fromEntries(await Promise.all(['users', 'shops', 'bookings', 'check_bookings', 'check_experts', 'check_ledger', 'files', 'file_blobs', 'settings'].map(async (t) => [t, (await one(`SELECT count(*)::int AS n FROM ${t}`))!.n])))

describe('데모 자료 지우기', () => {
  it('실제 최고 관리자가 없으면 지우지 않는다', async () => {
    const before = await count()
    await assert.rejects(purgeDemo(true), /관리자/)
    assert.deepEqual(await count(), before)
  })
  it('세기만 하면 아무것도 바뀌지 않는다', async () => {
    const chu = await user('chu', 'super_admin')
    await assert.rejects(purgeDemo(true), /관리자/, '비밀번호가 없는 관리자는 로그인할 수 없다')
    await q(`UPDATE users SET password_hash='x' WHERE id=$1`, [chu])
    const before = await count(), n = await purgeDemo(false)
    assert.deepEqual([n.users, n.shops, n.bookings, n.check_experts, n.check_bookings], [10, 4, 8, 3, 11])
    assert.deepEqual(await count(), before)
    assert.equal((await one(`SELECT value FROM settings WHERE key='check_open'`))!.value, true)
  })
  it('다른 연결이 표를 잡고 있으면 오래 기다리지 않고 그만둔다', async () => {
    const c = await pool.connect(), before = await count(), at = Date.now()
    try { await c.query('BEGIN'); await c.query('LOCK TABLE check_ledger IN ROW EXCLUSIVE MODE'); await assert.rejects(purgeDemo(true), /다른 연결.*idle in transaction/) } finally { await c.query('ROLLBACK'); c.release() }
    assert.ok(Date.now() - at < 8000); assert.deepEqual(await count(), before)
  })
  it('데모는 모두 지우고 실제 회원과 예약, 장부는 남긴다', async () => {
    await purgeDemo(true)
    assert.deepEqual((await q('SELECT name FROM users ORDER BY name')).map((r) => r.name), ['chu', 'khach', 'tho'])
    assert.deepEqual((await q('SELECT code FROM check_bookings')).map((r) => r.code), ['K-REAL1'])
    assert.deepEqual((await q('SELECT booking_id,created_by FROM check_ledger')), [{ booking_id: kept, created_by: null }])
    assert.deepEqual((await q('SELECT path FROM files')), [{ path: 'real.webp' }])
    assert.deepEqual((await q('SELECT path FROM file_blobs')), [{ path: 'real.webp' }])
    for (const t of ['shops', 'bookings', 'banners', 'notices', 'check_partners', 'check_consults', 'check_payouts', 'check_reports', 'check_inspections', 'vehicles', 'products', 'reviews', 'commissions'])
      assert.equal((await one(`SELECT count(*)::int AS n FROM ${t}`))!.n, 0, t)
  })
  it('예시 계좌와 켜 둔 기능은 끄고, 가격과 지역은 그대로 둔다', async () => {
    const s = Object.fromEntries((await q('SELECT key,value FROM settings')).map((r) => [r.key, r.value]))
    assert.deepEqual([s.check_open, s.check_bank, s.check_consult_open, s.check_ai_open, s.check_commission_rate], [false, null, false, false, 50])
    for (const t of ['regions', 'check_models', 'check_classes', 'categories', 'commission_policies', 'check_checklists']) assert.ok((await one(`SELECT count(*)::int AS n FROM ${t}`))!.n > 0, t)
  })
  it('지운 뒤에도 장부와 리포트는 고칠 수 없다', async () => {
    await assert.rejects(q('DELETE FROM check_ledger'), /append-only/)
    assert.equal((await one(`SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='D'`))!.n, 0)
  })
  it('다시 돌려도 지울 것이 없고, 그 뒤에 넣은 실제 계좌는 건드리지 않는다', async () => {
    await q(`UPDATE settings SET value='{"bank":"that"}' WHERE key='check_bank'`)
    assert.equal((await purgeDemo(true)).users, 0)
    assert.deepEqual((await one(`SELECT value FROM settings WHERE key='check_bank'`))!.value, { bank: 'that' })
  })
  it('관리자 만들기를 두 번 돌려도 하나만 생긴다', async () => {
    for (const _ of [1, 2]) run('server/create-admin.ts', { ADMIN_EMAIL: 'Chu2@that.vn', ADMIN_PASSWORD: 'mat-khau-dai-12' })
    assert.deepEqual(await q(`SELECT role,is_test FROM users WHERE email='chu2@that.vn'`), [{ role: 'super_admin', is_test: false }])
  })
})
