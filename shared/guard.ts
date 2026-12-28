// 글이 밖으로 나가기 전에 개인정보를 가리고, AI가 쓴 글의 숫자가 기록과 같은지 본다.
export const HIDDEN = '[***]'
const PATTERNS = [
  /(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|vn|me|net|kr)\/\S+/giu,
  /[\w.+-]+@[\w-]+\.[\w.]+/gu,
  // 전화번호. 금액은 0으로 시작하지 않고, 84로 시작하는 금액에는 점이 있다
  /(?<![\d.,])(?:\+\d{1,3}(?:[\s.()-]*\d){8,11}|84\d{9}|0(?:[\s.-]?\d){8,10})(?![\d])/gu,
  // 번호판: 베트남과 한국
  /(?<![\p{L}\d])\d{2}(?!mm|cm|km|kg|ml|cc|hp|nm)[A-ZĐ]{1,2}\d?[\s.-]?(?:\d{3}[.\s]\d{2}|\d{4,5})(?![\p{L}\d])/giu,
  /(?<![\p{L}\d])\d{2,3}[가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자허하호배]\s?\d{4}(?!\d)/gu,
  // 차대번호나 엔진번호처럼 글자와 숫자가 섞인 긴 번호
  /(?<![\p{L}\d])(?=[A-Z\d]*[A-Z])(?=(?:[A-Z]*\d){3})[A-Z\d]{10,20}(?![\p{L}\d])/giu,
]
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** 개인을 알아볼 수 있는 번호와 known에 적힌 말을 가린다 */
export function scrub(text: string, known: (string | null | undefined)[] = []): string {
  let out = text.normalize('NFC')
  for (const k of known) {
    const s = k?.normalize('NFC').trim() ?? ''
    if (s.length < 4) continue
    // 번호는 띄어쓰기와 기호가 달라도 찾는다
    const loose = /\d/.test(s) && /^[\p{L}\d\s.-]+$/u.test(s) && !/\p{L}{3,}\s/u.test(s)
    const body = loose ? [...s.replace(/[^\p{L}\d]/gu, '')].map(esc).join('[\\s.-]*') : esc(s)
    out = out.replace(new RegExp(`(?<![\\p{L}\\d])${body}(?![\\p{L}\\d])`, 'giu'), HIDDEN)
  }
  for (const p of PATTERNS) out = out.replace(p, HIDDEN)
  return out
}

const UNIT: Record<string, number> = { triệu: 1e6, tr: 1e6, nghìn: 1e3, ngàn: 1e3, k: 1e3, tỷ: 1e9, tỉ: 1e9, 천만: 1e7, 백만: 1e6, 만: 1e4, 억: 1e8, 천: 1e3 }
const NUMBER = /([1-9]\d{0,2}(?:[.,]\d{3})+(?![\d])|\d+(?:[.,]\d+)?)\s*((?:triệu|tr|nghìn|ngàn|k|tỷ|tỉ)(?!\p{L})|천만|백만|만|억|천)?/giu
/** 글에 나온 숫자의 값. 3,5 triệu와 350만은 같은 값이다 */
export function numbers(text: string): Set<number> {
  const out = new Set<number>()
  for (const [, n, unit] of text.normalize('NFC').matchAll(NUMBER)) {
    const plain = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/.test(n) ? Number(n.replace(/[.,]/g, '')) : Number(n.replace(',', '.'))
    out.add(Math.round(plain * (UNIT[unit?.toLowerCase()] ?? 1) * 1e4) / 1e4)
  }
  return out
}
export const within = (text: string, source: Set<number>): boolean => [...numbers(text)].every((n) => source.has(n))
export const sameNumbers = (a: string, b: string): boolean => { const x = numbers(a), y = numbers(b); return x.size === y.size && [...x].every((n) => y.has(n)) }
/** 글이 말하는 등급. 정해진 등급과 다르면 그 글을 쓰지 않는다 */
export const gradesIn = (text: string): string[] => [...text.normalize('NFC').matchAll(/(?<![\p{L}\d])([ABCD])\s?등급|등급\s*[:은는이]?\s*([ABCD])(?!\p{L})|(?:xếp loại|xếp hạng|hạng|loại)\s*:?\s*([ABCD])(?![\p{L}\d])/giu)].map((m) => (m[1] ?? m[2] ?? m[3]).toUpperCase())
