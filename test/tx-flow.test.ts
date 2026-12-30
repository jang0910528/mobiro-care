import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://care:care@localhost:5432/mobiro_care_test'
if (!/_test(\?|$)/.test(process.env.DATABASE_URL)) throw new Error('테스트 DB 이름은 _test로 끝나야 합니다')
const { pool, one, tx } = await import('../server/core.ts')
const { keepAlive } = await import('../server/keep-alive.ts')
after(() => pool.end())

describe('멈춘 작업이 예약을 붙잡지 않는다', () => {
  it('서버가 얼어도 DB가 30초 뒤 풀고, 기다리는 쪽은 15초만 기다린다', async () => {
    const at = await tx((db) => one(`SELECT current_setting('idle_in_transaction_session_timeout') AS idle, current_setting('lock_timeout') AS lock`, [], db))
    assert.deepEqual(at, { idle: '30s', lock: '15s' })
    assert.deepEqual(await one(`SELECT current_setting('idle_in_transaction_session_timeout') AS idle, current_setting('lock_timeout') AS lock`), { idle: '0', lock: '0' })
  })
  it('DB가 연결을 끊어도 서버가 죽지 않고 다음 일을 한다', async () => {
    await assert.rejects(tx(async (db) => {
      const { pid } = (await one('SELECT pg_backend_pid() AS pid', [], db))!
      await pool.query('SELECT pg_terminate_backend($1)', [pid])
      await new Promise((ok) => setTimeout(ok, 200))
      await db.query('SELECT 1')
    }))
    assert.equal((await tx((db) => one('SELECT 1 AS n', [], db)))!.n, 1)
  })
  it('응답 뒤의 작업을 Vercel에 맡긴다. Vercel이 아니면 그냥 지나간다', () => {
    const key = Symbol.for('@vercel/request-context'), got: unknown[] = [], p = Promise.resolve()
    keepAlive(p)
    ;(globalThis as any)[key] = { get: () => ({ waitUntil: (x: unknown) => got.push(x) }) }
    try { keepAlive(p) } finally { delete (globalThis as any)[key] }
    assert.deepEqual(got, [p])
  })
})
