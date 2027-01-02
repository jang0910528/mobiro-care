import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { paintOf } from '../shared/paint.ts'

const p = (note: string, measure = '', code = 'body4') => paintOf({ code, note, measure })
describe('도막 두께 그래프', () => {
  it('적은 글에서 잰 곳과 다른 패널을 가려 읽는다', () => {
    const want = { own: [230, 230], others: [110, 130], bare: true }
    for (const s of ['Cửa trước trái dày 230 µm, các tấm khác 110 đến 130 µm.', '왼쪽 앞문 230 µm, 다른 패널 110~130 µm', '230μm (110-130 um)']) assert.deepEqual(p(s), want, s)
    assert.deepEqual(p('', '230 µm, 다른 패널 110~130 µm'), { ...want, bare: false }); assert.deepEqual(p('', '180'), { own: [180, 180], others: null, bare: false })
    assert.deepEqual(p('다른 패널 120 µm', '240 µm'), { own: [240, 240], others: null, bare: false }, '메모만으로는 어느 값인지 알 수 없으면 비교하지 않는다')
  })
  it('숫자 말고 다른 내용이 있으면 메모를 숨기지 않는다', () => assert.equal(p('왼쪽 앞문 230 µm, 다른 패널 110~130 µm, 문 아래쪽 퍼티 흔적')!.bare, false))
  it('확실하지 않으면 그리지 않는다', () => {
    for (const s of ['', '두꺼움', '앞문 230 µm, 뒷문 210 µm', '다른 패널 110 µm', '230']) assert.equal(p(s), null, s)
    assert.equal(p('230 µm', '', 'brake1'), null)
  })
})
