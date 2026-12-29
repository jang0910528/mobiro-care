// 고객이 보러 갈 차 한 대. 홈, 전문가 찾기, 가격표, 예약이 함께 써서 한 번 넣은 것을 다시 묻지 않는다.
// 판매자 연락처도 있어 창을 닫거나 로그아웃하면 지워지는 sessionStorage를 쓴다
import { isoDay, type Row } from '../lib.tsx'

const KEY = 'check-trip'
const CAR = { year: '', fuel: 'gasoline', mileage: '', listing_url: '', address: '', seller_name: '', seller_phone: '', seller_agreed: false, notes: '', time: '' }
const BLANK = { model: '', region: '', date: '', mode: 'accompany', contract: false, expert: '', key: '', carOf: '', ...CAR }
export function readTrip(): Row {
  let v: Row = {}
  try { v = JSON.parse(sessionStorage.getItem(KEY) ?? '{}') } catch { /* 처음부터 넣으면 된다 */ }
  return { ...BLANK, ...v, ...(v.date && v.date < isoDay() ? { date: '', time: '' } : {}) }
}
/** 넣은 것만 바꾼다. 다른 차를 고르면 앞차의 연식과 판매자 정보를, 날짜를 바꾸면 시간을 비운다. fix는 같은 차의 모델만 바로잡을 때 쓴다 */
export function saveTrip(o: Row, fix = false): Row {
  const was = readTrip(), n: Row = { ...was, ...(o.model && was.carOf && was.carOf !== o.model && !fix ? CAR : {}), ...o }
  if (o.model) n.carOf = o.model
  if ('date' in o && o.date !== was.date && !('time' in o)) n.time = ''
  try { sessionStorage.setItem(KEY, JSON.stringify(n)) } catch { /* 저장하지 못해도 화면은 쓸 수 있다 */ }
  return n
}
export function dropTrip() { try { sessionStorage.removeItem(KEY) } catch { /* 저장한 것이 없다 */ } }
export const WHERE = ['model', 'region', 'date'] as const
/** 찾기 조건만 주소에 넣는다 */
export const tripQuery = (v: Row) => new URLSearchParams(WHERE.filter((k) => v[k]).map((k) => [k, String(v[k])]))
