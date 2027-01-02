import type { FastifyInstance, FastifyReply } from 'fastify'
import { randomUUID } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { idOf, need, uuid } from './http.ts'
import { audit, cfg, fail, must, one, pool, q, type Db } from './core.ts'

const KINDS = ['vehicle', 'quote', 'shop_photo', 'shop_doc', 'product', 'extra', 'receipt', 'review', 'banner', 'expert_cert', 'expert_doc', 'expert_photo', 'check_dispute', 'user_photo', 'check_3d_image', 'check_review'] as const
const PUBLIC = ['shop_photo', 'product', 'review', 'banner', 'expert_photo', 'check_3d_image']
const dir = resolve(cfg.uploads)

/** 업로드한 본인의 미연결 파일만 업무 데이터에 연결한다 */
export async function attach(db: Db, ids: string[], owner: string, kind: string, ref: string) {
  if (!ids.length) return
  const r = await db.query('UPDATE files SET ref_id=$4 WHERE id=ANY($1) AND owner_id=$2 AND kind=$3 AND ref_id IS NULL RETURNING id', [ids, owner, kind, ref])
  if (r.rows.length !== new Set(ids).size) fail(400, 'invalid_file')
}
export const fileIds = z.array(uuid).max(8).default([])
export const filesOf = async (kind: string, ref: string, db: Db = pool) => q('SELECT id, mime FROM files WHERE kind=$1 AND ref_id=$2 ORDER BY created_at', [kind, ref], db)

/** 다시 인코딩하며 크기를 줄이고 촬영 위치(EXIF)를 제거 */
const shrink = async (buf: Buffer, size = 1600, quality = 78): Promise<Buffer> => {
  if (buf.length > 15 * 1024 * 1024) fail(413, 'file_too_large')
  return sharp(buf, { limitInputPixels: 60e6 }).rotate().resize(size, size, { fit: 'inside', withoutEnlargement: true }).webp({ quality }).toBuffer().catch(() => fail(400, 'invalid_file'))
}
const store = async (out: Buffer) => {
  await mkdir(dir, { recursive: true })
  const path = randomUUID()
  await writeFile(join(dir, path), out, { flag: 'wx' })
  if (cfg.filesInDb) await q('INSERT INTO file_blobs (path,data) VALUES ($1,$2)', [path, out])
  return path
}
/** 읽을 파일의 자리. DB에만 있으면 임시 디스크로 꺼내 온다 */
export async function ensure(path: string) {
  const full = join(dir, path)
  if (cfg.filesInDb && !existsSync(full)) {
    const b = await one('SELECT data FROM file_blobs WHERE path=$1', [path])
    if (b) { const part = `${full}.${randomUUID()}`; await mkdir(dir, { recursive: true }); await writeFile(part, b.data); await rename(part, full) }
  }
  return full
}
/** 이미지가 아닌 파일을 그대로 저장한다. 내용은 부르는 쪽이 먼저 확인한다 */
export const saveRaw = store
export async function saveImage(buf: Buffer, size?: number, quality?: number) { const out = await shrink(buf, size, quality); return { path: await store(out), mime: 'image/webp', size: out.length } }
/** 파일 기록을 지우고 경로를 돌려준다. 디스크에서는 커밋 뒤 unlinkAll로 지운다 */
export const dropFiles = async (db: Db, ids: string[]): Promise<string[]> => (await q('DELETE FROM files WHERE id=ANY($1) RETURNING path', [ids], db)).map((f) => f.path)
export const unlinkAll = async (paths: string[]) => {
  if (cfg.filesInDb && paths.length) await q('DELETE FROM file_blobs WHERE path=ANY($1)', [paths])
  await Promise.all(paths.map((p) => unlink(join(dir, p)).catch(() => {})))
}

/** 볼 수 있는지는 부르는 쪽이 먼저 확인한다 */
export async function sendFile(reply: FastifyReply, f: any) {
  const full = await ensure(f.path)
  const { size } = await stat(full).catch(() => fail(404, 'not_found'))
  return reply.header('content-type', f.mime).header('content-length', size).send(createReadStream(full))
}
async function canRead(f: any, u: any): Promise<boolean> {
  if (PUBLIC.includes(f.kind) && f.ref_id) return true
  // 후기 사진은 누구나 본다. 후기를 숨기면 사진도 닫힌다
  if (f.kind === 'check_review' && f.ref_id && await one(`SELECT 1 FROM check_reviews WHERE id=$1 AND status<>'hidden'`, [f.ref_id])) return true
  if (!u) return false
  if (f.owner_id === u.id || ['admin', 'super_admin'].includes(u.role)) return true
  if (!f.ref_id) return false
  const has = async (sql: string) => !!(await one(sql, [f.ref_id, u.id]))
  const party = (b: string) => `(${b}.user_id=$2 OR EXISTS (SELECT 1 FROM shop_members m WHERE m.shop_id=${b}.shop_id AND m.user_id=$2))`
  if (f.kind === 'extra') return has(`SELECT 1 FROM extra_quotes e JOIN bookings b ON b.id=e.booking_id WHERE e.id=$1 AND ${party('b')}`)
  if (f.kind === 'receipt') return has(`SELECT 1 FROM bookings b WHERE b.id=$1 AND ${party('b')}`)
  if (f.kind === 'shop_doc') return has(`SELECT 1 FROM shop_members WHERE shop_id=$1 AND user_id=$2 AND role='owner'`)
  // 검수 사진: 고객은 발행한 판에 실린 것만 본다
  if (f.kind === 'check_photo') return !!(await one(`SELECT 1 FROM check_bookings b WHERE b.id=$1 AND b.user_id=$2 AND EXISTS (SELECT 1 FROM check_reports r WHERE r.booking_id=b.id AND strpos(r.content::text,$3)>0)`, [f.ref_id, u.id, f.id]))
  if (f.kind === 'check_dispute') return has('SELECT 1 FROM check_bookings b JOIN check_experts e ON e.id=b.expert_id WHERE b.id=$1 AND e.user_id=$2')
  // 견적 첨부: 알림을 받은(=입찰 대상) 업체만
  if (f.kind === 'quote') return has(`SELECT 1 FROM quote_requests r JOIN notifications n ON n.link='/requests/'||r.id WHERE r.id=$1 AND n.user_id=$2`)
  return false
}

export default async function (app: FastifyInstance) {
  app.post('/api/files', async (req) => {
    const u = need(req)
    const { kind } = z.object({ kind: z.enum(KINDS) }).parse(req.query)
    if (kind === 'banner' || kind === 'check_3d_image') need(req, 'admin', 'super_admin')
    const recent = await one(`SELECT count(*) n FROM files WHERE owner_id=$1 AND kind<>'check_photo' AND created_at>now()-interval '1 hour'`, [u.id])
    if (recent!.n >= 60) fail(429, 'too_many_requests')
    const part = must(await req.file(), 'invalid_file')
    const buf = await part.toBuffer()
    const head = buf.subarray(0, 16)
    let out: Buffer, mime: string
    if (head.subarray(4, 8).toString() === 'ftyp' && /^(isom|iso2|mp4|avc1|qt  |M4V|MSNV|3gp)/.test(head.subarray(8, 12).toString())) {
      if (kind !== 'quote') fail(400, 'invalid_file')
      ;[out, mime] = [buf, 'video/mp4']
    } else if (head.subarray(0, 4).toString('hex') === '1a45dfa3') {
      if (kind !== 'quote') fail(400, 'invalid_file')
      ;[out, mime] = [buf, 'video/webm']
    } else if (head.subarray(0, 5).toString() === '%PDF-' && ['shop_doc', 'receipt', 'expert_cert', 'expert_doc'].includes(kind)) {
      if (buf.length > 10 * 1024 * 1024) fail(413, 'file_too_large')
      ;[out, mime] = [buf, 'application/pdf']
    } else {
      out = await shrink(buf)
      mime = 'image/webp'
    }
    const path = await store(out)
    const f = await one('INSERT INTO files (owner_id,kind,mime,size,path) VALUES ($1,$2,$3,$4,$5) RETURNING id, mime', [u.id, kind, mime, out.length, path])
    return f
  })

  app.get('/api/files/:id', async (req, reply) => {
    const f = must(await one('SELECT * FROM files WHERE id=$1', [idOf(req)]))
    if (!(await canRead(f, req.user))) fail(404, 'not_found')
    if (['shop_doc', 'expert_cert', 'expert_doc'].includes(f.kind) && f.owner_id !== req.user!.id) await audit(pool, req.user!.id, 'pii.read_document', f.id, { kind: f.kind, ref: f.ref_id }, req.ip)
    const full = await ensure(f.path)
    const size = (await stat(full).catch(() => fail(404, 'not_found'))).size
    reply.header('content-type', f.mime).header('accept-ranges', 'bytes').header('cache-control', PUBLIC.includes(f.kind) ? 'public, max-age=86400' : f.kind === 'check_review' ? 'private, max-age=600' : 'private, no-store')
    if (f.mime === 'application/pdf') reply.header('content-disposition', 'attachment; filename="document.pdf"')
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '') // iOS 영상 재생은 Range 응답이 필요
    if (m) {
      const start = Number(m[1]), end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      if (start > end) return reply.code(416).header('content-range', `bytes */${size}`).send()
      return reply.code(206).header('content-range', `bytes ${start}-${end}/${size}`).header('content-length', end - start + 1).send(createReadStream(full, { start, end }))
    }
    return reply.header('content-length', size).send(createReadStream(full))
  })

  app.delete('/api/files/:id', async (req) => {
    const u = need(req)
    const f = must(await one(`DELETE FROM files WHERE id=$1 AND owner_id=$2 AND (ref_id IS NULL OR kind IN ('vehicle','shop_photo','product','banner')) RETURNING path`, [idOf(req), u.id]))
    await unlinkAll([f.path])
    return { ok: true }
  })
}
