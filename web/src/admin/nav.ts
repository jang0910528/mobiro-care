// 관리자 메뉴의 분류. 대분류(모비로 체크, 정비예약, 공통) > 중분류 > 화면
import { Banknote, CalendarCheck, CalendarDays, ChartColumn, ChartNoAxesColumn, ClipboardCheck, Contact, FileCheck, FileClock, Gauge, Gavel, Globe, HandCoins, Image, Languages, ListTodo, ListTree, Map as MapI, Megaphone, MessageSquare, MessagesSquare, Percent, Rotate3d, Settings, SlidersHorizontal, Star, Store, Tags, UserCheck, UserCog, Users, type LucideIcon } from 'lucide-react'

export type Item = readonly [string, LucideIcon, string]
/** label이 없는 중분류는 이름 없이 맨 위에 둔다 */
export type Part = { label?: string; items: Item[] }
export type Group = { k: string; label: string; parts: Part[] }
export const GROUPS: Group[] = [
  { k: 'check', label: 'an.g_check', parts: [
    { items: [['/check', ListTodo, 'cka.todo']] },
    { label: 'an.p_web', items: [['/check/visits', Globe, 'vs.title']] },
    { label: 'an.p_bookings', items: [['/check/bookings', CalendarCheck, 'cka.bookings'], ['/check/members', Contact, 'mb.title'], ['/check/consults', MessagesSquare, 'csa.title'], ['/check/reviews', Star, 'ckq.reviews']] },
    { label: 'an.p_experts', items: [['/check/experts', UserCheck, 'cka.experts'], ['/check/performance', ChartNoAxesColumn, 'kp.title']] },
    { label: 'an.p_money', items: [['/check/stats', ChartColumn, 'ckst.title'], ['/check/payouts', HandCoins, 'cpo.title']] },
    { label: 'an.p_service', items: [['/check/checklist', ClipboardCheck, 'ckq.checklist'], ['/check/prices', Tags, 'cka.prices'], ['/check/showrooms', Rotate3d, 'sa.title']] },
    { label: 'an.p_rules', items: [['/check/terms', FileCheck, 'tm.title'], ['/check/settings', SlidersHorizontal, 'cka.settings']] },
  ] },
  { k: 'care', label: 'an.g_care', parts: [
    { items: [['/', Gauge, 'an.dashboard']] },
    { label: 'an.p_care_bookings', items: [['/bookings', CalendarDays, 'an.bookings'], ['/requests', Gavel, 'an.requests'], ['/shops', Store, 'an.shops'], ['/reviews', Star, 'reviews']] },
    { label: 'an.p_fees', items: [['/commissions', Banknote, 'an.commissions'], ['/policies', Percent, 'an.policies']] },
    { label: 'an.p_content', items: [['/banners', Image, 'an.banners'], ['/notices', Megaphone, 'notices'], ['/categories', ListTree, 'an.categories'], ['/settings', Settings, 'an.settings']] },
  ] },
  { k: 'shared', label: 'an.g_shared', parts: [
    { label: 'an.p_people', items: [['/users', Users, 'an.users'], ['/inquiries', MessageSquare, 'an.inquiries'], ['/operators', UserCog, 'op.title']] },
    { label: 'an.p_base', items: [['/regions', MapI, 'an.regions'], ['/translations', Languages, 'an.translations'], ['/audit', FileClock, 'an.audit']] },
  ] },
]
export const itemsOf = (g: Group) => g.parts.flatMap((p) => p.items)
/** 지금 화면의 대분류와 중분류. 주소가 가장 길게 맞는 화면을 고른다 */
export function placeOf(path: string): { group: Group; part: Part } | null {
  let best: { group: Group; part: Part; n: number } | null = null
  for (const group of GROUPS) for (const part of group.parts) for (const [to] of part.items) if ((path === to || (to !== '/' && to !== '/check' && path.startsWith(to + '/'))) && to.length > (best?.n ?? 0)) best = { group, part, n: to.length }
  return best
}
