import { ArrowLeft, Bell, CalendarCheck, CarFront, House, Store, UserRound } from 'lucide-react'
import { StrictMode, useEffect, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { api, AppProvider, useApi, useApp, type Row } from '../lib.tsx'
import { Lang, Load, Login, Notifications } from '../ui.tsx'
import '../style.css'
import Home from './Home.tsx'
import { Shop, Shops } from './Shops.tsx'
import { Book } from './Book.tsx'
import { Activity, Booking } from './Bookings.tsx'
import { QuoteDetail, QuoteNew } from './Quotes.tsx'
import { Garage, Vehicle, VehicleEdit } from './Garage.tsx'
import { Legal, Me, Notices, Support } from './Me.tsx'

const q0 = new URLSearchParams(location.search)
if (q0.get('utm_source') && !sessionStorage.getItem('source')) sessionStorage.setItem('source', q0.get('utm_source')!.slice(0, 60))
if (q0.get('embed') === 'mobiro') sessionStorage.setItem('embed', '1')

export function Page({ title, children, back = true, action }: { title: string; children: ReactNode; back?: boolean; action?: ReactNode }) {
  const nav = useNavigate()
  const { t } = useApp()
  const loc = useLocation()
  useEffect(() => { document.title = `${title} | MOBIRO Care` }, [title])
  // 외부에서 바로 들어온 화면은 되돌아갈 기록이 없으므로 홈으로
  return <><header className="bar">{back && <button type="button" className="icon" aria-label={t('back')} onClick={() => (loc.key === 'default' ? nav('/') : nav(-1))}><ArrowLeft size={22} /></button>}<h1>{title}</h1>{action}</header><main>{children}</main></>
}
export function Auth({ children }: { children: ReactNode }) {
  const { me, t } = useApp()
  if (me) return children
  return <Page title={t('login')}><div className="pad narrow"><p className="lead">{t('login.why')}</p><Login legal="/legal" /><Lang /></div></Page>
}
function Alerts() {
  const { t, refresh } = useApp()
  const q = useApi<Row[]>('/notifications')
  useEffect(() => { if (q.data?.some((n) => !n.read_at)) api('POST', '/notifications/read').then(refresh).catch(() => {}) }, [q.data, refresh])
  return <Page title={t('notifications')}><div className="rows"><Load q={q} empty={<p>{t('empty.notifications')}</p>}>{(d) => d.map((n: Row) => n.link ? <Link key={n.id} to={n.link}><Notifications items={[n]} /></Link> : <Notifications key={n.id} items={[n]} />)}</Load></div></Page>
}
function Shell() {
  const { t, boot, toast, refresh } = useApp()
  const loc = useLocation()
  const nav = useNavigate()
  const sso = useRef(false)
  useEffect(() => { scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => {
    // 기존 MOBIRO가 넘긴 일회용 코드(프래그먼트라 서버 로그에 남지 않음)
    const code = /^#mobiro_code=(.+)$/.exec(location.hash)?.[1]
    if (!code || sso.current) return
    sso.current = true
    history.replaceState(null, '', location.pathname + location.search)
    api('POST', '/auth/mobiro', { code }).then(refresh, (e) => { toast(t('err.' + e.code), true); if (e.code === 'signup_required') nav('/me') })
  }, [refresh, toast, t, nav])
  const embed = sessionStorage.getItem('embed') && boot.mobiro.returnUrl
  const tabs = [['/', House, 'nav.home'], ['/gara', Store, 'nav.shops'], ['/bookings', CalendarCheck, 'nav.activity'], ['/garage', CarFront, 'nav.garage'], ['/me', UserRound, 'nav.me']] as const
  return (
    <div className="app">
      {embed && <a className="return" href={boot.mobiro.returnUrl}>{t('back_to_mobiro')}</a>}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/gara" element={<Shops />} />
        <Route path="/gara/:id" element={<Shop />} />
        <Route path="/book/:shop/:product" element={<Auth><Book /></Auth>} />
        <Route path="/bookings" element={<Auth><Activity /></Auth>} />
        <Route path="/bookings/:id" element={<Auth><Booking /></Auth>} />
        <Route path="/quotes/new" element={<Auth><QuoteNew /></Auth>} />
        <Route path="/quotes/:id" element={<Auth><QuoteDetail /></Auth>} />
        <Route path="/garage" element={<Auth><Garage /></Auth>} />
        <Route path="/garage/new" element={<Auth><VehicleEdit /></Auth>} />
        <Route path="/garage/:id" element={<Auth><Vehicle /></Auth>} />
        <Route path="/garage/:id/edit" element={<Auth><VehicleEdit /></Auth>} />
        <Route path="/me" element={<Auth><Me /></Auth>} />
        <Route path="/support" element={<Auth><Support /></Auth>} />
        <Route path="/notifications" element={<Auth><Alerts /></Auth>} />
        <Route path="/notices" element={<Notices />} />
        <Route path="/legal" element={<Legal />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>
    </div>
  )
}
export const BellLink = () => { const { unread, t } = useApp(); return <Link to="/notifications" className="icon bell" aria-label={t('notifications')}><Bell size={22} />{unread > 0 && <i>{unread > 9 ? '9+' : unread}</i>}</Link> }
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><BrowserRouter><Shell /></BrowserRouter></AppProvider></StrictMode>)
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {})
