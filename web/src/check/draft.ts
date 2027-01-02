// 신청서를 내기 전에 적은 내용. 아직 서버에 전문가 기록이 없으므로 이 창에만 두고, 메뉴를 오가도 남게 한다.
// 계좌번호도 있어 창을 닫거나 로그아웃하면 지워지는 sessionStorage를 쓴다
import type { Row } from '../lib.tsx'

export type Draft = { form?: Row; schedule?: { hours: Row; closed_dates: string[]; regions: { region_id: number; travel_fee: number }[] }; bank?: { bin: string; account: string; holder: string } }
const key = (user: string) => 'pro-apply:' + user, START = 'pro-apply:start'
/** 첫 화면에서 신규 신청을 골랐는지. 로그아웃하면 dropDraft가 함께 지운다 */
export function startApply() { try { sessionStorage.setItem(START, '{}') } catch { /* 다시 고르면 된다 */ } }
export function applying(user: string) { try { return !!sessionStorage.getItem(START) || hasDraft(user) } catch { return false } }
export function readDraft(user: string): Draft { try { return JSON.parse(sessionStorage.getItem(key(user)) ?? '{}') } catch { return {} } }
export function saveDraft(user: string, d: Draft) { try { sessionStorage.setItem(key(user), JSON.stringify({ ...readDraft(user), ...d })) } catch { /* 저장 공간을 못 쓰면 이 화면에서만 남는다 */ } }
/** 실제로 적은 것이 있는지. 양식을 열기만 해도 빈 값이 저장되므로 값을 본다 */
export function hasDraft(user: string) { const d = readDraft(user); return !!d.schedule || !!d.bank || Object.values(d.form ?? {}).some((x) => (Array.isArray(x) ? x.length : x)) }
/** 사람을 주지 않으면 이 창에 남은 신청서를 모두 지운다(로그아웃) */
export function dropDraft(user?: string) { try { for (const k of user ? [key(user)] : Object.keys(sessionStorage).filter((k) => k.startsWith(key('')))) sessionStorage.removeItem(k) } catch { /* 위와 같다 */ } }
