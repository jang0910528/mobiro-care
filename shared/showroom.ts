// 검수 결과를 3D 차의 부위에 붙이는 규칙. 전문가가 따로 적지 않아도 검수 항목에서 바로 나온다.
import type { Answer, Grade, ReportItem, Weight } from './inspection.ts'

/** 부위의 고유 ID. 3D 모델의 노드 이름과 같다. 왼쪽·오른쪽은 운전석에 앉아 앞을 볼 때 기준 */
export const PARTS = ['hood', 'front_bumper', 'rear_bumper', 'door_fl', 'door_fr', 'door_rl', 'door_rr', 'trunk', 'roof', 'frame', 'windshield', 'glass', 'headlight', 'taillight', 'mirror', 'engine', 'transmission', 'battery', 'tire_fl', 'tire_fr', 'tire_rl', 'tire_rr', 'underbody', 'interior', 'aircon'] as const
export type Part = (typeof PARTS)[number]
/** 여닫을 수 있는 판. 파일에 따로 떨어져 있어야 한다 */
export const OPENABLE = ['hood', 'trunk', 'door_fl', 'door_fr', 'door_rl', 'door_rr'] as const
/** 전문가가 고르는 차 색. 3D 차에 그대로 입힌다 */
export const COLORS = ['white', 'silver', 'gray', 'black', 'red', 'blue', 'brown', 'green', 'gold'] as const
/** 차체 유형. 전용 모델이 없으면 같은 차체의 공통 모델을 쓴다 */
export const BODIES = ['sedan', 'hatch', 'suv', 'mpv', 'pickup', 'coupe'] as const
export const GEARS = ['auto', 'manual'] as const
/** 위험한 순서 */
export const LEVELS = ['danger', 'repair', 'caution', 'unknown', 'ok'] as const
export type Level = (typeof LEVELS)[number]
export const VIEWS = ['all', 'outside', 'inside', 'engine', 'under', 'tires', 'faults'] as const
export type View = (typeof VIEWS)[number]

/** 전문가가 고른 답과 항목의 중요도로만 정한다. 점수와 등급은 건드리지 않는다 */
export const levelOf = (i: { answer: Answer; weight: Weight }): Level | null =>
  i.answer === 'na' ? null : i.answer === 'ok' || i.answer === 'unknown' ? i.answer : i.answer === 'defect' ? (i.weight === 'safety' ? 'danger' : 'repair') : i.weight === 'safety' ? 'repair' : 'caution'

const DOORS: Part[] = ['door_fl', 'door_fr', 'door_rl', 'door_rr'], TIRES: Part[] = ['tire_fl', 'tire_fr', 'tire_rl', 'tire_rr'], FRONT = TIRES.slice(0, 2), REAR = TIRES.slice(2)
/** 묶음의 기본 부위. 서류는 차의 자리가 없다 */
const BASE: Record<string, Part[]> = { doc: [], frame: ['frame'], body: ['frame'], flood: ['interior'], engine: ['engine'], drive: ['transmission'], ev: ['battery'], hybrid: ['battery'], under: ['underbody'], brake: ['underbody'], elec: ['interior'], cabin: ['interior'], road: ['underbody'] }
const AT: Record<string, Part[]> = {
  frame5: ['underbody'], frame10: ['roof'], frame11: ['trunk'], frame13: DOORS, frame14: ['hood'],
  body1: ['front_bumper'], body2: ['rear_bumper'], body3: ['hood'], body4: ['door_fl', 'door_rl'], body5: ['door_fr', 'door_rr'], body6: ['trunk', 'roof'], body8: ['windshield'], body9: ['glass'], body10: ['headlight'], body11: ['taillight'], body12: ['mirror'], body14: ['glass'],
  flood4: ['battery'], flood6: ['trunk'], flood8: ['headlight'], flood9: ['underbody'], flood10: ['frame'],
  engine15: ['underbody'], drive6: ['underbody'], drive7: ['underbody'], drive8: ['underbody'],
  ev4: ['underbody'], ev11: ['frame'], ev12: ['trunk'], ev14: ['engine'], ev15: ['engine'], ev16: ['transmission'], ev17: ['engine'], ev18: ['engine'], ev19: ['engine'], ev20: ['underbody'], ev21: ['engine'], ev23: ['interior'], ev24: ['interior'], ev25: ['interior'],
  under7: TIRES, brake1: FRONT, brake2: REAR, brake3: TIRES, brake4: TIRES, brake5: ['trunk'], brake6: FRONT, brake7: REAR,
  elec5: ['battery'], elec6: ['battery'], elec7: ['headlight'], elec8: ['taillight'], elec9: ['windshield'], elec10: ['front_bumper'], elec11: ['rear_bumper'], elec12: ['windshield'],
  cabin2: ['aircon'], cabin3: ['aircon'], cabin4: ['glass'], cabin5: ['door_fl'], cabin8: ['roof'], cabin9: ['mirror'], road1: ['engine'], road5: ['engine'],
}
export const partsOf = (code: string, section: string): Part[] => AT[code] ?? BASE[section] ?? []
/** 부위가 나온 필수 사진. 그 부위를 누르면 항목의 사진 뒤에 함께 보인다 */
const SEEN: Partial<Record<Part, string[]>> = {
  hood: ['cover', 'front', 'front_right'], front_bumper: ['front', 'cover', 'front_right'], rear_bumper: ['rear', 'rear_left', 'rear_right'], door_fl: ['left'], door_rl: ['left'], door_fr: ['right'], door_rr: ['right'],
  trunk: ['trunk', 'rear'], windshield: ['front'], headlight: ['front'], taillight: ['rear'], glass: ['left', 'right'], mirror: ['left', 'right'], engine: ['engine'], underbody: ['under'], interior: ['seat_front', 'seat_driver', 'seat_passenger', 'seat_rear', 'dash'], aircon: ['dash'],
  tire_fl: ['tire_fl'], tire_fr: ['tire_fr'], tire_rl: ['tire_rl'], tire_rr: ['tire_rr'],
}
export const seenIn = (part: Part, photos: { item: string; file: string }[]) => (SEEN[part] ?? []).flatMap((x) => photos.filter((p) => p.item === x))
/** 메뉴를 고르면 보이는 부위 */
export const VIEW_PARTS: Record<Exclude<View, 'all' | 'faults'>, Part[]> = {
  outside: ['hood', 'front_bumper', 'rear_bumper', ...DOORS, 'trunk', 'roof', 'frame', 'windshield', 'glass', 'headlight', 'taillight', 'mirror'],
  inside: ['interior', 'aircon'], engine: ['engine', 'transmission', 'battery'], under: ['underbody'], tires: TIRES,
}
type Sections = { code: string; items: ReportItem[] }[]
export type Found = { item: ReportItem; section: string; level: Level }
export type Spot = { part: Part; level: Level; items: Found[] }
/** spots는 전문가가 자세한 자리를 고른 항목만 담는다. 없으면 항목이 다루는 부위 모두에 붙인다 */
export function showroomOf(sections: Sections, spots: Record<string, string[]> = {}): Spot[] {
  const by = new Map<Part, Found[]>()
  for (const s of sections) for (const item of s.items) {
    const level = levelOf(item), own = (spots[item.code] ?? []).filter((p): p is Part => (PARTS as readonly string[]).includes(p))
    if (level) for (const p of own.length ? own : partsOf(item.code, s.code)) by.set(p, [...(by.get(p) ?? []), { item, section: s.code, level }])
  }
  const rank = (l: Level) => LEVELS.indexOf(l)
  return PARTS.flatMap((part) => { const items = by.get(part)?.sort((a, b) => rank(a.level) - rank(b.level)); return items ? [{ part, level: items[0]!.level, items }] : [] })
}
export type Tally = Record<Level, number>
export function tally(sections: Sections): Tally {
  const n: Tally = { danger: 0, repair: 0, caution: 0, unknown: 0, ok: 0 }
  for (const i of sections.flatMap((s) => s.items)) { const l = levelOf(i); if (l) n[l]++ }
  return n
}
/** 구매 참고 의견 1~5. 글을 쓰는 AI가 고르지 않고 검수 결과로만 정한다: 1 검토 가능, 2 정비 비용 확인, 3 추가 검수, 4 신중, 5 보류 */
export const adviceOf = (grade: Grade | null, n: Tally): 1 | 2 | 3 | 4 | 5 => (n.danger ? 5 : !grade ? 3 : grade === 'C' || grade === 'D' ? 4 : n.repair ? 2 : n.unknown ? 3 : 1)

/** 파일 속 이름으로 부위를 짐작한다. 흔히 쓰는 영어 이름만 알고, 확신이 없으면 비워 둔다 */
export function guessParts(names: string[]): Partial<Record<Part, string>> {
  const out: Partial<Record<Part, string>> = {}
  for (const raw of names) {
    const s = ' ' + raw.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\d+/g, ' ').trim() + ' ', has = (r: RegExp) => r.test(s)
    const front = has(/ (front|f|fl|fr|lf|rf) /), rear = has(/ (rear|back|rl|rr|lr|bl|br) /), left = has(/ (left|l|fl|rl|lf|lr|bl) /), right = has(/ (right|fr|rr|rf|br) /) || (has(/ r /) && !left)
    const corner = (a: string): Part | null => (front !== rear && left !== right ? `${a}_${front ? 'f' : 'r'}${left ? 'l' : 'r'}` as Part : null)
    const p: Part | null = has(/ (door|doors) /) && !has(/ (handle|glass|window|mirror) /) ? corner('door') : has(/ (wheel|tire|tyre) /) && !has(/ (steering|arch|spare) /) ? corner('tire') : has(/ (hood|bonnet) /) ? 'hood' : has(/ bumper /) && front !== rear ? (front ? 'front_bumper' : 'rear_bumper')
      : has(/ (trunk|boot|tailgate|decklid) /) ? 'trunk' : has(/ (windshield|windscreen) /) && !rear ? 'windshield' : has(/ (headlight|headlights|headlamp|headlamps) /) ? 'headlight' : has(/ (taillight|taillights|tail light|tail lights|taillamp) /) ? 'taillight' : has(/ roof /) && !has(/ (rack|rail) /) ? 'roof' : has(/ engine /) ? 'engine' : has(/ battery /) ? 'battery' : has(/ (underbody|undercarriage|chassis) /) ? 'underbody' : has(/ (interior|dashboard) /) ? 'interior' : null
    if (p && !out[p]) out[p] = raw
  }
  return out
}
