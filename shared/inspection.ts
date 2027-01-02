// 검수 규칙. 서버가 판정하고 화면은 미리 보기에 같은 함수를 쓴다.
import { z } from 'zod'

export const WEIGHTS = ['normal', 'major', 'safety'] as const
export const ANSWERS = ['ok', 'caution', 'defect', 'unknown', 'na'] as const
/** 비율 막대에 놓는 순서 */
export const SHARES = ['ok', 'defect', 'caution', 'unknown', 'na'] as const
export type Weight = (typeof WEIGHTS)[number]
export type Answer = (typeof ANSWERS)[number]
export type Grade = 'A' | 'B' | 'C' | 'D'
/** 촬영 가이드의 순서. 앞의 여덟은 차를 한 바퀴 도는 방향이고, cover(좌측 전면)가 리포트의 대표 사진이다 */
export const SHOTS = [
  { code: 'outside', shots: ['front', 'cover', 'left', 'rear_left', 'rear', 'rear_right', 'right', 'front_right'] }, { code: 'inside', shots: ['seat_driver', 'seat_passenger', 'seat_rear', 'dash'] },
  { code: 'open', shots: ['engine', 'trunk'] }, { code: 'tires', shots: ['tire_fl', 'tire_fr', 'tire_rl', 'tire_rr'] }, { code: 'number', shots: ['vin'] },
] as const
export type Shot = (typeof SHOTS)[number]['shots'][number]
/** 꼭 찍거나, 찍지 못한 이유를 적어야 하는 곳 */
export const BASE_PHOTOS: readonly Shot[] = SHOTS.flatMap((s) => s.shots)
/** 찍을 수 있을 때만 찍는 곳 */
export const MORE_PHOTOS = ['under'] as const
/** 8방향이 생기기 전에 시작한 검수(guide 1)는 처음의 10곳으로 끝낸다 */
const FIRST_PHOTOS = ['cover', 'front', 'rear', 'left', 'right', 'seat_front', 'seat_rear', 'engine', 'dash', 'vin'] as const
export const GUIDE = 2
export const shotsFor = (guide: number | undefined): readonly string[] => (guide === GUIDE ? BASE_PHOTOS : FIRST_PHOTOS)
export const ALL_PHOTOS: readonly string[] = [...BASE_PHOTOS, 'seat_front', ...MORE_PHOTOS]
/** 번호판이나 차대번호가 찍히는 자리. 공유하지 않고, 탈퇴하면 지운다 */
export const PLATE_PHOTOS: readonly string[] = ['cover', 'front', 'front_right', 'rear', 'rear_left', 'rear_right', 'trunk', 'vin']
export const SKIPS = ['no_access', 'refused', 'locked', 'too_dark', 'no_part'] as const
export const PHOTOS_PER_ITEM = 6
export const PHOTOS_PER_JOB = 100
/** 현장 사진의 긴 쪽(픽셀). 확대해도 흠집이 보이게 다른 사진(1600)보다 크게 둔다 */
export const PHOTO_SIZE = 2048
export const REVIEW_PHOTOS = 5
/** 관리자가 올리는 후기를 받은 곳 */
export const REVIEW_SOURCES = ['zalo', 'phone', 'meet', 'facebook', 'etc'] as const
export const REVIEW_KEYWORDS = ['kind', 'detailed', 'thorough'] as const
export const RULES = 1
export const START_BEFORE = 3600e3

const s = (max: number) => z.string().trim().min(1).max(max)
const code = z.string().regex(/^[a-z][a-z0-9_]{0,30}$/)
export const checklist = z.object({
  sections: z.array(z.object({
    code, power: z.enum(['all', 'combustion', 'ev', 'hybrid']), name_ko: s(60), name_vi: s(80),
    phrases: z.array(z.object({ code, ko: s(60), vi: s(80) })).max(20),
    items: z.array(z.object({ code, weight: z.enum(WEIGHTS), na: z.boolean(), name_ko: s(80), name_vi: s(120), how_ko: s(200), how_vi: s(240) })).max(40),
  })).min(1).max(20),
}).refine((c) => { const i = c.sections.flatMap((x) => x.items.map((y) => y.code)); return new Set(i).size === i.length && new Set(c.sections.map((x) => x.code)).size === c.sections.length && c.sections.every((x) => new Set(x.phrases.map((p) => p.code)).size === x.phrases.length) })
export type Checklist = z.infer<typeof checklist>
export type Section = Checklist['sections'][number]
export type Item = Section['items'][number] & { section: string }
export type AnswerRow = { answer: Answer | null; phrases: string[]; note: string; cost_min: number | null; cost_max: number | null; spots?: string[]; measure?: string; recheck?: boolean }

/** 연료를 아직 모르면(null) 엔진 차의 항목을 보인다 */
export const sectionsFor = (c: Checklist, fuel: string | null): Section[] =>
  c.sections.filter((x) => x.power === 'all' || (x.power === 'combustion' ? fuel !== 'ev' : x.power === fuel))
export const itemsFor = (c: Checklist, fuel: string | null): Item[] => sectionsFor(c, fuel).flatMap((x) => x.items.map((i) => ({ ...i, section: x.code })))

/** 문구와 수리비는 주의·이상에만 붙는다. 다른 답으로 고치면 남아 있어도 쓰지 않는다 */
export const hasDefect = (a: { answer: Answer | null }): boolean => a.answer === 'caution' || a.answer === 'defect'
/** 답에 빠진 것. 비어 있으면 완성된 답이다 */
export function problems(item: Pick<Item, 'na'>, a: AnswerRow | undefined, photos: number): string[] {
  if (!a?.answer || (a.answer === 'na' && !item.na)) return ['unanswered']
  const out: string[] = []
  if (hasDefect(a) && !a.phrases.length && !a.note.trim()) out.push('note')
  if (a.answer === 'defect' && !photos) out.push('photo')
  if (a.answer === 'unknown' && !a.note.trim()) out.push('reason')
  if (hasDefect(a) && a.cost_max != null && (a.cost_min ?? 0) > a.cost_max) out.push('cost')
  return out
}

// 소수 계산을 피하려고 점수를 10배한 정수로 뺀다
const DEFECT: Record<Weight, number> = { normal: 10, major: 30, safety: 100 }
const CAUTION: Record<Weight, number> = { normal: 4, major: 12, safety: 40 }
export type Counts = Record<Answer, number>
export type Result = { score: number; grade: Grade | null; caps: string[]; counts: Counts }
export function grade(rows: { weight: Weight; answer: Answer }[]): Result {
  const counts: Counts = { ok: 0, caution: 0, defect: 0, unknown: 0, na: 0 }
  let left = 1000
  for (const r of rows) {
    counts[r.answer]++
    if (r.answer === 'defect') left -= DEFECT[r.weight]
    if (r.answer === 'caution') left -= CAUTION[r.weight]
  }
  left = Math.max(0, left)
  const score = left / 10
  const n = (w: Weight, a: Answer) => rows.filter((r) => r.weight === w && r.answer === a).length
  const by: Grade = left >= 900 ? 'A' : left >= 750 ? 'B' : left >= 550 ? 'C' : 'D'
  const limits: [Grade, string, boolean][] = [
    ['D', 'safety_defects', n('safety', 'defect') >= 2], ['C', 'safety_defect', n('safety', 'defect') === 1], ['C', 'major_defects', n('major', 'defect') >= 5],
    ['B', 'major_defect', n('major', 'defect') >= 1 && n('major', 'defect') < 5], ['B', 'safety_unknown', n('safety', 'unknown') >= 1],
  ]
  const hit = limits.filter(([, , on]) => on)
  const final = hit.reduce<Grade>((g, [cap]) => (cap > g ? cap : g), by)
  const caps = final === by ? [] : hit.filter(([cap]) => cap === final).map(([, why]) => why)
  return { score, grade: counts.unknown * 5 > rows.length - counts.na ? null : final, caps, counts }
}

export type ReportItem = { code: string; weight: Weight; name_ko: string; name_vi: string; answer: Answer; phrases: { ko: string; vi: string }[]; note: string; cost_min: number | null; cost_max: number | null; photos: string[]; spots?: string[]; measure?: string; recheck?: boolean }
/** 적은 수리비의 범위. 한쪽만 적었으면 같은 값으로 본다 */
export const costOf = (i: Pick<ReportItem, 'cost_min' | 'cost_max'>): [number, number] | null => { const a = i.cost_min ?? i.cost_max, b = i.cost_max ?? i.cost_min; return a == null || b == null ? null : [a, b] }
/** 리포트를 읽는 순서로 나눈 것. 화면, PDF, AI 초안이 같은 기준을 쓴다 */
export function digest(sections: { code: string; items: ReportItem[] }[]) {
  const all = sections.flatMap((s) => s.items), priced = all.filter((i) => costOf(i))
  const trace = (code: string) => {
    const s = sections.find((x) => x.code === code)
    return s ? { found: s.items.filter((i) => hasDefect(i)).length, miss: s.items.filter((i) => i.answer === 'unknown').length } : null
  }
  const minor = all.filter((i) => i.answer === 'caution' || (i.answer === 'defect' && i.weight === 'normal'))
  const must = all.filter((i) => i.answer === 'defect' && i.weight !== 'normal').sort((a, b) => Number(b.weight === 'safety') - Number(a.weight === 'safety'))
  return {
    // 고객이 읽는 순서: 안전·중요 이상, 그 밖의 이상, 주의
    issues: [...must, ...minor.filter((i) => i.answer === 'defect'), ...minor.filter((i) => i.answer === 'caution')],
    all, must, minor, unknown: all.filter((i) => i.answer === 'unknown'), unpriced: all.filter((i) => i.answer === 'defect' && !costOf(i)).length,
    cost: priced.length ? priced.reduce<[number, number]>(([a, b], i) => { const c = costOf(i)!; return [a + c[0], b + c[1]] }, [0, 0]) : null,
    traces: { frame: trace('frame'), flood: trace('flood') },
  }
}
