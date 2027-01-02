import assert from 'node:assert/strict'
import { after, it } from 'node:test'
import sharp from 'sharp'
import { admin, app, expert, pool, q } from './helpers.ts'
import { setPhoto } from '../server/set-photo.ts'
after(async () => { await app.close(); await pool.end() })
const pic = (background: string) => sharp({ create: { width: 60, height: 60, channels: 3, background } }).webp().toBuffer()
it('배포할 때 받은 사진으로 그 전문가의 사진만 바꾸고 원본은 남긴다', async () => {
  const adm = await admin(), shown = async (x: any) => { const r = (await app.inject({ url: '/api/check/experts' })).json(); return r.experts.find((e: any) => e.id === x.expertId).photo }
  const add = async (x: any) => { const id = (await x.upload('expert_photo', await pic('#123456'))).json.id; await x.ok('PUT', '/check/pro/photo', { photo: id }); return id as string }
  const a = await expert(adm), b = await expert(adm), pa = await add(a), pb = await add(b), next = (await pic('#e4e7ec')).toString('base64')
  for (const bad of ['', `${pa}|`, `${pa}|aGVsbG8=`, `zz|${next}`, `00000000-0000-4000-8000-000000000000|${next}`]) await assert.rejects(setPhoto(bad)); assert.equal(await shown(a), pa)
  assert.match(await setPhoto(`${pa}|${next}`), /바꿨습니다/); const now = await shown(a); assert.notEqual(now, pa); assert.equal(await shown(b), pb)
  for (const id of [pa, now]) assert.equal((await app.inject({ url: '/api/files/' + id })).statusCode, 200)
  assert.match(await setPhoto(`${pa}|${next}`), /이미/); assert.equal(await shown(a), now); assert.equal((await q(`SELECT 1 FROM files WHERE kind='expert_photo' AND ref_id=$1`, [a.expertId])).length, 2)
})
