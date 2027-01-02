import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { carTitle, acceptBy, canBookToday, canMoveCheck, CHECK_ACTIVE, CHECK_OCCUPYING, crc16, expertShare, payBy, payday, payFor, payState, refundAmount, total, vietQr } from '../shared/check.ts'

const slot = new Date('2027-01-10T03:00:00Z') // 현지 10:00
const dayBefore18 = new Date('2027-01-09T11:00:00Z') // 현지 전날 18:00
const base = { paid: 1_000_000, paidAt: new Date('2027-01-08T00:00:00Z'), slotStart: slot, dayBefore18, by: 'customer' as const, fee: 200_000 }
const at = (s: string, over = {}) => refundAmount({ ...base, now: new Date(s), ...over })

it('검수 시각이 지나면 방금 입금 확인된 예약도 고객 취소로 환불되지 않는다', () => {
  assert.equal(at('2027-01-10T03:20:00Z', { paidAt: new Date('2027-01-10T02:40:00Z') }), 0)
  assert.equal(at('2027-01-10T02:59:00Z', { paidAt: new Date('2027-01-10T02:40:00Z') }), 1_000_000)
})
it('가까운 예약도 입금할 시간이 한 시간은 남는다', () => {
  const near = acceptBy(new Date('2027-01-10T00:00:00Z'), slot) // 3시간 전 신청
  assert.equal(near.toISOString(), '2027-01-10T01:00:00.000Z')
  assert.equal(payBy(near, slot).getTime() - near.getTime(), 3600e3)
})
it('환불 경계', () => {
  assert.equal(at('2027-01-09T10:59:59Z'), 1_000_000)
  assert.equal(at('2027-01-09T11:00:00Z'), 800_000)
  assert.equal(at('2027-01-10T02:59:59Z'), 800_000)
  assert.equal(at('2027-01-10T03:00:00Z'), 0)
  assert.equal(at('2027-01-10T02:00:00Z', { paidAt: new Date('2027-01-10T01:00:00Z') }), 1_000_000)
  assert.equal(at('2027-01-10T04:00:00Z', { by: 'expert' }), 1_000_000)
  assert.equal(at('2027-01-10T01:00:00Z', { fee: 2_000_000 }), 0)
})
it('기한과 금액', () => {
  assert.equal(acceptBy(new Date('2027-01-09T00:00:00Z'), slot).toISOString(), '2027-01-09T02:00:00.000Z')
  assert.equal(payBy(new Date('2027-01-10T00:30:00Z'), slot).toISOString(), '2027-01-10T02:00:00.000Z')
  assert.equal(payBy(new Date('2027-01-09T00:00:00Z'), slot).toISOString(), '2027-01-09T02:00:00.000Z')
  assert.equal(total({ inspection: 900_000, contract: 200_000, travel: 100_000 }), 1_200_000)
  assert.equal(expertShare({ inspection: 900_000, contract: 200_000, travel: 100_000, rate: 25 }), 925_000)
})
it('상태 이동', () => {
  assert.ok(canMoveCheck('accepted', 'confirmed', 'admin'))
  assert.ok(!canMoveCheck('accepted', 'confirmed', 'expert'))
  assert.ok(!canMoveCheck('cancelled', 'confirmed', 'admin'))
  assert.ok(!canMoveCheck('confirmed', 'cancelled', 'system'))
  assert.ok(CHECK_ACTIVE.includes('disputed') && !CHECK_ACTIVE.includes('completed'))
  assert.deepEqual(CHECK_OCCUPYING, ['requested', 'accepted', 'confirmed', 'inspecting'])
})
it('VietQR', () => {
  const s = vietQr({ bin: '970436', account: '0123456789', amount: 1_200_000, memo: 'K-ABCD2345' })
  assert.ok(s.startsWith('00020101021238'))
  assert.ok(s.includes('0010A000000727') && s.includes('0006970436') && s.includes('01100123456789') && s.includes('0208QRIBFTTA'))
  assert.ok(s.includes('5303704') && s.includes('54071200000') && s.includes('5802VN') && s.includes('0810K-ABCD2345'))
  assert.equal(s.slice(-4), crc16(s.slice(0, -4)))
  assert.equal(crc16('123456789'), '29B1') // CRC-16/CCITT-FALSE 표준 확인값
})
it('당일 접수는 현지 8시부터 17시 전까지', () => {
  const at = (t: string) => canBookToday(new Date(`2027-01-10T${t}+07:00`))
  assert.deepEqual([at('07:59:59'), at('08:00:00'), at('16:59:59'), at('17:00:00')], [false, true, true, false])
})
it('전문가 지급액: 기본 몫을 모비로에 남은 돈의 비율대로 나눈다', () => {
  const share = expertShare({ inspection: 900_000, contract: 0, travel: 0, rate: 25 })
  const pay = (kept: number, over: number | null = null) => payFor({ share, total: 900_000, kept, override: over })
  assert.deepEqual([900_000, 600_000, 100_000, 0].map((k) => pay(k)), [675_000, 450_000, 75_000, 0])
  assert.equal(pay(1_000_000), 675_000, '초과 입금은 넣지 않는다')
  assert.equal(pay(-5), 0)
  assert.equal(payFor({ share: 675_000, total: 900_000, kept: 333_333, override: null }), 250_000) // 249.999,75
  assert.equal(pay(600_000, 0), 0)
  assert.equal(pay(600_000, 600_000), 600_000)
  assert.equal(pay(600_000, 900_000), 600_000, '관리자가 정한 금액도 남은 돈을 넘지 않는다')
})
it('정산일: 그날 0시 전에 조건이 된 예약까지', () => {
  // 2027-01-05는 화요일. 현지 0시는 전날 17:00Z
  assert.equal(payday(new Date('2027-01-04T16:59:59Z'), 2), '2027-01-05')
  assert.equal(payday(new Date('2027-01-04T17:00:00Z'), 2), '2027-01-12')
  assert.equal(payday(new Date('2027-01-04T17:00:00Z'), 0), '2027-01-10')
  assert.equal(payday(new Date('2027-01-08T16:00:00Z'), 6), '2027-01-09')
})

it('제조사 이름을 두 번 적지 않는다', () => {
  assert.deepEqual([['Mazda', 'Mazda3'], ['MG', 'MG5'], ['Mazda', 'CX-5'], ['MG', 'ZS']].map(([make, model]) => carTitle({ make, model })), ['Mazda3', 'MG5', 'Mazda CX-5', 'MG ZS'])
})

describe('고객에게 보이는 입금 상태', () => {
  const of = (status: string, paid = 0, x: any = {}) => payState({ status, refund_due: x.due ?? 0, transfer_reported_at: x.told ?? null }, { paid, refunded: x.back ?? 0 })
  it('알린 것만으로는 확인 완료가 되지 않고, 확인한 뒤에는 끝까지 확인 완료다', () => {
    assert.deepEqual([of('requested'), of('accepted'), of('accepted', 0, { told: 1 }), of('accepted', 500)], ['later', 'before', 'checking', 'part'])
    for (const s of ['confirmed', 'inspecting', 'reporting', 'completed', 'disputed']) assert.equal(of(s, 1000), 'done')
  })
  it('취소한 뒤에는 돈이 있었는지에 따라 나뉜다', () => {
    assert.deepEqual([of('cancelled'), of('cancelled', 0, { told: 1 }), of('cancelled', 1000, { due: 1000 }), of('cancelled', 1000, { back: 1000 }), of('cancelled', 200)], ['none', 'checking', 'refund_due', 'refunded', 'done'])
  })
})
