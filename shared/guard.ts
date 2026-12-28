// 글이 밖으로 나가기 전에 개인정보를 가리고, AI가 쓴 글의 숫자가 기록과 같은지 본다.
export const HIDDEN = '[***]'
const GAP = '[ \\t\\u00a0.()/–—-]{0,3}', END = '(?![\\p{L}\\d])'
/** 돈의 단위가 뒤에 오면 번호가 아니다 */
const NOT_MONEY = '(?!\\s*(?:₫|(?:đ|đồng|dong|vnđ|vnd|won|usd)(?!\\p{L})|원|동(?!\\p{L})))'
/** 0으로 시작하지만 전화번호가 아닌 것: 날짜, 달과 해, 소수가 이어진 측정값, 0부터의 범위 */
const NOT_ZERO = '(?!\\d{1,2}([./-])\\d{1,2}\\1(?:19|20)\\d{2}(?!\\d)|0[1-9][./-](?:19|20)\\d{2}(?![.-]?\\d)|0\\.\\d{1,3}[ /~–-]+0\\.\\d|0\\s*[~–-]\\s*[1-9]\\d{0,2}(?:[.,]\\d{3})+(?!\\d))'
const PATTERNS = [
  /(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|vn|me|net|kr)\/\S+/giu,
  /[\w.+-]+@[\w-]+\.[\w.]+/gu,
  // 전화번호. 앞에 숫자가 이어지면 큰 금액의 일부다
  new RegExp(`(?<![\\d,]|\\d\\.)\\(?(?:\\+(?!(?!8[24])[1-9]\\d{0,2}(?:[.,]\\d{3})+(?!\\d))\\d{1,3}(?:${GAP}\\d){8,11}|84${GAP}[235789](?:${GAP}\\d){8}|${NOT_ZERO}0(?:${GAP}\\d){8,10})(?!\\d)${NOT_MONEY}`, 'giu'),
  // 번호판: 베트남과 한국. 숫자와 글자를 띄어 쓴 것은 대문자와 다섯 자리일 때만
  new RegExp(`(?<![\\p{L}\\d])\\d{2}[.–-]?(?!mm|cm|km|kg|ml|cc|hp|nm|tr)[A-ZĐ]{1,2}\\d?[ .–-]{0,2}(?:\\d{3}[. ]\\d{2}|\\d{4,5})${END}`, 'giu'),
  new RegExp(`(?<![\\p{L}\\d])\\d{2} [A-ZĐ]{1,2}\\d?[ .–-]{0,2}\\d{3}[. ]?\\d{2}${END}(?!\\s*km)`, 'gu'),
  /(?<![A-Za-z\d])\d{2,3}[가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자허하호배]\s?\d{4}(?!\d)/gu,
  // 차대번호나 엔진번호처럼 글자와 숫자가 섞인 긴 번호
  new RegExp(`(?<![\\p{L}\\d])(?!\\d+(?:vnd|dong|won|usd|km|k|tr)${END})(?=[A-Z\\d]*[A-Z])(?=(?:[A-Z]*\\d){3})[A-Z\\d]{10,20}${END}`, 'giu'),
]
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const CALL = '(?<=(?<!\\p{L})(?:anh|chị|em|ông|bà|cô|chú|bác|khách|chủ xe|mr|ms|mrs)\\.?\\s+)'
/** 아는 말 하나를 찾는 식 */
function find(s: string): string[] {
  // 한글 이름은 뒤에 님이나 조사가 붙는다
  if (/^[가-힣]{2}$/.test(s)) return [`(?<!\\p{L})${s}(?=(?:님|씨|고객|이|가|은|는|의|을|를|께|에게)|(?!\\p{L}))`]
  if (/^[가-힣]{3,}$/.test(s)) return [[...s].join('\\s?')]
  const last = /^[\p{L}\s]+$/u.test(s) ? s.split(/\s+/).at(-1)! : '', call = last.length > 1 && !/[가-힣]/.test(last) ? [`${CALL}${esc(last)}(?!\\p{L})`] : []
  if (s.length < 4) return call
  // 번호는 띄어쓰기와 기호가 달라도 찾는다
  const loose = /\d/.test(s) && /^[\p{L}\d\s.-]+$/u.test(s) && !/\p{L}{3,}\s/u.test(s)
  const body = loose ? [...s.replace(/[^\p{L}\d]/gu, '')].map(esc).join('[\\s.-]*') : esc(s)
  return [`(?<![\\p{L}\\d])${body}(?![A-Za-z\\u00C0-\\u1EF9\\d])`, ...call]
}
/** 개인을 알아볼 수 있는 번호와 known에 적힌 말을 가린다. 흔한 낱말과 같은 짧은 이름은 부르는 말 뒤에서만 가린다 */
export function scrub(text: string, known: (string | null | undefined)[] = []): string {
  let out = text.normalize('NFC')
  for (const k of known) for (const re of find(k?.normalize('NFC').trim() ?? '')) out = out.replace(new RegExp(re, 'giu'), HIDDEN)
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
/** 글이 말하는 등급. 정해진 등급과 다르면 그 글을 쓰지 않는다. 헷갈리면 등급으로 본다 */
const GRADE = /(?<![\p{L}\d])([ABCD])["'”’)]?[\s-]?(?:등급|급|grade)|등급[^\n.!?]{0,20}?(?<![A-Za-z\d])([ABCD])(?![A-Za-z\d]|\s?필러)|(?<!\p{L})(?:xếp loại|xếp hạng|hạng(?! mục)|loại|grade|graded|rated|rating)(?!\p{L})[^\n.!?]{0,20}?(?<![\p{L}\d°]|trụ )([ABCD])(?![\p{L}\d])/giu
export const gradesIn = (text: string): string[] => [...text.normalize('NFC').matchAll(GRADE)].map((m) => (m[1] ?? m[2] ?? m[3]).toUpperCase())
