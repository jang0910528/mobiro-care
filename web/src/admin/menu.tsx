// 관리자 메뉴: 모비로 체크, 정비예약, 공통 세 묶음. PC는 왼쪽 메뉴, 휴대폰은 아래 탭 다섯 개와 전체 메뉴 화면을 쓴다
import { Banknote, CalendarCheck, CalendarDays, ChartColumn, FileCheck, ChevronDown, ChevronRight, CircleDollarSign, ClipboardCheck, FileClock, Gauge, Gavel, HandCoins, Image, Languages, ListTodo, ListTree, Map as MapI, Megaphone, Menu as MenuI, MessageSquare, MessagesSquare, Percent, Rotate3d, Settings, SlidersHorizontal, Star, Store, Tags, UserCheck, UserCog, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { useApi, useApp, type Row } from '../lib.tsx'
import { Lang } from '../ui.tsx'
import { H } from './ui.tsx'

type Item = readonly [string, LucideIcon, string]
const GROUPS: { k: string; label: string; items: Item[] }[] = [
  { k: 'check', label: 'an.g_check', items: [['/check', ListTodo, 'cka.todo'], ['/check/bookings', CalendarCheck, 'cka.bookings'], ['/check/experts', UserCheck, 'cka.experts'], ['/check/sales', CircleDollarSign, 'cks.title'], ['/check/payouts', HandCoins, 'cpo.title'], ['/check/reviews', Star, 'ckq.reviews'], ['/check/showrooms', Rotate3d, 'sa.title'], ['/check/checklist', ClipboardCheck, 'ckq.checklist'], ['/check/prices', Tags, 'cka.prices'], ['/check/consults', MessagesSquare, 'csa.title'], ['/check/stats', ChartColumn, 'ckst.title'], ['/check/terms', FileCheck, 'tm.title'], ['/check/settings', SlidersHorizontal, 'cka.settings']] },
  { k: 'care', label: 'an.g_care', items: [['/', Gauge, 'an.dashboard'], ['/shops', Store, 'an.shops'], ['/bookings', CalendarDays, 'an.bookings'], ['/requests', Gavel, 'an.requests'], ['/commissions', Banknote, 'an.commissions'], ['/policies', Percent, 'an.policies'], ['/reviews', Star, 'reviews'], ['/banners', Image, 'an.banners'], ['/notices', Megaphone, 'notices'], ['/categories', ListTree, 'an.categories'], ['/settings', Settings, 'an.settings']] },
  { k: 'shared', label: 'an.g_shared', items: [['/users', Users, 'an.users'], ['/operators', UserCog, 'op.title'], ['/inquiries', MessageSquare, 'an.inquiries'], ['/regions', MapI, 'an.regions'], ['/translations', Languages, 'an.translations'], ['/audit', FileClock, 'an.audit']] },
]
function useGroups() {
  const { boot, me } = useApp()
  const { pathname } = useLocation()
  // 운영자 지정은 최고 관리자에게만 보인다
  const list = GROUPS.filter((g) => g.k !== 'check' || boot.check?.url).map((g) => ({ ...g, items: g.items.filter(([to]) => to !== '/operators' || me!.role === 'super_admin') }))
  return { list, now: /^\/(check|alerts)/.test(pathname) ? 'check' : GROUPS[2].items.some(([to]) => pathname.startsWith(to)) ? 'shared' : 'care' }
}
/** 체크에서 처리할 일의 수. 화면을 옮길 때마다 다시 센다 */
function useTodo(on: boolean) {
  const { pathname } = useLocation(), q = useApi<Row>(on ? '/admin/check/todo' : null), seen = useRef(pathname)
  useEffect(() => { if (seen.current !== pathname) { seen.current = pathname; q.reload() } }, [pathname])
  return q.data ? Object.values(q.data).reduce((a: number, b) => a + (Number(b) || 0), 0) : 0
}
const Count = ({ n }: { n: number }) => (n ? <em className="acount">{n > 99 ? '99+' : n}</em> : null)
/** PC의 왼쪽 메뉴 */
export function Menu() {
  const { t } = useApp()
  const { list, now } = useGroups()
  const [open, setOpen] = useState<string[]>([now]), todo = useTodo(list.length === GROUPS.length)
  useEffect(() => setOpen((o) => (o.includes(now) ? o : [...o, now])), [now])
  return <nav className="agroups" aria-label="Menu">{list.map((g) => <div key={g.k} className={'group' + (g.k === now ? ' now' : '') + (open.includes(g.k) ? '' : ' shut')}>
    <button type="button" className="ghead" aria-expanded={open.includes(g.k)} onClick={() => setOpen((o) => (o.includes(g.k) ? o.filter((k) => k !== g.k) : [...o, g.k]))}>{t(g.label)}<ChevronDown size={18} aria-hidden /></button>
    <div className="gitems">{g.items.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/' || to === '/check'}><I size={19} aria-hidden /><span>{t(k)}</span>{to === '/check' && <Count n={todo} />}</NavLink>)}</div></div>)}</nav>
}
/** 휴대폰의 아래 탭. 자주 쓰는 넷과 나머지를 모은 전체 메뉴 */
export function Tabs() {
  const { t } = useApp(), { pathname } = useLocation(), { list } = useGroups(), check = list.length === GROUPS.length, todo = useTodo(check)
  const pick = check ? ['/check', '/check/bookings', '/check/experts', '/check/payouts'] : ['/', '/bookings', '/shops', '/commissions'], items = pick.map((to) => list[0].items.find((x) => x[0] === to)!)
  const at = (to: string) => (to === '/' || to === '/check' ? pathname === to : pathname.startsWith(to)), more = !items.some(([to]) => at(to))
  return <nav className="atabs" aria-label="Menu">{items.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/' || to === '/check'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span>{to === '/check' && <Count n={todo} />}</NavLink>)}<NavLink to="/menu" className={more ? 'active' : ''}><MenuI size={23} strokeWidth={1.8} aria-hidden /><span>{t('an.all_menu')}</span></NavLink></nav>
}
export function MenuPage({ out }: { out: ReactNode }) {
  const { t, me } = useApp(), { list } = useGroups()
  return <><H title={t('an.all_menu')} /><p className="lead">{me!.name}</p>{list.map((g) => <section key={g.k} className="amenu"><h2>{t(g.label)}</h2><nav>{g.items.map(([to, I, k]) => <NavLink key={to} to={to}><I size={21} aria-hidden /><span>{t(k)}</span><ChevronRight size={18} aria-hidden /></NavLink>)}</nav></section>)}<div className="amore"><Lang />{out}</div></>
}
