// 새 버전을 올리면 전에 받아 둔 화면이 바로 바뀌어야 한다. 배포한 파일은 날짜가 모두 같고 크기도 같을 수 있다
import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import { existsSync } from 'node:fs'
import { app, pool } from './helpers.ts'
after(async () => { await app.close(); await pool.end() })
it('화면은 크기나 날짜로 같은 것이라고 답하지 않는다', { skip: !existsSync('dist') && 'dist 없음' }, async () => {
  for (const host of ['check.localhost', 'localhost']) for (const url of ['/', '/admin', '/expert', '/sw.js']) {
    const first = await app.inject({ url, headers: { host } }); assert.equal(first.statusCode, 200, host + url)
    assert.equal(first.headers['last-modified'], undefined); assert.ok(!/^W\/"[0-9a-f]+-[0-9a-f]+"$/.test(String(first.headers.etag ?? '')), String(first.headers.etag))
    const again = await app.inject({ url, headers: { host, 'if-none-match': `W/"${Buffer.byteLength(first.rawPayload).toString(16)}-1668f272800"`, 'if-modified-since': new Date(Date.now() + 864e5).toUTCString() } }); assert.equal(again.statusCode, 200, host + url)
  }
})
