import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { admin, app, cfg, Client, customer, one, pool, q } from './helpers.ts'
import { purgeAccess } from '../server/check/members.ts'

after(async () => { await app.close(); await pool.end() })
const host = new URL(cfg.checkOrigin).host, PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1', PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0'
const open = (c: Client, a = 'customer', ua = PHONE, h = host) => c.call('GET', `/me?app=${a}`, undefined, { host: h, 'user-agent': ua })
const idOf = async (c: Client) => (await c.ok('GET', '/me')).user.id as string
const partner = async (name: string) => { const c = await customer(name), id = await idOf(c); await q(`UPDATE consents SET type='pro_'||type WHERE user_id=$1 AND type IN ('terms','privacy')`, [id]); return Object.assign(c, { id }) }
const adm = await admin(), list = async (kind: string, more = '') => adm.ok('GET', `/admin/check/members?kind=${kind}${more}`), names = async (kind: string, more = '') => (await list(kind, more)).rows.map((r: any) => r.name)

it('앱을 열면 접속이 남고, 이어 쓰면 같은 접속, 쉬었다 오면 새 접속이다', async () => {
  const c = await customer('Khách A'), id = await idOf(c), rows = () => q('SELECT app,device,os FROM check_access WHERE user_id=$1 ORDER BY id', [id])
  await Promise.all([open(c), open(c), open(c)]); assert.deepEqual(await rows(), [{ app: 'customer', device: 'phone', os: 'ios' }])
  await q(`UPDATE check_access SET at=at-interval '2 hours',last_at=last_at-interval '31 minutes' WHERE user_id=$1`, [id]); await open(c); await open(c, 'customer', PC); await open(c, 'expert'); assert.equal((await rows()).length, 4)
  // Care 주소, 로그인하지 않은 사람, 관리자는 남기지 않는다
  const n = async () => (await one('SELECT count(*)::int n FROM check_access'))!.n, was = await n()
  await open(c, 'customer', PC, 'localhost:3000'); await open(new Client()); await open(adm, 'customer'); await open(c, 'admin'); await c.call('GET', '/me', undefined, { host }); assert.equal(await n(), was)
  const d = await adm.ok('GET', `/admin/check/members/${id}`); assert.equal(d.access.length, 4); assert.deepEqual([d.access[0].app, d.member.opens, d.member.unfinished], ['expert', 4, false])
  const cols = (await q(`SELECT column_name c FROM information_schema.columns WHERE table_name='check_access'`)).map((r) => r.c); assert.ok(!cols.some((x) => /^ip|city|country|visitor/.test(x)))
})
it('신청서를 내지 않은 가입자만 미완료에 나오고, 내면 빠진다', async () => {
  const p = await partner('Thợ B'); assert.ok((await names('unfinished')).includes('Thợ B')); assert.ok(!(await names('customer')).includes('Thợ B')); assert.ok(!(await names('unfinished')).includes('Khách A')); assert.ok((await names('customer')).includes('Khách A'))
  const { counts } = await list('customer'); assert.equal(counts.unfinished, 1); assert.equal((await adm.ok('GET', '/admin/check/members/count')).unfinished, 1)
  await open(p, 'customer'); assert.ok((await names('customer')).includes('Thợ B'), '고객 앱도 쓰면 양쪽에 나온다')
  await q(`INSERT INTO check_experts (user_id,intro,career_years,career,not_dealer) VALUES ($1,'x',5,'x',true)`, [p.id]); assert.deepEqual(await names('unfinished'), [])
})
it('최근 접속한 사람이 먼저 나오고 이름, 연락처로 찾는다', async () => {
  const a = await customer('Người Cũ'), b = await customer('Người Mới'); await q(`UPDATE users SET last_active_at=now()-interval '9 days' WHERE id=$1`, [await idOf(a)]); await open(b)
  const all = await names('customer'); assert.ok(all.indexOf('Người Mới') < all.indexOf('Người Cũ')); assert.equal(all.at(-1), 'Người Cũ')
  assert.deepEqual(await names('customer', '&q=' + encodeURIComponent('người cũ')), ['Người Cũ']); assert.deepEqual(await names('customer', '&q=' + b.phone.slice(1)), ['Người Mới']); assert.deepEqual(await names('customer', '&q=%25'), [])
})
it('관리자만 보고, 본 것은 작업 기록에 남는다', async () => {
  const c = await customer(), id = await idOf(c)
  for (const u of ['', '/count', '/' + id]) { assert.equal((await c.get('/admin/check/members' + u)).status, 403); assert.equal((await new Client().get('/admin/check/members' + u)).status, 401) }
  await adm.ok('GET', `/admin/check/members/${id}`); assert.ok(await one(`SELECT 1 FROM audit_logs WHERE action='pii.read_member' AND target=$1`, [id]))
  assert.equal((await adm.get(`/admin/check/members/${crypto.randomUUID()}`)).status, 404)
})
it('내 자료에 들어 있고, 탈퇴하면 지우고, 오래되면 지운다', async () => {
  const c = await customer('Sắp Đi'), id = await idOf(c); await open(c); assert.equal((await c.ok('GET', '/me/export')).checkAccess.length, 1)
  await c.ok('DELETE', '/me'); assert.equal(await one('SELECT 1 FROM check_access WHERE user_id=$1', [id]), undefined); assert.ok(!(await names('customer')).includes('—'))
  const d = await customer(), di = await idOf(d); await open(d); await q(`UPDATE check_access SET at=now()-interval '401 days' WHERE user_id=$1`, [di]); await purgeAccess(); assert.equal(await one('SELECT 1 FROM check_access WHERE user_id=$1', [di]), undefined)
})
