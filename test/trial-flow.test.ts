import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { after, describe, it } from 'node:test'
import sharp from 'sharp'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://care:care@localhost:5432/mobiro_care_test'
if (!/_test(\?|$)/.test(process.env.DATABASE_URL)) throw new Error('테스트 DB 이름은 _test로 끝나야 합니다')
process.env.ACCESS_CODE = 'thu-nghiem-2026'; process.env.FILE_STORE = 'db'; process.env.UPLOAD_DIR = '/tmp/trial-uploads-' + process.pid
const { build } = await import('../server/app.ts')
const { pool, one, cfg } = await import('../server/core.ts')
const { renameTrial } = await import('../server/trial-accounts.ts')
const { saveImage, ensure, unlinkAll } = await import('../server/files.ts')
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
await (await import('../server/migrate.ts')).migrate()
const app = await build()
after(async () => { await app.close(); await pool.end(); await rm(process.env.UPLOAD_DIR!, { recursive: true, force: true }) })
const enter = (code: string, next = '/') => app.inject({ method: 'POST', url: '/trial', headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams({ code, next }).toString() })

describe('시험용 사이트', () => {
  it('접속 암호가 없으면 화면도 API도 열리지 않는다', async () => {
    const page = await app.inject('/'), api = await app.inject('/api/bootstrap')
    assert.deepEqual([page.statusCode, api.statusCode, api.json().error], [401, 401, 'access_code'])
    assert.match(page.body, /<form method="post" action="\/trial">/)
    assert.equal(page.headers['x-robots-tag'], 'noindex, nofollow')
    assert.equal((await app.inject({ url: '/api/bootstrap', cookies: { care_trial: 'x' } })).statusCode, 401)
  })
  it('맞는 암호를 넣으면 들어간다', async () => {
    const bad = await enter('thu-nghiem-2025')
    assert.deepEqual([bad.statusCode, bad.cookies.length], [401, 0])
    const r = await enter(' thu-nghiem-2026 '), c = r.cookies.find((x) => x.name === 'care_trial')!
    assert.deepEqual([r.statusCode, r.headers.location, c.httpOnly], [303, '/', true])
    assert.ok(!c.value.includes('2026'))
    assert.equal((await app.inject({ url: '/api/bootstrap', cookies: { care_trial: c.value } })).statusCode, 200)
    // 처음 열려던 화면으로 돌아가되 다른 사이트로는 보내지 않는다
    assert.equal((await enter('thu-nghiem-2026', '/pro/bookings')).headers.location, '/pro/bookings')
    assert.match((await app.inject('/expert/apply')).body, /action="\/trial"><input type="hidden" name="next" value="\/expert\/apply"/)
    for (const f of ['/icon-192.png', '/check-icon-180.png', '/pro-icon-mask.png', '/admin-icon-180.png']) assert.equal((await app.inject(f)).statusCode === 401, false, '아이콘은 막지 않는다')
    const seen = await app.inject('/zalo_verifierN8FY9AsEOpjD-iC_hlOHFrw8YZMo_bzeCJKt.html')
    assert.deepEqual([seen.statusCode, /zalo-platform-site-verification/.test(seen.body)], [existsSync('dist') ? 200 : 404, existsSync('dist')], '잘로가 주소의 주인인지 확인하는 파일은 막지 않는다')
    for (const u of ['/zalo_verifier/../api/bootstrap.html', '/api/zalo_verifierx.html', '/check.html']) assert.equal((await app.inject(u)).statusCode, 401, u)
    for (const x of ['//evil.example', 'https://evil.example', '/\\evil.example']) assert.equal((await enter('thu-nghiem-2026', x)).headers.location, '/')
  })
  it('MOBIRO CHECK은 암호 없이 열리고, 공유 그림과 문구가 보인다', async () => {
    const look = (url: string) => app.inject({ url, headers: { host: 'check.localhost:4000' } })
    assert.equal((await look('/api/bootstrap?service=check')).statusCode, 200); assert.equal((await look('/')).headers['x-robots-tag'], 'noindex, nofollow')
    for (const u of ['/', '/expert', '/admin', '/og-check.jpg']) { const r = await look(u); assert.equal(r.statusCode, existsSync('dist') ? 200 : 404, u); assert.ok(!r.body.includes('action="/trial"')) }
    for (const f of ['check', 'check-pro']) { const s = readFileSync(`web/${f}.html`, 'utf8'); for (const t of ['og:title" content="MOBIRO CHECK | Kiểm tra xe cũ"', 'og:description" content="Chuyên gia đồng hành, kiểm tra xe tận nơi trước khi mua."', 'og:image" content="https://check.mobiro.co/og-check.jpg"']) assert.ok(s.includes(t), t) }
  })
  it('접속 암호가 없으면 Care도 바로 열리고, NOINDEX면 검색에는 나오지 않는다', async () => {
    const was = cfg.accessCode, open = cfg as { accessCode: string; noindex: boolean }
    for (const hide of [true, false]) {
      open.accessCode = ''; open.noindex = hide
      const b = await build(), r = await b.inject('/api/bootstrap'); await b.close()
      assert.deepEqual([r.statusCode, r.headers['x-robots-tag']], [200, hide ? 'noindex, nofollow' : undefined])
    }
    open.accessCode = was; open.noindex = true
  })
  it('실제 사이트에서는 인증번호를 화면에 보이지 않는다', () => {
    const on = (NODE_ENV: string) => execFileSync(process.execPath, ['-e', "import('./server/core.ts').then((m) => { console.log(m.cfg.otpEcho); process.exit(0) })"], { env: { ...process.env, NODE_ENV, OTP_DEV_ECHO: 'true', APP_SECRET: 'x'.repeat(40) }, encoding: 'utf8' }).trim()
    assert.deepEqual([on('production'), on('development')], ['false', 'true'])
  })
  it('계속 틀리면 맞는 암호도 잠시 막는다', async () => {
    for (let i = 0; i < 12; i++) await enter('0000')
    const r = await enter('thu-nghiem-2026')
    assert.deepEqual([r.statusCode, r.cookies.length], [429, 0])
    await pool.query('DELETE FROM login_attempts')
    assert.equal((await enter('thu-nghiem-2026')).statusCode, 303)
  })
  it('데모 계정만 새 주소와 비밀번호로 바꾸고, 다시 돌려도 같다', async () => {
    const add = (email: string, test: boolean) => pool.query(`INSERT INTO users (email,name,role,is_test) VALUES ($1,'x','customer',$2)`, [email, test])
    await add('khach2@demo.care', true); await add('admin@demo.care', false); await add('4@mobiro.care', false); await add('gara1@demo.care', true)
    await renameTrial('1234'); await renameTrial('1234')
    const rows = (await pool.query(`SELECT email, password_hash IS NOT NULL AS pw FROM users ORDER BY email`)).rows.map((r) => [r.email, r.pw])
    assert.deepEqual(rows, [['1@mobiro.care', true], ['4@mobiro.care', false], ['admin@demo.care', false], ['gara1@demo.care', false]])
    const c = (await enter('thu-nghiem-2026')).cookies.find((x) => x.name === 'care_trial')!
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', cookies: { care_trial: c.value }, payload: { email: '1@mobiro.care', password: '1234' } })
    assert.equal(r.statusCode, 200, r.body)
  })
  it('올린 파일은 DB에서 다시 꺼내고, 지우면 DB에서도 사라진다', async () => {
    const f = await saveImage(await sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } }).png().toBuffer())
    await rm(process.env.UPLOAD_DIR!, { recursive: true })
    const full = await ensure(f.path)
    assert.equal((await sharp(full).metadata()).width, 20)
    await unlinkAll([f.path])
    assert.equal(await one('SELECT 1 FROM file_blobs WHERE path=$1', [f.path]), undefined)
  })
})
