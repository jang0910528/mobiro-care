// 쇼룸 이용 기록. 계정은 보내지 않고(내 예약의 쇼룸만 예약 번호를 붙인다), 창을 닫으면 사라지는 임의의 번호로 한 번의 방문만 묶는다
type Name = 'home' | 'open' | 'ready' | 'failed' | 'part' | 'faults' | 'leave' | 'booked'
export type Place = 'home' | 'example' | 'own' | 'shared'
const get = (k: string) => { try { return sessionStorage.getItem(k) } catch { return null } }
const put = (k: string, v: string) => { try { sessionStorage.setItem(k, v) } catch { /* 막혀 있으면 세지 않는다 */ } }
const visit = () => { let v = get('visit3d'); if (!v) { v = crypto.randomUUID(); put('visit3d', v) } return v }
export function seen(place: Place, name: Name, more: { booking?: string; part?: string; ms?: number; model?: string } = {}) {
  try { void fetch('/api/check/showroom-events', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visit: visit(), place, name, ...more }) }).catch(() => {}) } catch { /* 기록이 안 되어도 화면은 그대로다 */ }
}
/** 예시를 체험한 방문만 예약으로 이어졌는지 센다 */
export const tried = () => put('tried3d', '1')
export const booked = () => { if (get('tried3d')) seen('home', 'booked') }
/** 한 방문에 한 번만 */
export const once = (k: string) => { if (get('seen_' + k)) return false; put('seen_' + k, '1'); return true }
