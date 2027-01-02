// 3D 차량 모델: 올리기, 차종과 부위 연결, 버전, 이용 허락. 쇼룸이 어떤 모델을 쓸지도 여기서 정한다
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { BODIES, COLORS, OPENABLE, PARTS } from '../../shared/showroom.ts'
import { audit, fail, must, one, pool, q, tx, type Db, type Row } from '../core.ts'
import { attach, dropFiles, saveRaw, sendFile, unlinkAll } from '../files.ts'
import { idOf, need, text, uuid } from '../http.ts'

const A = ['admin', 'super_admin'] as const
/** Vercel이 한 번에 주고받는 크기가 4.5MB라 그 안에 든다 */
export const GLB_MAX = 4_400_000
const num = (lo: number, hi: number) => z.number().min(lo).max(hi), v3 = z.tuple([num(-10, 10), num(-10, 10), num(-10, 10)]), node = z.string().min(1).max(120)
/** turn: 앞을 맞추려고 돌린 각도, length: 실제 길이(m), paint: 색을 바꿀 재질, parts: 부위와 파일 속 이름, open: 여닫을 판, spots: 직접 찍은 표시 자리 */
const conf = z.object({ turn: z.literal([0, 90, 180, 270]), length: num(2, 8), paint: z.string().max(120), parts: z.partialRecord(z.enum(PARTS), node), open: z.array(z.enum(OPENABLE)).max(OPENABLE.length), spots: z.partialRecord(z.enum(PARTS), z.object({ at: v3, out: v3 })) })
const year = z.number().int().min(1950).max(2100).nullable()
const license = { license_name: text(120), license_url: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(300)]), license_until: z.iso.date().nullable(), commercial: z.boolean() }
const body = z.object({ name: text(80, 2), generation: text(60), make: text(40), model: text(60), year_from: year, year_to: year, body: z.enum(BODIES), color: z.enum(COLORS), image_id: uuid.nullable(), conf, ...license })
  .refine((x) => !x.make === !x.model, { path: ['model'] }).refine((x) => !x.year_from || !x.year_to || x.year_from <= x.year_to, { path: ['year_to'] })
const START = { turn: 0, length: 4.4, paint: '', parts: {}, open: [], spots: {} }

/** 우리 화면이 읽을 수 있는 확장만. 압축(Draco, meshopt, KTX2) 파일은 따로 푸는 프로그램이 있어야 해서 받지 않는다 */
const KNOWN = /^(KHR_materials_\w+|KHR_texture_transform|KHR_mesh_quantization|KHR_lights_punctual|EXT_texture_webp|EXT_texture_avif)$/
export function readGlb(b: Buffer) {
  const bad = (code: string): never => fail(400, code)
  if (b.length > GLB_MAX) fail(413, 'glb_too_large')
  if (b.length < 20 || b.readUInt32LE(0) !== 0x46546c67 || b.readUInt32LE(4) !== 2 || b.readUInt32LE(8) !== b.length || b.readUInt32LE(16) !== 0x4e4f534a) bad('glb_invalid')
  const n = b.readUInt32LE(12); let j: any
  if (20 + n > b.length) bad('glb_invalid')
  try { j = JSON.parse(b.toString('utf8', 20, 20 + n)) } catch { bad('glb_invalid') }
  if (!j || !Array.isArray(j.meshes) || !j.meshes.length || !Array.isArray(j.nodes)) bad('glb_invalid')
  if ([...(j.buffers ?? []), ...(j.images ?? [])].some((x: any) => typeof x?.uri === 'string' && !x.uri.startsWith('data:'))) bad('glb_external')
  if ((j.extensionsRequired ?? []).some((x: any) => !KNOWN.test(String(x)))) bad('glb_packed')
  let faces = 0
  for (const m of j.meshes) for (const p of m?.primitives ?? []) faces += Math.floor((j.accessors?.[p.indices ?? p.attributes?.POSITION]?.count ?? 0) / 3)
  return { size: b.length, faces, nodes: j.nodes.length as number, materials: (j.materials ?? []).length as number }
}

const LICENSED = `(m.license_until IS NULL OR m.license_until>=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)`
/** 화면에 줄 모델. 없으면 기본 세단이다 */
export const viewModel = (m: Row | undefined) => (m ? { id: m.id as string, name: m.name as string, kind: m.make ? 'own' : 'body', body: m.body as string, version: m.version as number, url: `/api/check/3d/${m.id}.glb`, color: m.color as string, conf: m.conf as Row } : null)
/** 차에 맞는 모델: 같은 차종(연식이 맞는 것 먼저), 없으면 같은 차체의 공통 모델 */
export const matchModel = async (v: Row, db: Db = pool): Promise<Row | undefined> => await one(`SELECT m.* FROM check_3d_models m WHERE m.status='active' AND ${LICENSED}
  AND ((lower(m.make)=lower($1) AND lower(m.model)=lower($2) AND ($3::int IS NULL OR (coalesce(m.year_from,0)<=$3 AND coalesce(m.year_to,9999)>=$3)))
    OR (m.make='' AND m.body=(SELECT body FROM check_models WHERE lower(make)=lower($1) AND lower(model)=lower($2) LIMIT 1)))
  ORDER BY m.make<>'' DESC, (m.year_from IS NOT NULL OR m.year_to IS NOT NULL) DESC, m.activated_at DESC LIMIT 1`, [v.make, v.model, v.year ?? null], db) ?? undefined
/** 발행한 쇼룸은 그때의 모델을 지킨다. 이용 허락이 끝난 모델만 기본 세단으로 돌아간다 */
export const modelOf = async (bookingId: string, db: Db = pool) => viewModel(await one(`SELECT m.* FROM check_showrooms s JOIN check_3d_models m ON m.id=s.model_id WHERE s.booking_id=$1 AND ${LICENSED}`, [bookingId], db) ?? undefined)
export const pinModel = async (db: Db, bookingId: string, v: Row) => { await db.query('INSERT INTO check_showrooms (booking_id,model_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [bookingId, (await matchModel(v, db))?.id ?? null]) }

export default async function (app: FastifyInstance) {
  const get = async (id: string, db: Db = pool) => must(await one('SELECT * FROM check_3d_models WHERE id=$1 FOR UPDATE', [id], db))
  const expired = (m: Row) => m.license_until && new Date(m.license_until).getTime() + 864e5 < Date.now()
  /** 켤 수 없는 까닭. 비어 있으면 켤 수 있다 */
  const lack = (m: Row) => [...(m.license_name ? [] : ['license']), ...(m.commercial ? [] : ['commercial']), ...(expired(m) ? ['expired'] : [])]

  // 파일 이름이 버전마다 달라 오래 두고 쓴다. 켜지 않은 모델은 관리자만 받는다
  app.get('/api/check/3d/:name', async (req, reply) => {
    const id = uuid.parse(String((req.params as any).name).replace(/\.glb$/, '')), m = must(await one(`SELECT m.activated_at,${LICENSED} AS licensed,f.path,f.mime FROM check_3d_models m JOIN files f ON f.id=m.file_id WHERE m.id=$1`, [id]))
    if (!(m.activated_at && m.licensed) && !A.includes(req.user?.role as any)) fail(404, 'not_found')
    reply.header('cache-control', m.activated_at ? 'public, max-age=31536000, immutable' : 'private, max-age=3600')
    return sendFile(reply, m)
  })
  app.get('/api/admin/check/3d', async (req) => {
    need(req, ...A)
    return (await q(`SELECT m.*,m.license_until::text,(SELECT count(*) FROM check_showrooms s WHERE s.model_id=m.id) AS used,(SELECT max(version) FROM check_3d_models x WHERE x.family=m.family) AS latest FROM check_3d_models m ORDER BY m.name,m.version DESC`)).map((m) => ({ ...m, lack: lack(m) }))
  })
  app.post('/api/admin/check/3d', async (req) => {
    const u = need(req, ...A), part = must(await req.file(), 'invalid_file'), buf = await part.toBuffer(), info = readGlb(buf)
    const name = part.filename.replace(/\.glb$/i, '').normalize('NFC').trim().slice(0, 80).padEnd(2, '_')
    const path = await saveRaw(buf)
    try {
      return await tx(async (db) => {
        const f = must(await one(`INSERT INTO files (owner_id,kind,mime,size,path) VALUES ($1,'check_3d','model/gltf-binary',$2,$3) RETURNING id`, [u.id, buf.length, path], db))
        const m = must(await one(`INSERT INTO check_3d_models (name,body,file_id,info,conf,created_by) VALUES ($1,'sedan',$2,$3,$4,$5) RETURNING id`, [name, f.id, info, START, u.id], db))
        await db.query('UPDATE files SET ref_id=$2 WHERE id=$1', [f.id, m.id]); await audit(db, u.id, 'check_3d.upload', m.id, { name, ...info }, req.ip)
        return m
      })
    } catch (e) { await unlinkAll([path]); throw e }
  })
  app.put('/api/admin/check/3d/:id', async (req) => {
    const u = need(req, ...A), id = idOf(req), x = body.parse(req.body)
    await tx(async (db) => {
      const m = await get(id, db)
      // 켠 적이 있으면 이용 허락만 고친다. 이미 보여 준 쇼룸이 바뀌지 않게 한다
      if (m.activated_at) await db.query('UPDATE check_3d_models SET license_name=$2,license_url=$3,license_until=$4,commercial=$5 WHERE id=$1', [id, x.license_name, x.license_url, x.license_until, x.commercial])
      else {
        if (x.image_id && x.image_id !== m.image_id) await attach(db, [x.image_id], u.id, 'check_3d_image', id)
        await db.query('UPDATE check_3d_models SET name=$2,generation=$3,make=$4,model=$5,year_from=$6,year_to=$7,body=$8,color=$9,image_id=$10,conf=$11,license_name=$12,license_url=$13,license_until=$14,commercial=$15 WHERE id=$1', [id, x.name, x.generation, x.make, x.model, x.year_from, x.year_to, x.body, x.color, x.image_id, x.conf, x.license_name, x.license_url, x.license_until, x.commercial])
      }
      const now = await get(id, db); if (now.status === 'active' && lack(now).length) await db.query(`UPDATE check_3d_models SET status='off' WHERE id=$1`, [id])
      await audit(db, u.id, 'check_3d.update', id, { ...x, conf: undefined, locked: !!m.activated_at }, req.ip)
    })
    return { ok: true }
  })
  /** 켜기, 끄기, 같은 파일로 새 버전 */
  app.post('/api/admin/check/3d/:id/:act', async (req) => {
    const u = need(req, ...A), id = idOf(req), act = z.enum(['on', 'off', 'copy']).parse((req.params as any).act)
    return tx(async (db) => {
      const m = await get(id, db); await audit(db, u.id, 'check_3d.' + act, id, { name: m.name, version: m.version }, req.ip)
      if (act === 'off') { await db.query(`UPDATE check_3d_models SET status='off' WHERE id=$1 AND status='active'`, [id]); return { id } }
      await db.query('SELECT id FROM check_3d_models WHERE family=$1 FOR UPDATE', [m.family])
      if (act === 'copy') return must(await one(`INSERT INTO check_3d_models (family,version,name,generation,make,model,year_from,year_to,body,color,file_id,image_id,info,conf,license_name,license_url,license_until,commercial,created_by)
        SELECT family,(SELECT max(version)+1 FROM check_3d_models WHERE family=$2),name,generation,make,model,year_from,year_to,body,color,file_id,image_id,info,conf,license_name,license_url,license_until,commercial,$3 FROM check_3d_models WHERE id=$1 RETURNING id`, [id, m.family, u.id], db))
      if (lack(m).length) fail(409, 'model3d_license')
      await db.query(`UPDATE check_3d_models SET status='off' WHERE family=$1 AND status='active' AND id<>$2`, [m.family, id])
      await db.query(`UPDATE check_3d_models SET status='active',activated_at=coalesce(activated_at,now()) WHERE id=$1`, [id])
      return { id }
    })
  })
  /** 새 버전의 파일을 바꾸거나, 한 번도 켜지 않은 초안을 지운다 */
  app.post('/api/admin/check/3d/:id/file', async (req) => {
    const u = need(req, ...A), id = idOf(req), part = must(await req.file(), 'invalid_file'), buf = await part.toBuffer(), info = readGlb(buf), path = await saveRaw(buf)
    const old = await tx(async (db) => {
      const m = await get(id, db); if (m.activated_at) fail(409, 'model3d_locked')
      const f = must(await one(`INSERT INTO files (owner_id,kind,ref_id,mime,size,path) VALUES ($1,'check_3d',$2,'model/gltf-binary',$3,$4) RETURNING id`, [u.id, id, buf.length, path], db))
      await db.query('UPDATE check_3d_models SET file_id=$2,info=$3 WHERE id=$1', [id, f.id, info]); await audit(db, u.id, 'check_3d.file', id, info, req.ip)
      return drop(db, [m.file_id])
    }).catch(async (e) => { await unlinkAll([path]); throw e })
    await unlinkAll(old); return { id }
  })
  app.delete('/api/admin/check/3d/:id', async (req) => {
    const u = need(req, ...A), id = idOf(req)
    const old = await tx(async (db) => {
      const m = await get(id, db); if (m.activated_at) fail(409, 'model3d_locked')
      await db.query('DELETE FROM check_3d_models WHERE id=$1', [id]); await audit(db, u.id, 'check_3d.delete', id, { name: m.name, version: m.version }, req.ip)
      return drop(db, [m.file_id, m.image_id])
    })
    await unlinkAll(old); return { ok: true }
  })
  /** 다른 버전이 함께 쓰는 파일은 남긴다 */
  const drop = async (db: Db, ids: (string | null)[]) => dropFiles(db, (await q('SELECT f.id FROM files f WHERE f.id=ANY($1) AND NOT EXISTS (SELECT 1 FROM check_3d_models m WHERE f.id IN (m.file_id,m.image_id))', [ids.filter(Boolean)], db)).map((f) => f.id))
}
