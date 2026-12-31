import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { app, one, pool, q } from './helpers.ts'
import { openCheck, setBank } from '../server/set-bank.ts'
after(async () => { await app.close(); await pool.end() })
const now = async () => (await one(`SELECT value FROM settings WHERE key='check_bank'`))!.value
it('배포할 때 받은 회사 계좌는 비어 있을 때만 등록하고, 예약은 켜지 않는다', async () => {
  await q(`UPDATE settings SET value='null' WHERE key='check_bank'`); await q(`UPDATE settings SET value='false' WHERE key='check_open'`)
  for (const bad of ['', '999999|123456|A CO', '970422|12|A CO', '970422|123456|']) await assert.rejects(setBank(bad)); assert.equal(await now(), null)
  assert.match(await setBank('970422|0011223344|CONG TY THU'), /MBBank \*\*\*\*3344/); assert.deepEqual(await now(), { bin: '970422', bank: 'MBBank', account: '0011223344', name: 'CONG TY THU' })
  assert.match(await setBank('970436|9999999999|OTHER'), /이미/); assert.equal((await now()).account, '0011223344')
  assert.equal((await one(`SELECT value FROM settings WHERE key='check_open'`))!.value, false)
  const a = await q(`SELECT detail FROM audit_logs WHERE action='settings.bank'`); assert.equal(a.length, 1); assert.ok(!JSON.stringify(a).includes('0011223344'))
})
it('예약 받기는 계좌와 검수비가 있을 때만 켠다', async () => {
  const open = async () => (await one(`SELECT value FROM settings WHERE key='check_open'`))!.value, bank = await now(), prices = await q('SELECT code,price FROM check_classes')
  await q(`UPDATE settings SET value='null' WHERE key='check_bank'`); await assert.rejects(openCheck()); assert.equal(await open(), false)
  await q(`UPDATE settings SET value=$1 WHERE key='check_bank'`, [JSON.stringify(bank)]); await q('UPDATE check_classes SET price=NULL'); await assert.rejects(openCheck()); assert.equal(await open(), false)
  for (const p of prices) await q('UPDATE check_classes SET price=$2 WHERE code=$1', [p.code, p.price ?? 500000])
  assert.match(await openCheck(), /켰습니다/); assert.equal(await open(), true); assert.equal((await q(`SELECT 1 FROM audit_logs WHERE action='settings.check_open'`)).length, 1)
})
