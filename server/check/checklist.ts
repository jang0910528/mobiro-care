import { inEnglish } from '../../shared/lang.ts'
import { mkdir, statfs } from 'node:fs/promises'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { checklist, itemsFor, type AnswerRow, type Checklist } from '../../shared/inspection.ts'
import { COLORS, GEARS, PARTS, partsOf } from '../../shared/showroom.ts'
import { audit, cfg, fail, must, one, pool, q, tx, type Db } from '../core.ts'
import { attach, dropFiles, unlinkAll } from '../files.ts'
import { day, need, text, uuid } from '../http.ts'
import { buildContent } from './inspection.ts'
import { matchModel, viewModel } from './models3d.ts'

const A = ['admin', 'super_admin']
const money = z.number().int().min(0).max(100_000_000_000)
const FUELS = ['gasoline', 'ev', 'hybrid']
const parse = (x: unknown): Checklist => {
  const r = checklist.safeParse(x)
  return r.success && FUELS.every((f) => itemsFor(r.data, f).length > 0) ? r.data : fail(400, 'checklist_invalid')
}
const versionOf = (req: FastifyRequest) => z.coerce.number().int().parse((req.params as any).version)

/** 예시 리포트와 3D 쇼룸이 함께 쓰는 가상의 차량. 실제 고객의 자료를 쓰지 않는다 */
const LIFT = 'Không có cầu nâng nên chưa xem được gầm xe.'
const EXAMPLE: Record<string, Partial<AnswerRow>> = {
  brake1: { answer: 'caution', phrases: ['p1', 'p6'], note: 'Gai lốp trước còn 2,5 mm, nên thay cả hai lốp.', cost_min: 1_800_000, cost_max: 2_600_000 },
  body4: { answer: 'caution', phrases: ['p3'], note: 'Cửa trước trái dày 230 µm, các tấm khác 110 đến 130 µm.' },
  body5: { answer: 'caution', phrases: ['p1'], note: 'Cửa sau phải có vết xước nhẹ dài khoảng 6 cm.', cost_min: 400_000, cost_max: 700_000 },
  body1: { answer: 'caution', phrases: ['p1'], note: 'Góc trái cản trước bị xước nhẹ.', cost_min: 500_000, cost_max: 900_000 },
  body8: { answer: 'caution', phrases: ['p5'], note: 'Có một vết đá văng nhỏ khoảng 3 mm, ngoài tầm nhìn người lái.' },
  elec5: { answer: 'caution', note: 'Ắc quy 12,1 V khi tắt máy, hơi thấp.' },
  frame5: { answer: 'unknown', note: LIFT }, flood9: { answer: 'unknown', note: LIFT }, under10: { answer: 'unknown', note: LIFT },
  engine14: { answer: 'na' }, drive5: { answer: 'na' }, drive7: { answer: 'na' }, drive9: { answer: 'na' }, cabin8: { answer: 'na' },
}
/** 자동 번역이 어떻게 보이는지 함께 보여 준다 */
const LIFT_KO = '리프트가 없어 하부를 확인하지 못함'
const EXAMPLE_KO = { lang: 'ko', texts: {
  summary: '엔진과 변속기는 정상적으로 작동하며, 점검한 범위에서는 사고 흔적이 보이지 않았습니다. 다만 왼쪽 앞문에 재도장 흔적이 있어 판매자에게 수리 이유와 당시 사진을 요청해 보시길 권합니다.\n\n앞 타이어 두 개는 교체가 필요하므로 예상 비용을 구매 예산에 반영하세요. 하부는 리프트로 차량을 들어 올려 누유나 부식이 있는지 확인한 뒤 구매를 결정하시는 것이 좋겠습니다.',
  notes: { brake1: '앞 타이어 트레드 2.5mm 남음, 두 개 모두 교체 권장', body4: '왼쪽 앞문 230 µm, 다른 패널 110~130 µm', body5: '오른쪽 뒷문에 약 6cm의 가벼운 긁힘', body1: '앞 범퍼 왼쪽 모서리 가벼운 긁힘', body8: '운전자 시야 밖에 약 3mm의 돌 튐 자국', elec5: '시동 끈 상태 12.1V로 조금 낮음', frame5: LIFT_KO, flood9: LIFT_KO, under10: LIFT_KO },
} }
/** 관리자가 바꾼 예시. 없으면 위의 기본 예시다 */
const finding = z.object({ code: z.string().max(20), answer: z.enum(['caution', 'defect', 'unknown', 'na']), note_vi: text(500), note_ko: text(500), cost_min: money.nullable(), cost_max: money.nullable(), spot: z.enum(PARTS).nullable(), photo: uuid.nullable() })
  .refine((x) => (x.cost_min == null) === (x.cost_max == null) && (x.cost_min ?? 0) <= (x.cost_max ?? 0), { path: ['cost_max'] })
const exampleSchema = z.object({ make: text(40, 1), model: text(60, 1), year: z.number().int().min(1980).max(2100), mileage: z.number().int().min(0).max(2_000_000), gear: z.enum(GEARS), color: z.enum(COLORS), price: money.nullable(), summary_vi: text(1000, 10), summary_ko: text(1000, 10), photo: uuid.nullable(), banner: uuid.nullable(), findings: z.array(finding).max(40).refine((x) => new Set(x.map((f) => f.code)).size === x.length) })
type Example = z.infer<typeof exampleSchema>
/** 예시 사진이 붙는 자리. 예약이 아니라서 정해 둔 번호를 쓴다 */
const EXAMPLE_REF = '00000000-0000-4000-8000-000000000001'
const SAMPLE: Example = {
  make: 'Toyota', model: 'Vios', year: 2022, mileage: 58_320, gear: 'auto', color: 'white', price: 385_000_000, summary_vi: 'Động cơ và hộp số hoạt động bình thường, chưa thấy dấu vết va chạm trong phạm vi đã kiểm tra. Tuy nhiên cửa trước trái có dấu sơn lại, nên hỏi người bán lý do sửa và xin ảnh lúc đó.\n\nHai lốp trước cần thay, hãy tính chi phí này vào ngân sách mua xe. Nên đưa xe lên cầu nâng để xem gầm có rò rỉ hay gỉ sét không rồi hãy quyết định mua.', summary_ko: EXAMPLE_KO.texts.summary, photo: null, banner: null,
  findings: Object.entries(EXAMPLE).map(([code, x]) => ({ code, answer: x.answer as 'caution', note_vi: x.note ?? '', note_ko: (EXAMPLE_KO.texts.notes as Record<string, string>)[code] ?? '', cost_min: x.cost_min ?? null, cost_max: x.cost_max ?? null, spot: (({ body4: 'door_fl', body5: 'door_rr' }) as Record<string, 'door_fl' | 'door_rr'>)[code] ?? null, photo: null })),
}
const chosen = async (db: Db = pool): Promise<Example | null> => { const r = exampleSchema.safeParse((await one(`SELECT value FROM settings WHERE key='check_example'`, [], db))?.value); return r.success ? r.data : null }
const example = (list: Checklist, version: number, reviewed: boolean, own: Example | null) => {
  const x = own ?? SAMPLE, at = new Date('2026-12-15T02:00:00Z'), vehicle = { make: x.make, model: x.model, year: x.year, fuel: 'gasoline', mileage: x.mileage }, by = new Map(x.findings.map((f) => [f.code, f]))
  const answers = new Map(itemsFor(list, 'gasoline').map((i) => { const f = by.get(i.code); return [i.code, { answer: f?.answer ?? 'ok', phrases: own ? [] : EXAMPLE[i.code]?.phrases ?? [], note: f?.note_vi ?? '', spots: f?.spot ? [f.spot] : [], cost_min: f?.cost_min ?? null, cost_max: f?.cost_max ?? null } as unknown as AnswerRow] }))
  const photos = x.findings.flatMap((f) => (f.photo ? [{ item: f.code, file_id: f.photo }] : []))
  const content = buildContent({ list, version, reviewed, vehicle, booked: vehicle, odometer: x.mileage, inspectedAt: at, lang: 'vi', answers, photos, summary: x.summary_vi })
  const translation = { lang: 'ko', texts: { summary: x.summary_ko, notes: Object.fromEntries(x.findings.flatMap((f) => (f.note_ko ? [[f.code, f.note_ko]] : []))) } }
  // 영어는 적어 둔 문장에만 있다. 관리자가 고친 글은 원문 그대로 보인다
  const notes = x.findings.flatMap((f) => { const e = inEnglish(f.note_vi); return e ? [[f.code, e]] : [] }), english = { lang: 'en', texts: { summary: inEnglish(x.summary_vi), notes: Object.fromEntries(notes) } }
  const showroom = { spots: Object.fromEntries(x.findings.flatMap((f) => (f.spot ? [[f.code, [f.spot]]] : []))), price: x.price, gear: x.gear, color: x.color, city: 'HCM', photo: x.photo, own: !!own }
  return { example: true, report: { edition: 1, at, reason: '', signed_name: 'Chuyên gia mẫu', signature: 'M20 88C46 14 66 128 97 62S154 22 172 84 229 97 286 48', content, private: {} }, editions: [{ edition: 1, at, reason: '' }], changed: [], translation, translations: [translation, english], showroom }
}

export default async function (app: FastifyInstance) {
  app.get('/api/check/example', async () => {
    const c = must(await one(`SELECT * FROM check_checklists WHERE status='active'`))
    const x = example(checklist.parse(c.content), c.version, !!c.reviewed_by, await chosen())
    return { ...x, showroom: { ...x.showroom, model: viewModel(await matchModel(x.report.content.inspected_vehicle)) } }
  })
  app.get('/api/admin/check/example', async (req) => {
    need(req, ...A)
    const c = must(await one(`SELECT * FROM check_checklists WHERE status='active'`)), own = await chosen(), list = checklist.parse(c.content)
    return { own: !!own, value: own ?? SAMPLE, result: example(list, c.version, false, own).report.content.result, items: itemsFor(list, 'gasoline').map((i) => { const s = list.sections.find((x) => x.items.some((y) => y.code === i.code))!; return { code: i.code, name_ko: i.name_ko, name_vi: i.name_vi, section: s.code, section_ko: s.name_ko, section_vi: s.name_vi, parts: partsOf(i.code, s.code) } }) }
  })
  /** 사진은 새로 올린 것만 붙이고, 더 쓰지 않는 사진은 지운다 */
  app.put('/api/admin/check/example', async (req) => {
    const u = need(req, ...A), x = exampleSchema.parse(req.body), used = [x.photo, x.banner, ...x.findings.map((f) => f.photo)].filter((f): f is string => !!f)
    const old = await tx(async (db) => {
      const m = must(await one('SELECT ev FROM check_models WHERE make=$1 AND model=$2', [x.make, x.model], db), 'model_not_found'); if (m.ev) fail(400, 'example_ev')
      const c = must(await one(`SELECT content FROM check_checklists WHERE status='active'`, [], db)), codes = new Set(itemsFor(checklist.parse(c.content), 'gasoline').map((i) => i.code))
      if (x.findings.some((f) => !codes.has(f.code))) fail(400, 'invalid_input')
      const have = (await q(`SELECT id FROM files WHERE kind='check_3d_image' AND ref_id=$1 FOR UPDATE`, [EXAMPLE_REF], db)).map((f) => f.id as string)
      await attach(db, [...new Set(used.filter((f) => !have.includes(f)))], u.id, 'check_3d_image', EXAMPLE_REF)
      await db.query(`INSERT INTO settings (key,value) VALUES ('check_example',$1) ON CONFLICT (key) DO UPDATE SET value=excluded.value`, [JSON.stringify(x)])
      await audit(db, u.id, 'check_example.update', '', { car: `${x.make} ${x.model}`, findings: x.findings.length }, req.ip)
      return dropFiles(db, have.filter((f) => !used.includes(f)))
    })
    await unlinkAll(old); return { ok: true }
  })
  app.delete('/api/admin/check/example', async (req) => {
    const u = need(req, ...A)
    const old = await tx(async (db) => {
      await db.query(`DELETE FROM settings WHERE key='check_example'`); await audit(db, u.id, 'check_example.reset', '', {}, req.ip)
      return dropFiles(db, (await q(`SELECT id FROM files WHERE kind='check_3d_image' AND ref_id=$1`, [EXAMPLE_REF], db)).map((f) => f.id))
    })
    await unlinkAll(old); return { ok: true }
  })
  app.get('/api/admin/check/checklists', async (req) => {
    need(req, ...A)
    return q('SELECT c.version,c.status,c.reviewed_by,c.reviewed_on::text,c.created_at,c.applied_at,u.name AS author FROM check_checklists c LEFT JOIN users u ON u.id=c.created_by ORDER BY version DESC')
  })
  app.get('/api/admin/check/checklists/:version', async (req) => {
    need(req, ...A)
    return must(await one('SELECT version,status,content,reviewed_by,reviewed_on::text FROM check_checklists WHERE version=$1', [versionOf(req)]))
  })
  // 초안은 하나만 둔다. 이미 있으면 그것을 이어서 고친다
  app.post('/api/admin/check/checklists', async (req) => {
    const u = need(req, ...A)
    return tx(async (db) => {
      await db.query('LOCK TABLE check_checklists IN SHARE ROW EXCLUSIVE MODE')
      const draft = await one(`SELECT version FROM check_checklists WHERE status='draft'`, [], db)
      if (draft) return draft
      const d = must(await one(`INSERT INTO check_checklists (content,created_by) SELECT content,$1 FROM check_checklists WHERE status='active' RETURNING version`, [u.id], db))
      await audit(db, u.id, 'check_checklist.create', String(d.version), {}, req.ip)
      return d
    })
  })
  app.put('/api/admin/check/checklists/:version', async (req) => {
    const u = need(req, ...A)
    const x = z.object({ content: z.unknown(), reviewed_by: text(80), reviewed_on: day.nullable() }).parse(req.body)
    const content = parse(x.content)
    if (!await one(`UPDATE check_checklists SET content=$2,reviewed_by=$3,reviewed_on=$4 WHERE version=$1 AND status='draft' RETURNING version`, [versionOf(req), content, x.reviewed_by, x.reviewed_on])) fail(409, 'invalid_transition')
    await audit(pool, u.id, 'check_checklist.update', String(versionOf(req)), { reviewed_by: x.reviewed_by }, req.ip)
    return { ok: true }
  })
  app.post('/api/admin/check/checklists/:version/apply', async (req) => {
    const u = need(req, ...A)
    await tx(async (db) => {
      const d = must(await one('SELECT * FROM check_checklists WHERE version=$1 FOR UPDATE', [versionOf(req)], db))
      if (d.status !== 'draft') fail(409, 'invalid_transition')
      parse(d.content)
      await db.query(`UPDATE check_checklists SET status='retired' WHERE status='active'`)
      await db.query(`UPDATE check_checklists SET status='active', applied_at=now() WHERE version=$1`, [d.version])
      await audit(db, u.id, 'check_checklist.apply', String(d.version), { reviewed_by: d.reviewed_by }, req.ip)
    })
    return { ok: true }
  })
  app.get('/api/admin/check/storage', async (req) => {
    need(req, ...A)
    const s = must(await one(`SELECT count(*) AS photos, coalesce(sum(size),0)::bigint AS bytes FROM files WHERE kind='check_photo'`))
    const all = must(await one('SELECT coalesce(sum(size),0)::bigint AS all_bytes FROM files'))
    await mkdir(cfg.uploads, { recursive: true })
    const disk = await statfs(cfg.uploads)
    return { ...s, ...all, free: disk.bavail * disk.bsize, total: disk.blocks * disk.bsize }
  })
}
