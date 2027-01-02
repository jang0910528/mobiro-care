// 도막 두께 그래프. 전문가가 적은 측정값과 메모에서 µm 값을 읽는다. 어느 값이 어디 것인지 확실하지 않으면 그리지 않는다
import type { ReportItem } from './inspection.ts'

export type Range = [number, number]
export type Paint = { own: Range; others: Range | null; /** 메모가 이 숫자뿐이라 그래프로 다 보인다 */ bare: boolean }
/** 도막을 재는 항목: 보닛, 왼쪽, 오른쪽, 트렁크·루프 */
export const isPaint = (code: string) => /^body[3-6]$/.test(code)
const VALUE = /(\d{2,4})(?:\s*(?:~|–|-|đến|tới|to)\s*(\d{2,4}))?\s*(?:[µμ]m|um\b|micron)/giu
const OTHER = /다른|나머지|주변|khác|còn lại|xung quanh|other|rest|\(/iu
/** 숫자를 뺀 뒤 남아도 새로운 내용이 아닌 말: 자리 이름, 잇는 말 */
const PLACE = /왼쪽|오른쪽|앞문|뒷문|앞|뒤|펜더|보닛|트렁크|루프|지붕|도막|두께|다른|나머지|패널|약|cửa|trước|sau|trái|phải|vè|cốp|nóc|nắp|ca-pô|lớp|độ|dày|sơn|các|tấm|khác|còn lại|khoảng|(?<!\p{L})(?:은|는|이|가|là|và)(?!\p{L})/giu

function read(text: string): { own: Range; others: Range | null } | null {
  const own: Range[] = [], others: Range[] = []
  let from = 0
  for (const m of text.normalize('NFC').matchAll(VALUE)) {
    const a = Number(m[1]), b = Number(m[2] ?? m[1]), v: Range = [Math.min(a, b), Math.max(a, b)]
    ;(OTHER.test(text.normalize('NFC').slice(from, m.index)) ? others : own).push(v); from = m.index + m[0].length
  }
  return own.length === 1 && others.length <= 1 ? { own: own[0]!, others: others[0] ?? null } : null
}
export function paintOf(i: Pick<ReportItem, 'code' | 'note' | 'measure'>): Paint | null {
  if (!isPaint(i.code)) return null
  const only = /^\s*\d{2,4}\s*$/.test(i.measure ?? ''), a = read(only ? i.measure + ' µm' : i.measure ?? ''), b = read(i.note), x = a ?? b
  if (!x) return null
  return { own: x.own, others: x.others, bare: !!b && !i.note.normalize('NFC').replace(VALUE, '').replace(PLACE, '').replace(/[\s\p{P}]/gu, '') }
}
