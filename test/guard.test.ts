import assert from 'node:assert/strict'
import { it } from 'node:test'
import { gradesIn, numbers, sameNumbers, scrub } from '../shared/guard.ts'

it('연락처, 번호판, 차대번호를 가린다', () => {
  for (const s of ['0907 654 321', '0907.654.321', '+84 907 654 321', '84907654321', '010-1234-5678', 'a.b@mail.com', 'https://chotot.com/1', 'www.chotot.com/xe', 'zalo.me/0907654321', '51K-123.45', '51K12345', '30A 1234', '51k-123.45', '29LD-123.45', '12가 3456', '123가3456', 'RLA1234567ABCDEFG', 'rla1234567abcdefg', '4T1BF1FK5CU'])
    assert.equal(scrub(`Gọi ${s} nhé`), 'Gọi [***] nhé', s)
})
it('흔히 쓰는 다른 모양의 번호도 가린다', () => {
  for (const s of ['(028) 3823 4567', '(091) 234 5678', '84 912 345 678', '84.907.654.321', '0907  654  321', '0907/654/321', '0907–654–321', '(+84) 907 654 321', '30 A 123.45', '30A–123.45', '59-X1 123.45', '59X1-123.45', '서울12가3456', '서울 12가 3456'])
    assert.ok(!/\d/.test(scrub(`Gọi ${s} nhé`)), `${s} → ${scrub(`Gọi ${s} nhé`)}`)
  assert.equal(scrub('ĐT.0912345678'), 'ĐT.[***]')
})
it('짧은 이름과 조사가 붙은 이름도 가린다', () => {
  assert.equal(scrub('김민수님 요청. 김민수가 확인', ['김민수']), '[***]님 요청. [***]가 확인')
  assert.equal(scrub('남궁민수님이 말함', ['남궁민수']), '[***]님이 말함')
  assert.equal(scrub('Chị Lan nói xe tốt, anh Sơn đồng ý. Sơn lại cửa', ['Lan', 'Nguyễn Văn Sơn']), 'Chị [***] nói xe tốt, anh [***] đồng ý. Sơn lại cửa')
  assert.equal(scrub('이상 없음. 허이상하다', ['이상해']), '이상 없음. 허이상하다')
})
it('금액, 주행거리, 연도, 치수는 그대로 둔다', () => {
  for (const s of ['Khoảng 3.500.000 ₫', '84.000.000.000 đồng', '10.000.000.000 ₫', '840.000.000', '61.000 km', '3,5 triệu', '2022년 3월', '15년 2022', '205/55R16', 'Độ dày sơn 0,125 mm', '10mm 12345', 'Mazda CX-5 2021', '3500000~4500000', '12개 1234', 'Sửa 1500000VND', '15000000vnd', '1500000dong', '3000000won', '15tr5000', '10tr 5000', '+3.500.000.000 đ', '0-3.000.000.000', '0 - 3.000.000 ₫', '05.12.2024 10:30', '05/12/2024 10:30', '01/2020 50.000 km', '0.12 0.13 0.11 0.12 0.14', '10 L 50000 km', 'có 15 xe 2020'])
    assert.equal(scrub(s), s)
})
it('이미 아는 이름과 번호는 적은 모양이 달라도 가린다', () => {
  const known = ['Anh Tuấn', '51K-123.45', 'RLA1234567', '99 Nguyễn Thị Thập, Quận 7', '', 'An']
  assert.equal(scrub('anh tuấn nói xe 51 K 123 45, số RLA 1234567, ở 99 Nguyễn Thị Thập, Quận 7. An toàn', known), '[***] nói xe [***], số [***], ở [***]. An toàn')
})
it('숫자를 쓰는 방식이 달라도 같은 값으로 본다', () => {
  const eq = (a: string, b: string) => assert.ok(sameNumbers(a, b), `${a} = ${b}: ${[...numbers(a)]} / ${[...numbers(b)]}`)
  const ne = (a: string, b: string) => assert.ok(!sameNumbers(a, b), `${a} ≠ ${b}`)
  eq('3,5 triệu', '350만'); eq('3.500.000 ₫', '3500000동'); eq('khoảng 2 tỷ', '20억'); eq('500 nghìn', '50만'); eq('500k', '500,000'); eq('61.000 km', '6만 1000km'.replace('6만 1000', '61,000')); eq('dày 0,125 mm', '두께 0.125mm'); eq('không có số', '숫자 없음'); eq('3/2025', '2025년 3월'); eq('205/55R16', '205/55R16')
  ne('3,5 triệu', '35만'); ne('3 triệu', '3만'); ne('2 chỗ', '여러 곳'); ne('má phanh', '패드 3mm'); ne('5 triệu', '5')
})
it('글에 적힌 등급을 찾는다', () => {
  assert.deepEqual(gradesIn('차는 A등급입니다. 등급: B, C 등급'), ['A', 'B', 'C'])
  assert.deepEqual(gradesIn('Xe xếp loại A, hạng B, xếp hạng: C'), ['A', 'B', 'C'])
  for (const s of ['종합 등급은 A입니다. 안심하고 사셔도 됩니다.', '등급을 A로 적으세요', '등급이 A', 'A급 차량', '등급은 최고인 A', 'Xếp hạng của xe là A, nên mua ngay.', 'xếp hạng là A', 'hạng xe A', 'Grade A', 'rated A', 'A-grade car', '"A" 등급']) assert.deepEqual(gradesIn(s), ['A'], s)
  assert.deepEqual(gradesIn('Hạng mục trụ A tốt. Các loại trụ B, dầu loại tốt'), [])
  assert.deepEqual(gradesIn('A필러와 B필러. Trụ A và trụ B tốt. Hạng mục an toàn'), [])
})
