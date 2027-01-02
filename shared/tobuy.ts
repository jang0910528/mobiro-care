// 구매 전 확인 사항. 전문가가 항목에 적은 답에서만 뽑고 새 내용을 지어내지 않는다. 화면과 PDF가 함께 쓴다
import type { ReportItem } from './inspection.ts'
import { nameIn, say, type Lang } from './lang.ts'
import { LEVELS, levelOf } from './showroom.ts'

/** 교체 필요, 정비 필요, 사유 확인, 추가 점검. 이 순서로 보인다 */
export type Act = 'replace' | 'repair' | 'ask' | 'check'
export type Todo = { act: Act; items: ReportItem[] }
/** 판매자만 답할 수 있는 묶음: 서류, 사고 흔적, 침수 흔적 */
const SELLER = ['doc', 'frame', 'flood']
/** 결과만 알 뿐 원인은 더 봐야 아는 것: 시운전 증상, 경고등, 고장 코드 */
const CAUSE = /^(road\d+|elec[1-4]|drive10|ev24|hybrid5)$/
/** 이름이 곧 부품인 항목. 나머지는 '오일 누유', '전압'처럼 증상이나 상태라 그 이름을 교체하라고 하면 말이 되지 않는다 */
const PART = /^(body([12]|8|9|1[0124])|engine1[124]|drive[5678]|ev(11|12|18|20|21)|under[2-7]|brake[124567])$/
const has = (i: ReportItem, ko: RegExp, vi: RegExp) => i.phrases.some((p) => ko.test(p.ko) || vi.test(p.vi))
const replaces = (i: ReportItem) => has(i, /교체 필요/, /cần thay/i)
const painted = (i: ReportItem) => has(i, /재도장|색 차이/, /sơn lại|lệch màu/i)

function actOf(section: string, i: ReportItem): Act | null {
  // 보지 못한 서류는 판매자에게 묻고, 보지 못한 부위는 다시 점검한다
  if (i.answer === 'unknown') return section === 'doc' ? 'ask' : 'check'
  if (i.answer !== 'caution' && i.answer !== 'defect') return null
  if (replaces(i)) return 'replace'
  if (SELLER.includes(section)) return 'ask'
  // 도막 두께는 고른 문구가 없어도 다시 칠한 이유를 묻는다
  if (section === 'body' && (painted(i) || (/^body[3-6]$/.test(i.code) && !i.phrases.length))) return 'ask'
  if (CAUSE.test(i.code)) return 'check'
  const level = levelOf(i)
  if (level === 'danger' || level === 'repair') return 'repair'
  // 가벼운 흠집 같은 주의는 여기 올리지 않는다. 위의 이상·주의 목록에 그대로 있다
  return section !== 'body' && i.weight === 'major' ? 'check' : null
}
const ORDER: Act[][] = [['replace', 'repair'], ['ask'], ['check']]
/** rest는 여기 올리지 않은 가벼운 주의의 수 */
export function toBuy(sections: { code: string; items: ReportItem[] }[]): { list: Todo[]; rest: number } {
  const all: Todo[] = []
  let rest = 0
  for (const s of sections) for (const i of s.items) {
    const act = actOf(s.code, i), acts = [...new Set([act, i.recheck && i.answer !== 'ok' && i.answer !== 'na' ? 'check' as const : null])].filter((a): a is Act => !!a)
    if (!acts.length && i.answer === 'caution') rest++
    for (const a of acts) {
      // 같은 이유로 보지 못한 곳은 한 줄로 묶는다
      const same = i.answer === 'unknown' && i.note ? all.find((t) => t.act === a && t.items[0]!.answer === 'unknown' && t.items[0]!.note === i.note) : undefined
      if (same) same.items.push(i); else all.push({ act: a, items: [i] })
    }
  }
  const rank = (t: Todo) => LEVELS.indexOf(levelOf(t.items[0]!)!)
  return { list: ORDER.flatMap((acts) => all.filter((t) => acts.includes(t.act)).sort((a, b) => rank(a) - rank(b))), rest }
}
/** 한글 받침에 맞춘 을/를 */
const withObject = (s: string) => { const c = s.charCodeAt(s.length - 1) - 0xac00; return s + (c >= 0 && c < 11172 ? (c % 28 ? '을' : '를') : '을(를)') }
/** 문장 가운데에 들어가는 이름. ABS 같은 줄임말은 그대로 둔다 */
const inside = (s: string, lang: Lang) => (lang === 'ko' || /^.\p{Lu}/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1))
export function todoText(x: Todo, lang: Lang, t: (key: string, params?: Record<string, unknown>) => string): string {
  const i = x.items[0]!, name = x.items.map((y) => inside(nameIn(y, lang), lang)).join(', ')
  if (x.act === 'ask' && i.spots?.length && painted(i)) return t('cr.do_ask_at', { at: inside(i.spots.map((p) => t(`sr.p_${p}`)).join(', '), lang), what: inside(i.phrases.map((p) => say(p, lang)).join(', '), lang) })
  if (x.act === 'replace' && !PART.test(i.code)) return t('cr.do_replace_of', { v: name })
  return t(`cr.do_${x.act}`, { v: lang === 'ko' && (x.act === 'replace' || x.act === 'check') ? withObject(name) : name })
}
