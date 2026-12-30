// 관리자 메뉴: 모비로 체크, 정비예약, 공통 세 묶음
import { Banknote, CalendarCheck, CalendarDays, ChartColumn, ChevronDown, ClipboardCheck, FileClock, Gauge, Gavel, HandCoins, Image, Languages, ListTodo, ListTree, Map as MapI, Megaphone, MessageSquare, MessagesSquare, Percent, Rotate3d, Settings, SlidersHorizontal, Star, Store, Tags, UserCheck, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { useApp } from '../lib.tsx'

type Item = readonly [string, LucideIcon, string]
const GROUPS: { k: string; label: string; items: Item[] }[] = [
  { k: 'check', label: 'an.g_check', items: [['/check', ListTodo, 'cka.todo'], ['/check/bookings', CalendarCheck, 'cka.bookings'], ['/check/experts', UserCheck, 'cka.experts'], ['/check/payouts', HandCoins, 'cpo.title'], ['/check/reviews', Star, 'ckq.reviews'], ['/check/showrooms', Rotate3d, 'sa.title'], ['/check/checklist', ClipboardCheck, 'ckq.checklist'], ['/check/prices', Tags, 'cka.prices'], ['/check/consults', MessagesSquare, 'csa.title'], ['/check/stats', ChartColumn, 'ckst.title'], ['/check/settings', SlidersHorizontal, 'cka.settings']] },
  { k: 'care', label: 'an.g_care', items: [['/', Gauge, 'an.dashboard'], ['/shops', Store, 'an.shops'], ['/bookings', CalendarDays, 'an.bookings'], ['/requests', Gavel, 'an.requests'], ['/commissions', Banknote, 'an.commissions'], ['/policies', Percent, 'an.policies'], ['/reviews', Star, 'reviews'], ['/banners', Image, 'an.banners'], ['/notices', Megaphone, 'notices'], ['/categories', ListTree, 'an.categories'], ['/settings', Settings, 'an.settings']] },
  { k: 'shared', label: 'an.g_shared', items: [['/users', Users, 'an.users'], ['/inquiries', MessageSquare, 'an.inquiries'], ['/regions', MapI, 'an.regions'], ['/translations', Languages, 'an.translations'], ['/audit', FileClock, 'an.audit']] },
]
function useGroups() {
  const { boot } = useApp()
  const { pathname } = useLocation()
  const list = boot.check?.url ? GROUPS : GROUPS.filter((g) => g.k !== 'check')
  return { list, now: pathname.startsWith('/check') ? 'check' : GROUPS[2].items.some(([to]) => pathname.startsWith(to)) ? 'shared' : 'care' }
}
/** 넓은 화면에서는 접고 펴는 묶음, 휴대전화에서는 지금 묶음의 메뉴만 아래에 붙는다 */
export function Menu() {
  const { t } = useApp()
  const { list, now } = useGroups()
  const [open, setOpen] = useState<string[]>([now])
  useEffect(() => setOpen((o) => (o.includes(now) ? o : [...o, now])), [now])
  return <nav className="agroups" aria-label="Menu">{list.map((g) => <div key={g.k} className={'group' + (g.k === now ? ' now' : '') + (open.includes(g.k) ? '' : ' shut')}>
    <button type="button" className="ghead" aria-expanded={open.includes(g.k)} onClick={() => setOpen((o) => (o.includes(g.k) ? o.filter((k) => k !== g.k) : [...o, g.k]))}>{t(g.label)}<ChevronDown size={18} aria-hidden /></button>
    <div className="gitems">{g.items.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/' || to === '/check'}><I size={19} aria-hidden /><span>{t(k)}</span></NavLink>)}</div></div>)}</nav>
}
/** 휴대전화에서 묶음을 바꾸는 단추. 그 묶음의 첫 화면으로 간다 */
export function GroupSwitch() {
  const { t } = useApp()
  const { list, now } = useGroups()
  return <nav className="gswitch" aria-label={t('an.g_label')}>{list.map((g) => <Link key={g.k} to={g.items[0][0]} aria-current={g.k === now || undefined}>{t(g.label)}</Link>)}</nav>
}
