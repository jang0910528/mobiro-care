import { CalendarCheck, House, Store, UserRound } from 'lucide-react'
import { StrictMode, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { api, AppProvider, BASE, useApp } from '../lib.tsx'
import { Alerts, Auth } from '../shell.tsx'
import '../style.css'
import '../app.css'
import Home from './Home.tsx'
import { Shop, Shops } from './Shops.tsx'
import { Book } from './Book.tsx'
import { Activity, Booking } from './Bookings.tsx'
import { QuoteDetail, QuoteNew } from './Quotes.tsx'
import { Legal, Me, Notices, Support } from './Me.tsx'

const q0 = new URLSearchParams(location.search)
if (q0.get('utm_source') && !sessionStorage.getItem('source')) sessionStorage.setItem('source', q0.get('utm_source')!.slice(0, 60))
if (q0.get('embed') === 'mobiro') sessionStorage.setItem('embed', '1')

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
  const tabs = [['/', House, 'nav.home'], ['/gara', Store, 'nav.shops'], ['/bookings', CalendarCheck, 'nav.activity'], ['/me', UserRound, 'nav.me']] as const
  const focus = /^\/(book|gara)\/./.test(loc.pathname)
  return (
    <div className={'app' + (focus ? ' focus' : '')}>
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
        <Route path="/me" element={<Auth><Me /></Auth>} />
        <Route path="/support" element={<Auth><Support /></Auth>} />
        <Route path="/notifications" element={<Auth><Alerts /></Auth>} />
        <Route path="/notices" element={<Notices />} />
        <Route path="/legal" element={<Legal />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {!focus && <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><BrowserRouter basename={BASE || '/'}><Shell /></BrowserRouter></AppProvider></StrictMode>)
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register(BASE + '/sw.js').catch(() => {})
