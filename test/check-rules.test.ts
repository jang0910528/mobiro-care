import assert from 'node:assert/strict'
import { it } from 'node:test'
import { acceptBy, canBookToday, canMoveCheck, CHECK_ACTIVE, CHECK_OCCUPYING, crc16, expertShare, payBy, refundAmount, total, vietQr } from '../shared/check.ts'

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
