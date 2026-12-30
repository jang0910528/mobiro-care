import { mkdir, statfs } from 'node:fs/promises'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { checklist, itemsFor, type AnswerRow, type Checklist } from '../../shared/inspection.ts'
import { audit, cfg, fail, must, one, pool, q, tx } from '../core.ts'
import { day, need, text } from '../http.ts'
import { buildContent } from './inspection.ts'

const A = ['admin', 'super_admin']
const FUELS = ['gasoline', 'ev', 'hybrid']
const parse = (x: unknown): Checklist => {
  const r = checklist.safeParse(x)
  return r.success && FUELS.every((f) => itemsFor(r.data, f).length > 0) ? r.data : fail(400, 'checklist_invalid')
}
const versionOf = (req: FastifyRequest) => z.coerce.number().int().parse((req.params as any).version)

/** 예시 리포트와 3D 쇼룸이 함께 쓰는 가상의 차량. 실제 고객의 자료를 쓰지 않는다 */
const LIFT = 'Không có cầu nâng nên chưa xem được gầm xe.'
const EXAMPLE: Record<string, Partial<AnswerRow>> = {
  brake1: { answer: 'caution', phrases: ['p1'], note: 'Gai lốp trước còn 2,5 mm, nên thay cả hai lốp.', cost_min: 1_800_000, cost_max: 2_600_000 },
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
  summary: '엔진과 변속기는 정상 작동하고 사고 흔적은 확인한 범위에서 보이지 않습니다. 앞 타이어 두 개는 교체가 필요하고, 왼쪽 앞문은 재도장되어 있어 판매자에게 사유를 물어보는 것이 좋습니다. 하부는 리프트가 있는 곳에서 한 번 더 확인하세요.',
  notes: { brake1: '앞 타이어 트레드 2.5mm 남음, 두 개 모두 교체 권장', body4: '왼쪽 앞문 230 µm, 다른 패널 110~130 µm', body5: '오른쪽 뒷문에 약 6cm의 가벼운 긁힘', body1: '앞 범퍼 왼쪽 모서리 가벼운 긁힘', body8: '운전자 시야 밖에 약 3mm의 돌 튐 자국', elec5: '시동 끈 상태 12.1V로 조금 낮음', frame5: LIFT_KO, flood9: LIFT_KO, under10: LIFT_KO },
} }
/** 쇼룸에만 쓰는 것: 자세한 자리, 판매 희망가격, 색 */
const EXAMPLE_ROOM = { spots: { body4: ['door_fl'], body5: ['door_rr'] }, price: 385_000_000, gear: 'auto', color: 'white', city: 'HCM' }
const example = (list: Checklist, version: number, reviewed: boolean) => {
  const at = new Date('2026-12-15T02:00:00Z'), vehicle = { make: 'Toyota', model: 'Vios', year: 2022, fuel: 'gasoline', mileage: 58_320 }
  const answers = new Map(itemsFor(list, 'gasoline').map((i) => [i.code, { answer: 'ok', phrases: [], note: '', cost_min: null, cost_max: null, ...EXAMPLE[i.code] } as AnswerRow]))
  const content = buildContent({ list, version, reviewed, vehicle, booked: vehicle, odometer: 58_320, inspectedAt: at, lang: 'vi', answers, photos: [], summary: 'Máy và hộp số hoạt động bình thường, chưa thấy dấu hiệu va chạm ở phần đã kiểm tra. Hai lốp trước cần thay. Cửa trước trái đã sơn lại, nên hỏi rõ người bán. Nên kiểm tra thêm gầm xe ở nơi có cầu nâng.' })
  return { example: true, report: { edition: 1, at, reason: '', signed_name: 'Chuyên gia mẫu', signature: 'M8 40C20 5 30 60 44 28S70 10 78 38 104 44 130 22', content, private: {} }, editions: [{ edition: 1, at, reason: '' }], changed: [], translation: EXAMPLE_KO, showroom: EXAMPLE_ROOM }
}

export default async function (app: FastifyInstance) {
  app.get('/api/check/example', async () => {
    const c = must(await one(`SELECT * FROM check_checklists WHERE status='active'`))
    return example(checklist.parse(c.content), c.version, !!c.reviewed_by)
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
