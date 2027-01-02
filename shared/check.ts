// MOBIRO CHECK 규칙. 서버가 판정하고 화면은 표시용으로만 참조한다.
export type CheckStatus = 'requested' | 'accepted' | 'confirmed' | 'inspecting' | 'reporting' | 'completed' | 'cancelled' | 'no_show' | 'disputed'
/** 전문가의 제조사 목록에 이것만 있으면 전 브랜드를 본다. 나중에 늘어난 제조사도 들어간다 */
export const ALL_BRANDS = '*'
export type CheckActor = 'customer' | 'expert' | 'admin' | 'system'

const T: Record<CheckStatus, Partial<Record<CheckStatus, CheckActor[]>>> = {
  requested: { accepted: ['expert'], cancelled: ['customer', 'expert', 'admin', 'system'] },
  accepted: { confirmed: ['admin'], cancelled: ['customer', 'expert', 'admin', 'system'] },
  confirmed: { inspecting: ['expert'], cancelled: ['customer', 'expert', 'admin'], no_show: ['admin'] },
  inspecting: { reporting: ['expert'], cancelled: ['admin'] },
  reporting: { completed: ['expert'], cancelled: ['admin'] },
  completed: { disputed: ['customer'] },
  disputed: { completed: ['customer', 'admin'], cancelled: ['admin'] },
  cancelled: {},
  no_show: {},
}
export const canMoveCheck = (from: CheckStatus, to: CheckStatus, actor: CheckActor) => !!T[from][to]?.includes(actor)
export const CHECK_ACTIVE: CheckStatus[] = ['requested', 'accepted', 'confirmed', 'inspecting', 'reporting', 'disputed']
/** 전문가의 시간을 차지하는 상태 */
export const CHECK_OCCUPYING: CheckStatus[] = ['requested', 'accepted', 'confirmed', 'inspecting']
/** 문제 제기에서 고객의 확인이나 전문가의 답을 기다리는 날수. 지나면 관리자의 할 일에 올린다 */
export const CONFIRM_DAYS = 3
/** 연락처와 정확한 주소를 상대에게 보여 주는 상태 */
export const CHECK_OPEN_CONTACT: CheckStatus[] = ['confirmed', 'inspecting', 'reporting', 'completed', 'disputed']

const HOUR = 3600e3
export const total = (p: { inspection: number; contract: number; travel: number }) => p.inspection + p.contract + p.travel
/** 전문가 몫: 출장비에는 수수료가 없다 */
export const expertShare = (p: { inspection: number; contract: number; travel: number; rate: number }) => {
  const base = p.inspection + p.contract
  return base - Math.round((base * p.rate) / 100) + p.travel
}
/** 전문가에게 보낼 금액: 기본 몫 × 남은 돈 ÷ 예약 금액. 초과 입금은 넣지 않고, 관리자가 정한 금액도 남은 돈을 넘지 않는다 */
export const payFor = (p: { share: number; total: number; kept: number; override: number | null }): number => {
  const kept = Math.max(0, Math.min(p.kept, p.total))
  return p.override == null ? Math.round((p.share * kept) / p.total) : Math.min(p.override, kept)
}
/** 정산일. 정산일 0시 전에 조건이 된 예약까지 그날 지급한다 */
export const payday = (ready: Date, weekday: number): string => {
  const next = new Date(ready.getTime() + 7 * HOUR + 24 * HOUR) // 베트남은 서머타임이 없다
  return new Date(next.getTime() + ((weekday - next.getUTCDay() + 7) % 7) * 24 * HOUR).toISOString().slice(0, 10)
}
/** 답변 기한은 신청 후 2시간. 가까운 예약은 입금할 시간이 1시간 이상 남도록 앞당긴다 */
export const acceptBy = (created: Date, slotStart: Date) => new Date(Math.min(created.getTime() + 2 * HOUR, slotStart.getTime() - 2 * HOUR))
export const payBy = (accepted: Date, slotStart: Date) => new Date(Math.min(accepted.getTime() + 2 * HOUR, slotStart.getTime() - HOUR))

export function refundAmount(p: { paid: number; paidAt: Date; slotStart: Date; dayBefore18: Date; now: Date; by: CheckActor; fee: number }): number {
  if (p.by !== 'customer') return p.paid
  if (p.now >= p.slotStart) return 0
  return p.now.getTime() - p.paidAt.getTime() <= HOUR || p.now < p.dayBefore18 ? p.paid : Math.max(0, p.paid - p.fee)
}

export function crc16(s: string): string {
  let c = 0xffff
  for (const ch of new TextEncoder().encode(s)) {
    c ^= ch << 8
    for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff
  }
  return c.toString(16).toUpperCase().padStart(4, '0')
}
/** VietQR(NAPAS) 계좌이체 문자열. 이용자가 은행 앱으로 읽으면 금액과 내용이 채워진다. */
export function vietQr(p: { bin: string; account: string; amount: number; memo: string }): string {
  const f = (id: string, v: string) => id + String(v.length).padStart(2, '0') + v
  const s = f('00', '01') + f('01', '12') + f('38', f('00', 'A000000727') + f('01', f('00', p.bin) + f('01', p.account)) + f('02', 'QRIBFTTA'))
    + f('53', '704') + f('54', String(p.amount)) + f('58', 'VN') + f('62', f('08', p.memo)) + '6304'
  return s + crc16(s)
}
export const CHECK_EQUIPMENT = ['paint_gauge', 'scanner', 'battery_tester', 'endoscope', 'thermal_camera', 'tread_gauge', 'brake_fluid_tester', 'coolant_tester', 'portable_lift', 'stethoscope'] as const
/** 전문가로 신청할 수 있는 최소 정비 경력(년). 바꾸면 DB 제약과 shared/i18n의 안내 문구도 함께 바꾼다 */
export const EXPERT_MIN_YEARS = 3
export const CHECK_CLASSES = ['small', 'mid', 'large', 'premium', 'sport'] as const
/** 가격표와 안내에 쓰는 차급 표시. 검수 결과의 A~E 등급과는 다르다 */
export const CLASS_MARK: Record<string, string> = { small: 'A', mid: 'B', large: 'C', premium: 'D', sport: 'E' }
/** 'Mazda Mazda3', 'MG MG5'처럼 제조사가 두 번 나오지 않게 한다 */
export const carTitle = (v: Record<string, any>): string => v.model.toLowerCase().startsWith(v.make.toLowerCase()) ? v.model : `${v.make} ${v.model}`
/** 신청할 때 적은 정보가 실제 차와 다르면 그 정보를, 같거나 적지 않았으면 빈 글을 준다 */
export const bookedCar = (booked: Record<string, any>, seen: Record<string, any>, fuel: (f: string) => string): string =>
  booked.model !== seen.model || (booked.year != null && booked.year !== seen.year) || (booked.fuel && booked.fuel !== seen.fuel)
    ? [[carTitle(booked), booked.year].filter(Boolean).join(' '), booked.fuel && fuel(booked.fuel)].filter(Boolean).join(', ') : ''
export const CHECK_TZ = 'Asia/Ho_Chi_Minh'
/** 검수 1건의 길이, 예약 사이 이동 여유, 예약 가능한 최소 시간(시간 단위) */
export const CHECK_HOURS = 2, CHECK_GAP_HOURS = 1, CHECK_LEAD_HOURS = 3
/** 당일 예약 접수 시간: 현지 08:00 이상 17:00 미만 */
export const canBookToday = (now: Date) => {
  const h = Number(now.toLocaleTimeString('en-GB', { timeZone: CHECK_TZ, hour: '2-digit', hour12: false }).slice(0, 2))
  return h >= 8 && h < 17
}
/** 상담 신청 동의 문구의 판. shared/i18n의 cs.terms_* 를 고치면 함께 바꾼다 */
export const CONSULT_TERMS = '2026-12-draft'
export const CONSULT_KINDS = ['loan', 'insurance'] as const
/** 전문가가 꼭 동의하는 것. 프로필 공개, 예약 고객에게 제공, 정산 정보는 pro_privacy에 들어 있다. pro_pledge는 활동 서약서다 */
export const PRO_DOCS = ['pro_terms', 'pro_privacy', 'pro_pledge'] as const

/** 고객에게 보이는 입금 상태. 확인한 돈은 장부에서만 나오고, 고객이 알린 것만으로는 확인 완료가 되지 않는다 */
export const PAY_STATES = ['later', 'before', 'part', 'checking', 'done', 'refund_due', 'refunded', 'none'] as const
export type PayState = (typeof PAY_STATES)[number]
export type PayRow = { status: string; transfer_reported_at?: unknown; refund_due: number }
export function payState(b: PayRow, m: { paid: number; refunded: number }): PayState {
  if (b.status === 'requested') return 'later'
  const over = ['cancelled', 'no_show'].includes(b.status), net = m.paid - m.refunded
  if (over && b.refund_due > 0) return 'refund_due'
  if ((over || b.status === 'accepted') && b.transfer_reported_at) return 'checking'
  if (b.status === 'accepted') return net > 0 ? 'part' : 'before'
  return !over ? 'done' : m.refunded > 0 ? 'refunded' : net > 0 ? 'done' : 'none'
}
