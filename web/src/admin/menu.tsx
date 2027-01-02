// 관리자 메뉴. PC는 왼쪽 메뉴, 휴대폰은 아래 탭 다섯 개와 전체 메뉴 화면을 쓴다
import { ChevronDown, Menu as MenuI } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { useApi, useApp, type Row } from '../lib.tsx'
import { Lang } from '../ui.tsx'
import { GROUPS, itemsOf, placeOf } from './nav.ts'
import { H } from './ui.tsx'

function useGroups() {
  const { boot, me } = useApp()
  const { pathname } = useLocation()
  // 운영자 지정은 최고 관리자에게만 보인다
  const list = GROUPS.filter((g) => g.k !== 'check' || boot.check?.url).map((g) => ({ ...g, parts: g.parts.map((p) => ({ ...p, items: p.items.filter(([to]) => to !== '/operators' || me!.role === 'super_admin') })) }))
  return { list, now: placeOf(pathname)?.group.k ?? list[0].k }
}
/** 체크에서 처리할 일의 수. 화면을 옮길 때마다 다시 센다 */
function useTodo(on: boolean) {
  const { pathname } = useLocation(), q = useApi<Row>(on ? '/admin/check/todo' : null), seen = useRef(pathname)
  useEffect(() => { if (seen.current !== pathname) { seen.current = pathname; q.reload() } }, [pathname])
  useEffect(() => {
    const f = () => document.visibilityState === 'visible' && q.reload()
    addEventListener('todo', f); document.addEventListener('visibilitychange', f)
    return () => { removeEventListener('todo', f); document.removeEventListener('visibilitychange', f) }
  }, [q.reload])
  return q.data ? Object.values(q.data).reduce((a: number, b) => a + (Number(b) || 0), 0) : 0
}
const Count = ({ n }: { n: number }) => (n ? <em className="acount">{n > 99 ? '99+' : n}</em> : null)
/** PC의 왼쪽 메뉴. 대분류는 한 번에 하나만 펴서 짧게 둔다 */
export function Menu() {
  const { t } = useApp()
  const { list, now } = useGroups()
  const [open, setOpen] = useState(now), todo = useTodo(list.length === GROUPS.length)
  useEffect(() => setOpen(now), [now])
  return <nav className="agroups" aria-label="Menu">{list.map((g) => <div key={g.k} className={'group' + (g.k === now ? ' now' : '') + (open === g.k ? '' : ' shut')}>
    <button type="button" className="ghead" aria-expanded={open === g.k} onClick={() => setOpen(open === g.k ? '' : g.k)}>{t(g.label)}<ChevronDown size={18} aria-hidden /></button>
    <div className="gitems">{g.parts.map((p, i) => <div key={i} className="gpart">{p.label && <h2>{t(p.label)}</h2>}{p.items.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/' || to === '/check'}><I size={18} aria-hidden /><span>{t(k)}</span>{to === '/check' && <Count n={todo} />}</NavLink>)}</div>)}</div></div>)}</nav>
}
/** 휴대폰의 아래 탭. 자주 쓰는 넷과 나머지를 모은 전체 메뉴 */
export function Tabs() {
  const { t } = useApp(), { pathname } = useLocation(), { list } = useGroups(), check = list.length === GROUPS.length, todo = useTodo(check)
  const pick = check ? ['/check', '/check/bookings', '/check/experts', '/check/payouts'] : ['/', '/bookings', '/shops', '/commissions'], items = pick.map((to) => itemsOf(list[0]).find((x) => x[0] === to)!)
  const at = (to: string) => (to === '/' || to === '/check' ? pathname === to : pathname.startsWith(to)), more = !items.some(([to]) => at(to))
  return <nav className="atabs" aria-label="Menu">{items.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/' || to === '/check'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span>{to === '/check' && <Count n={todo} />}</NavLink>)}<NavLink to="/menu" className={more ? 'active' : ''}><MenuI size={23} strokeWidth={1.8} aria-hidden /><span>{t('an.all_menu')}</span></NavLink></nav>
}
/** 휴대폰의 전체 메뉴. 위에서 대분류를 고르면 중분류마다 카드 하나로 나온다 */
export function MenuPage({ out }: { out: ReactNode }) {
  const { t, me } = useApp(), { list } = useGroups(), [open, setOpen] = useState(list[0].k)
  return <><H title={t('an.all_menu')} /><p className="lead">{me!.name}</p>
    <div className="asubs" role="tablist">{list.map((g) => <button key={g.k} type="button" role="tab" aria-selected={open === g.k} onClick={() => setOpen(g.k)}>{t(g.label)}</button>)}</div>
    {list.map((g) => <div key={g.k} className="amenus" hidden={open !== g.k}>{g.parts.map((p, i) => <div key={i} className="amenu">{p.label && <h2>{t(p.label)}</h2>}<div className="agrid">{p.items.map(([to, I, k]) => <NavLink key={to} to={to}><I size={21} aria-hidden /><span>{t(k)}</span></NavLink>)}</div></div>)}</div>)}<div className="amore"><Lang />{out}</div></>
}
