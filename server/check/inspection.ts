import { LANGS, type Lang } from '../../shared/lang.ts'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { type AnswerRow, ALL_PHOTOS, ANSWERS, BASE_PHOTOS, checklist, type Checklist, grade, GUIDE, hasDefect, itemsFor, PHOTOS_PER_ITEM, PHOTOS_PER_JOB, PHOTO_SIZE, PLATE_PHOTOS, problems, RULES, sectionsFor, shotsFor, SKIPS, START_BEFORE } from '../../shared/inspection.ts'
import { COLORS, GEARS, PARTS } from '../../shared/showroom.ts'
import { carTitle } from '../../shared/check.ts'
import type { User } from '../bookings.ts'
import { audit, fail, must, notify, one, pool, q, settings, track, tx, type Db, type Row } from '../core.ts'
import { dropFiles, saveImage, unlinkAll } from '../files.ts'
import { idOf, money, need, text, uuid } from '../http.ts'
import { aiOpen, aiStatus, customerHere, queueTranslation, reserveDraft, writeDraft, targetLang } from './ai.ts'
import { queueAnalysis, roomAi } from './analysis.ts'
import { CHECK_ROW, lockCheck, moveCheck } from './bookings.ts'
import { expertOf } from './expert.ts'
import { matchModel, modelOf, pinModel, viewModel } from './models3d.ts'

const DAY = 864e5
const device = z.string().regex(/^[\w-]{8,64}$/)
const rev = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const lang = z.enum(LANGS)
const PHOTO_ITEMS: string[] = ALL_PHOTOS.map((p) => 'base:' + p)

export const checklistOf = async (version: number, db: Db = pool): Promise<Checklist> => checklist.parse(must(await one('SELECT content FROM check_checklists WHERE version=$1', [version], db)).content)
const answersOf = (id: string, db: Db = pool) => q('SELECT item,answer,phrases,note,cost_min,cost_max,spots,measure,recheck,rev FROM check_answers WHERE booking_id=$1', [id], db)
const photosOf = (id: string, db: Db = pool) => q('SELECT id,item,file_id FROM check_photos WHERE booking_id=$1 AND removed_at IS NULL ORDER BY created_at, id', [id], db)

/** 리포트에 고정할 내용. 체크리스트가 나중에 바뀌어도 읽을 수 있게 이름까지 담는다 */
export function buildContent(p: { list: Checklist; version: number; reviewed: boolean; vehicle: Row; booked: Row; odometer: number | null; inspectedAt: Date; summary: string; lang: string; answers: Map<string, AnswerRow>; photos: Row[]; skips?: Record<string, string> }) {
  const of = (item: string): string[] => p.photos.filter((x) => x.item === item).map((x) => x.file_id)
  const sections = sectionsFor(p.list, p.vehicle.fuel).map((s) => ({
    code: s.code, name_ko: s.name_ko, name_vi: s.name_vi,
    items: s.items.map((i) => {
      const a = p.answers.get(i.code)!, bad = hasDefect(a)
      return { code: i.code, weight: i.weight, name_ko: i.name_ko, name_vi: i.name_vi, answer: a.answer!, phrases: s.phrases.filter((x) => bad && a.phrases.includes(x.code)).map(({ ko, vi }) => ({ ko, vi })), note: a.note, cost_min: bad ? a.cost_min : null, cost_max: bad ? a.cost_max : null, photos: of(i.code), ...(bad && a.spots?.length ? { spots: a.spots } : {}), ...(bad && a.measure ? { measure: a.measure } : {}), ...(bad && a.recheck ? { recheck: true } : {}) }
    }),
  }))
  return {
    rules: RULES, checklist: { version: p.version, reviewed: p.reviewed }, vehicle: p.booked, inspected_vehicle: p.vehicle, odometer: p.odometer, inspected_at: p.inspectedAt, summary: p.summary, lang: p.lang, sections,
    base_photos: ALL_PHOTOS.flatMap((b) => of('base:' + b).map((file) => ({ item: b, file }))),
    skipped: BASE_PHOTOS.flatMap((b) => (p.skips?.[b] && !of('base:' + b).length ? [{ item: b as string, reason: p.skips[b] }] : [])), result: grade(sections.flatMap((s) => s.items)),
  }
}
export type ReportContent = ReturnType<typeof buildContent>

/** 한 판과 전체 판 목록, 바로 앞 판에서 바뀐 항목 */
export async function reportFor(bookingId: string, edition?: number) {
  const editions = await q('SELECT edition, at, reason FROM check_reports WHERE booking_id=$1 ORDER BY edition DESC', [bookingId])
  const n = edition ?? editions[0]?.edition
  const [report, prev] = await Promise.all([n, n - 1].map((x) => x > 0 ? one('SELECT edition,at,reason,signed_name,signature,content,private FROM check_reports WHERE booking_id=$1 AND edition=$2', [bookingId, x]) : undefined))
  must(report)
  const flat = (r: Row | undefined) => new Map<string, string>((r?.content.sections ?? []).flatMap((s: Row) => s.items).map(({ code, answer, phrases, note, cost_min, cost_max, photos, spots, measure, recheck }: Row) => [code, JSON.stringify([answer, phrases, note, cost_min, cost_max, photos, spots ?? [], measure ?? '', !!recheck])]))
  const before = flat(prev), changed = prev ? [...flat(report)].filter(([k, v]) => before.get(k) !== v).map(([k]) => k) : []
  // 탈퇴로 지워진 사진은 빼고 보여 준다
  const c = report!.content as ReportContent
  const ids = [...c.base_photos.map((x) => x.file), ...c.sections.flatMap((s) => s.items.flatMap((i) => i.photos))]
  const live = new Set((await q('SELECT id FROM files WHERE id=ANY($1)', [ids])).map((f) => f.id))
  c.base_photos = c.base_photos.filter((x) => live.has(x.file))
  for (const s of c.sections) for (const i of s.items) i.photos = i.photos.filter((f) => live.has(f))
  const tr = await one(`SELECT lang,texts FROM check_translations WHERE booking_id=$1 AND edition=$2 AND status='done' AND NOT hidden`, [bookingId, n])
  // 데모 자료의 현장 사진은 '예시'라고 적힌 그림이다. 화면에서 현장 촬영이라고 적지 않는다
  const drawn = !!(await one(`SELECT 1 FROM check_inspections WHERE booking_id=$1 AND device='demo-device'`, [bookingId]))
  return { report, editions, changed, drawn, translation: (tr ?? null) as { lang: Lang; texts: { summary?: string; reason?: string; notes?: Record<string, string> } } | null }
}
export const editionOf = (req: FastifyRequest) => z.object({ edition: z.coerce.number().int().min(1).optional() }).parse(req.query).edition

/** 탈퇴: 차량 번호와 번호가 찍힌 사진을 지운다. 돌려준 경로는 커밋 뒤에 디스크에서 지운다 */
export async function forgetCustomer(db: Db, userId: string): Promise<string[]> {
  const mine = 'booking_id IN (SELECT id FROM check_bookings WHERE user_id=$1)'
  await db.query(`UPDATE check_reports SET private='{}' WHERE ${mine}`, [userId])
  await db.query(`UPDATE check_inspections SET plate='',vin='' WHERE ${mine}`, [userId])
  await db.query(`DELETE FROM check_ai_chats WHERE ${mine}`, [userId])
  await db.query(`DELETE FROM check_analyses WHERE status<>'done' AND ${mine}`, [userId])
  await db.query(`UPDATE check_translations SET status='failed',hidden=true WHERE status='waiting' AND ${mine}`, [userId])
  return dropFiles(db, (await q(`SELECT file_id AS id FROM check_photos WHERE ${mine} AND item=ANY($2) UNION ALL SELECT id FROM files WHERE kind IN ('check_dispute','user_photo') AND owner_id=$1 UNION ALL SELECT f.id FROM files f JOIN check_reviews r ON r.id=f.ref_id WHERE f.kind='check_review' AND r.user_id=$1`, [userId, PLATE_PHOTOS.map((p) => 'base:' + p)], db)).map((p) => p.id))
}

export default async function (app: FastifyInstance) {
  const P = '/api/check/pro/bookings/:id/inspection'
  const own = async (req: FastifyRequest) => {
    const { u, expert } = await expertOf(req)
    return { u, expert, b: must(await one(`${CHECK_ROW} WHERE b.id=$1 AND b.expert_id=$2`, [idOf(req), expert.id])) }
  }
  type Job = { db: Db; u: User; b: Row; i: Row; expert: Row }
  /** 예약과 검수를 잠그고, 지금 이 기기에서 고칠 수 있는지 확인한다 */
  const edit = async <T>(req: FastifyRequest, dev: string, fn: (j: Job) => Promise<T>, anyDevice = false) => {
    const { u, expert } = await expertOf(req)
    return tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.expert_id !== expert.id) fail(404, 'not_found')
      const i = await one('SELECT * FROM check_inspections WHERE booking_id=$1', [b.id], db)
      if (!i || !(['inspecting', 'reporting'].includes(b.status) || (i.revising_at && ['completed', 'disputed'].includes(b.status)))) fail(409, 'invalid_transition')
      if (!anyDevice && i!.device !== dev) fail(409, 'other_device')
      return fn({ db, u, b, i: i!, expert })
    })
  }

  /** 현장에 가기 전에 휴대전화로 내려받는 묶음. 고객과 판매자의 이름과 전화번호는 넣지 않는다 */
  app.get(P, async (req) => {
    const { b } = await own(req)
    const i = await one('SELECT * FROM check_inspections WHERE booking_id=$1', [b.id])
    if (!i && b.status !== 'confirmed') fail(409, 'invalid_transition')
    const c = must(await one(`SELECT version, content FROM check_checklists WHERE ${i ? 'version=$1' : `status='active' AND $1::int IS NULL`}`, [i?.checklist_version ?? null]))
    const pick = Object.fromEntries(['id', 'code', 'status', 'slot_start', 'vehicle', 'address', 'region_ko', 'region_vi', 'mode', 'contract', 'notes', 'listing_url'].map((k) => [k, b[k]]))
    return { booking: pick, inspection: i ?? null, checklist: c, answers: await answersOf(b.id), photos: await photosOf(b.id), edition: (await one('SELECT count(*) n FROM check_reports WHERE booking_id=$1', [b.id]))!.n, ai: await aiOpen() }
  })
  app.post(P + '/start', async (req) => {
    const x = z.object({ device, version: z.number().int(), at: z.iso.datetime(), lang, guide: z.union([z.literal(1), z.literal(GUIDE)]).default(1) }).parse(req.body)
    const { u, expert } = await expertOf(req)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.expert_id !== expert.id) fail(404, 'not_found')
      const i = await one('SELECT device FROM check_inspections WHERE booking_id=$1', [b.id], db)
      if (i && ['inspecting', 'reporting'].includes(b.status)) return i.device === x.device ? undefined : fail(409, 'other_device')
      if (b.status !== 'confirmed') fail(409, 'invalid_transition')
      const now = Date.now(), from = b.slot_start.getTime() - START_BEFORE
      if (now < from) fail(409, 'too_early')
      must(await one(`SELECT 1 FROM check_checklists WHERE version=$1 AND status<>'draft'`, [x.version], db))
      // 통신이 없는 곳에서 시작했으면 휴대전화의 시각을 쓰되 가능한 범위로 맞춘다
      const at = new Date(Math.min(now, Math.max(from, Date.parse(x.at))))
      await db.query('INSERT INTO check_inspections (booking_id,checklist_version,device,vehicle,lang,started_at,guide) VALUES ($1,$2,$3,$4,$5,$6,$7)', [b.id, x.version, x.device, b.vehicle, x.lang, at, x.guide])
      await moveCheck(db, b, 'inspecting', 'expert', u)
    })
    return { ok: true }
  })
  app.post(P + '/take-over', async (req) => {
    const x = z.object({ device }).parse(req.body)
    await edit(req, x.device, ({ db, b }) => db.query('UPDATE check_inspections SET device=$2 WHERE booking_id=$1', [b.id, x.device]), true)
    return { ok: true }
  })
  app.put(P, async (req) => {
    const x = z.object({ device, rev, model_id: z.number().int().nullish(), year: z.number().int().min(1980).max(2100).nullable(), fuel: z.enum(['gasoline', 'diesel', 'hybrid', 'ev', 'lpg']).nullable(), color: z.enum(COLORS).nullish(), gear: z.enum(GEARS).nullish(), odometer: z.number().int().min(0).max(3_000_000).nullable(), plate: text(20), vin: text(30), summary: text(4000), lang, skips: z.partialRecord(z.enum(BASE_PHOTOS), z.enum(SKIPS)).nullish() }).parse(req.body)
    await edit(req, x.device, async ({ db, b, i }) => {
      if (x.rev <= i.rev) return
      const same = x.model_id == null || x.model_id === i.vehicle.model_id
      const m = same ? i.vehicle : must(await one('SELECT id AS model_id,make,model,class,ev FROM check_models WHERE id=$1', [x.model_id], db), 'model_not_found')
      const vehicle = { ...i.vehicle, model_id: m.model_id, make: m.make, model: m.model, class: m.class, ev: m.ev, year: x.year, fuel: m.ev ? 'ev' : x.fuel }
      // 없으면 색 칸이 생기기 전의 앱이 보낸 것이라 적어 둔 것을 지우지 않는다
      for (const k of ['color', 'gear'] as const) if (x[k] !== undefined) vehicle[k] = x[k]
      await db.query('UPDATE check_inspections SET rev=$2,vehicle=$3,odometer=$4,plate=$5,vin=$6,summary=$7,lang=$8,skips=coalesce($9,skips) WHERE booking_id=$1', [b.id, x.rev, vehicle, x.odometer, x.plate, x.vin, x.summary, x.lang, x.skips ?? null])
    })
    return { ok: true }
  })
  const entry = z.object({ item: z.string().max(40), answer: z.enum(ANSWERS).nullable(), phrases: z.array(z.string().max(40)).max(20), note: text(1000), cost_min: money.nullable(), cost_max: money.nullable(), rev, spots: z.array(z.enum(PARTS)).max(6).optional(), measure: text(60).optional(), recheck: z.boolean().optional() })
  app.put(P + '/answers', async (req) => {
    const x = z.object({ device, answers: z.array(entry).min(1).max(30) }).parse(req.body)
    await edit(req, x.device, async ({ db, b, i }) => {
      const items = new Map((await checklistOf(i.checklist_version, db)).sections.flatMap((s) => s.items.map((y) => [y.code, y] as const)))
      for (const a of x.answers) {
        const item = items.get(a.item)
        if (!item || (a.answer === 'na' && !item.na)) fail(400, 'invalid_input')
        await db.query(`INSERT INTO check_answers (booking_id,item,answer,phrases,note,cost_min,cost_max,rev,spots,measure,recheck) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9::text[],'{}'),coalesce($10,''),coalesce($11::boolean,false)) ON CONFLICT (booking_id,item) DO UPDATE SET answer=excluded.answer,phrases=excluded.phrases,note=excluded.note,cost_min=excluded.cost_min,cost_max=excluded.cost_max,rev=excluded.rev,spots=coalesce($9::text[],check_answers.spots),measure=coalesce($10,check_answers.measure),recheck=coalesce($11::boolean,check_answers.recheck) WHERE check_answers.rev<excluded.rev`,
          [b.id, a.item, a.answer, a.phrases, a.note, a.cost_min, a.cost_max, a.rev, a.spots ?? null, a.measure ?? null, a.recheck ?? null])
      }
    })
    return { ok: true }
  })
  const photoId = (req: FastifyRequest) => uuid.parse((req.params as any).photo)
  app.post(P + '/photos/:photo', async (req) => {
    const id = photoId(req), x = z.object({ device, item: z.string().max(40) }).parse(req.query)
    const known = async (db: Db, booking: string) => {
      const p = await one('SELECT booking_id FROM check_photos WHERE id=$1', [id], db)
      if (p && p.booking_id !== booking) fail(404, 'not_found')
      return !!p
    }
    // 무거운 사진 변환은 예약을 잠그지 않고 한다. 그 전에 올릴 수 있는지 먼저 확인한다
    if (await edit(req, x.device, async ({ db, b, i }) => {
      if (await known(db, b.id)) return true
      if (!PHOTO_ITEMS.includes(x.item) && !(await checklistOf(i.checklist_version, db)).sections.some((s) => s.items.some((y) => y.code === x.item))) fail(400, 'invalid_input')
      return false
    })) return { ok: true }
    const file = await saveImage(await must(await req.file(), 'invalid_file').toBuffer(), PHOTO_SIZE, 80)
    try {
      await edit(req, x.device, async ({ db, u, b }) => {
        if (await known(db, b.id)) throw new Again()
        const n = must(await one('SELECT count(*) FILTER (WHERE item=$2) AS item, count(*) AS total FROM check_photos WHERE booking_id=$1 AND removed_at IS NULL', [b.id, x.item], db))
        if (n.item >= PHOTOS_PER_ITEM || n.total >= PHOTOS_PER_JOB) fail(409, 'too_many_photos')
        const f = must(await one(`INSERT INTO files (owner_id,kind,ref_id,mime,size,path) VALUES ($1,'check_photo',$2,$3,$4,$5) RETURNING id`, [u.id, b.id, file.mime, file.size, file.path], db))
        await db.query('INSERT INTO check_photos (id,booking_id,file_id,item) VALUES ($1,$2,$3,$4)', [id, b.id, f.id, x.item])
      })
    } catch (e) {
      await unlinkAll([file.path])
      if (!(e instanceof Again)) throw e
    }
    return { ok: true }
  })
  app.delete(P + '/photos/:photo', async (req) => {
    const x = z.object({ device }).parse(req.query)
    const paths = await edit(req, x.device, async ({ db, b }) => {
      const p = await one('UPDATE check_photos SET removed_at=now() WHERE id=$1 AND booking_id=$2 AND removed_at IS NULL RETURNING file_id', [photoId(req), b.id], db)
      // 이미 발행한 판에 실린 사진은 파일을 남긴다
      if (!p || await one('SELECT 1 FROM check_reports WHERE booking_id=$1 AND strpos(content::text,$2)>0', [b.id, p.file_id], db)) return []
      return dropFiles(db, [p.file_id])
    })
    await unlinkAll(paths)
    return { ok: true }
  })

  const state = async (db: Db, i: Row) => {
    const list = await checklistOf(i.checklist_version, db), photos = await photosOf(i.booking_id, db)
    const answers = new Map((await answersOf(i.booking_id, db)).map((a) => [a.item, a as unknown as AnswerRow]))
    const lack = itemsFor(list, i.vehicle.fuel).flatMap((x) => problems(x, answers.get(x.code), photos.filter((p) => p.item === x.code).length))
    const base = shotsFor(i.guide).every((p) => photos.some((x) => x.item === 'base:' + p) || i.skips[p]) && i.odometer != null && i.vehicle.year != null && !!i.vehicle.fuel
    return { list, photos, answers, lack, base }
  }
  const contentOf = async (db: Db, b: Row, i: Row, s: Awaited<ReturnType<typeof state>>) => {
    const reviewed = !!must(await one('SELECT reviewed_by FROM check_checklists WHERE version=$1', [i.checklist_version], db)).reviewed_by
    return buildContent({ list: s.list, version: i.checklist_version, reviewed, vehicle: i.vehicle, booked: b.vehicle, odometer: i.odometer, inspectedAt: i.started_at, summary: i.summary, lang: i.lang, answers: s.answers, photos: s.photos, skips: i.skips })
  }
  /** 의견 초안. 답을 기다리는 동안 예약을 잠그지 않는다 */
  app.post(P + '/draft', async (req) => {
    const x = z.object({ device }).parse(req.body)
    const { id, use, content } = await edit(req, x.device, async ({ db, u, b, i }) => {
      if (b.status !== 'reporting' && !i.revising_at) fail(409, 'invalid_transition')
      const s = await state(db, i)
      if (!s.base || s.lack.length) fail(409, 'inspection_incomplete')
      const n = must(await one('SELECT count(*) n FROM check_reports WHERE booking_id=$1', [b.id], db)).n + 1
      return { id: b.id as string, content: await contentOf(db, b, i, s), use: await reserveDraft(db, b.id, n, u.id) }
    })
    const draft = await writeDraft(use, id, content)
    await edit(req, x.device, ({ db, b }) => db.query('UPDATE check_inspections SET ai_draft=$2 WHERE booking_id=$1', [b.id, draft]))
    return { draft }
  })
  app.post(P + '/finish', async (req) => {
    const x = z.object({ device }).parse(req.body)
    await edit(req, x.device, async ({ db, u, b, i }) => {
      if (b.status === 'reporting') return
      if (b.status !== 'inspecting') fail(409, 'invalid_transition')
      const s = await state(db, i)
      if (!s.base || s.lack.includes('unanswered')) fail(409, 'inspection_incomplete')
      const hours = (await settings(db)).check_report_hours as number
      await db.query(`UPDATE check_inspections SET finished_at=now(), report_due=now()+$2*interval '1 hour' WHERE booking_id=$1`, [b.id, hours])
      await moveCheck(db, b, 'reporting', 'expert', u)
    })
    return { ok: true }
  })
  // 서명은 화면에서 그린 선을 SVG 경로로 받는다
  const sign = z.object({ device, name: text(80, 2), signature: z.string().min(5).max(20_000).regex(/^M[ML0-9 .-]+$/), agree: z.literal(true), reason: text(500).default(''), draft_read: z.boolean().default(false) })
  app.post(P + '/publish', async (req) => {
    const x = sign.parse(req.body)
    await edit(req, x.device, async ({ db, u, b, i }) => {
      if (b.status !== 'reporting' && !i.revising_at) fail(409, 'invalid_transition')
      const n = (await one('SELECT count(*) n FROM check_reports WHERE booking_id=$1', [b.id], db))!.n + 1
      if (n > 1 && !x.reason) fail(400, 'reason_required')
      const s = await state(db, i)
      if (!s.base || s.lack.length || i.summary.length < 10) fail(409, 'inspection_incomplete')
      if (i.ai_draft && !x.draft_read && i.summary.normalize('NFC').trim() === i.ai_draft) fail(409, 'draft_unread')
      const content = await contentOf(db, b, i, s)
      await db.query('INSERT INTO check_reports (booking_id,edition,content,private,reason,signed_name,signature) VALUES ($1,$2,$3,$4,$5,$6,$7)', [b.id, n, content, { plate: i.plate, vin: i.vin }, x.reason, x.name, x.signature])
      await db.query(`UPDATE check_inspections SET ai_draft='' WHERE booking_id=$1`, [b.id])
      await queueTranslation(db, b.id, n, i.lang)
      await queueAnalysis(db, b.id, n)
      if (n === 1) await pinModel(db, b.id, content.inspected_vehicle)
      if (n > 1) {
        await db.query(`UPDATE check_inspections SET revising_at=NULL, revise_requested_at=NULL, revise_note='' WHERE booking_id=$1`, [b.id])
        await track(db, 'check_report_revised', u, b.id)
        return notify(db, b.user_id, 'check_report_revised', { code: b.code }, b.status === 'disputed' ? `/bookings/${b.id}` : `/bookings/${b.id}/report`)
      }
      const set = await settings(db)
      await db.query(`UPDATE check_inspections SET published_at=now(), dispute_until=now()+$2*interval '1 day', call_until=now()+$3*interval '1 day' WHERE booking_id=$1`, [b.id, set.check_dispute_days, set.check_call_days])
      await moveCheck(db, b, 'completed', 'expert', u, {}, '', true)
      await notify(db, b.user_id, 'check_showroom_ready', { code: b.code, car: carTitle(i.vehicle) }, `/bookings/${b.id}/showroom`)
    })
    return { ok: true }
  })
  /** 발행하기 전에 고객이 볼 쇼룸과 리포트를 미리 본다. 저장하지 않고, 서명도 없다 */
  app.get(P + '/preview', async (req) => {
    const { b } = await own(req), i = must(await one('SELECT * FROM check_inspections WHERE booking_id=$1', [b.id]))
    if (b.status !== 'reporting' && !i.revising_at) fail(409, 'invalid_transition')
    const s = await state(pool, i)
    if (!s.base || s.lack.length || i.summary.length < 10) fail(409, 'inspection_incomplete')
    const content = await contentOf(pool, b, i, s), n = must(await one('SELECT count(*) n FROM check_reports WHERE booking_id=$1', [b.id])).n + 1
    return { preview: true, report: { edition: n, at: new Date(), reason: '', content, private: { plate: i.plate, vin: i.vin } }, editions: [], changed: [], drawn: false, translation: null, showroom: { ...roomOf(content, b), model: n > 1 ? await modelOf(b.id) : viewModel(await matchModel(content.inspected_vehicle)) }, booking: { id: b.id } }
  })
  app.post(P + '/revise', async (req) => {
    const x = z.object({ device }).parse(req.body)
    const { expert } = await expertOf(req)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.expert_id !== expert.id) fail(404, 'not_found')
      if (!['completed', 'disputed'].includes(b.status)) fail(409, 'invalid_transition')
      const i = must(await one('SELECT * FROM check_inspections WHERE booking_id=$1', [b.id], db))
      if (!i.revising_at && !i.revise_requested_at && Date.now() > i.published_at.getTime() + 7 * DAY) fail(409, 'revise_closed')
      await db.query('UPDATE check_inspections SET revising_at=COALESCE(revising_at,now()), device=$2 WHERE booking_id=$1', [b.id, x.device])
    })
    return { ok: true }
  })
  app.get('/api/check/pro/bookings/:id/report', async (req) => reportFor((await own(req)).b.id, editionOf(req)))
  app.get('/api/check/bookings/:id/report', async (req) => {
    const u = need(req)
    const b = must(await one('SELECT id FROM check_bookings WHERE id=$1 AND user_id=$2', [idOf(req), u.id]))
    const r = await reportFor(b.id, editionOf(req))
    await track(pool, 'check_report_viewed', u, b.id)
    return r
  })
  /** AI 3D 쇼룸. 발행한 리포트를 그대로 읽는다. 번호판과 서명은 넣지 않는다 */
  app.get('/api/check/bookings/:id/showroom', async (req) => {
    const u = need(req), b = must(await one(`${CHECK_ROW} WHERE b.id=$1 AND b.user_id=$2`, [idOf(req), u.id]))
    const { report, translation, drawn } = await reportFor(b.id)
    await track(pool, 'check_showroom_viewed', u, b.id)
    const l = z.object({ lang: lang.default('vi') }).parse(req.query).lang
    return {
      ai: await roomAi(b.id, report!.edition, l),
      report: { edition: report!.edition, at: report!.at, content: report!.content }, translation, drawn,
      showroom: { ...roomOf(report!.content, b), model: await modelOf(b.id) },
      booking: { id: b.id, expert_id: b.expert_id, expert_name: b.expert_name, expert_photo: b.expert_photo, reviewed: b.reviewed, can_review: b.status === 'completed' && !b.reviewed },
    }
  })
  app.get('/api/admin/check/bookings/:id/report', async (req) => {
    const u = need(req, 'admin', 'super_admin')
    const r = await reportFor(idOf(req), editionOf(req))
    await audit(pool, u.id, 'pii.read_check_report', idOf(req), { edition: r.report!.edition }, req.ip)
    return { ...r, translation_state: await one('SELECT status,hidden,lang,texts,dropped,tries FROM check_translations WHERE booking_id=$1 AND edition=$2', [idOf(req), r.report!.edition]) ?? null, analyses: await q('SELECT lang,status,hidden FROM check_analyses WHERE booking_id=$1 AND edition=$2 ORDER BY lang', [idOf(req), r.report!.edition]) }
  })
  app.get('/api/admin/check/ai', async (req) => { need(req, 'admin', 'super_admin'); return aiStatus() })
  app.post('/api/admin/check/bookings/:id/translation', async (req) => {
    const u = need(req, 'admin', 'super_admin'), id = idOf(req)
    const x = z.object({ edition: z.number().int().min(1), action: z.enum(['retry', 'hide', 'show']) }).parse(req.body)
    const r = must(await one(`SELECT content->>'lang' AS lang FROM check_reports WHERE booking_id=$1 AND edition=$2`, [id, x.edition]))
    if (x.action === 'retry') {
      if (!(await aiOpen())) fail(409, 'ai_off')
      if (!(await customerHere(id))) fail(409, 'customer_left')
      await q(`INSERT INTO check_translations (booking_id,edition,lang) VALUES ($1,$2,$3) ON CONFLICT (booking_id,edition) DO UPDATE SET status='waiting',texts='{}',dropped=0,tries=0,next_at=now(),hidden=false,done_at=NULL`, [id, x.edition, await targetLang(pool, id, r.lang)])
    } else must(await one('UPDATE check_translations SET hidden=$3 WHERE booking_id=$1 AND edition=$2 RETURNING edition', [id, x.edition, x.action === 'hide']))
    await audit(pool, u.id, `check_translation.${x.action}`, id, { edition: x.edition }, req.ip)
    return { ok: true }
  })
  app.post('/api/admin/check/bookings/:id/request-revision', async (req) => {
    const u = need(req, 'admin', 'super_admin')
    const { note } = z.object({ note: text(500, 2) }).parse(req.body)
    await tx(async (db) => requestRevision(db, await lockCheck(db, idOf(req)), note, u, req.ip))
    return { ok: true }
  })
}
/** 쇼룸에만 쓰는 값. 결함의 자리는 전문가가 고른 항목만 담는다 */
export const roomOf = (c: ReportContent, b: Row) => ({
  spots: Object.fromEntries(c.sections.flatMap((s) => s.items).flatMap((i) => (i.spots?.length ? [[i.code, i.spots]] : []))) as Record<string, string[]>,
  price: null, gear: c.inspected_vehicle.gear ?? null, color: c.inspected_vehicle.color ?? null, region_ko: b.region_ko, region_vi: b.region_vi,
})
class Again extends Error {}
export async function requestRevision(db: Db, b: Row, note: string, u: User, ip: string) {
  if (!['completed', 'disputed'].includes(b.status)) fail(409, 'invalid_transition')
  await db.query('UPDATE check_inspections SET revise_requested_at=now(), revise_note=$2 WHERE booking_id=$1', [b.id, note])
  const e = must(await one('SELECT user_id FROM check_experts WHERE id=$1', [b.expert_id], db))
  await notify(db, e.user_id, 'check_pro_revise_requested', { code: b.code }, `/pro/bookings/${b.id}`)
  await audit(db, u.id, 'check_report.request_revision', b.id, { note }, ip)
}
