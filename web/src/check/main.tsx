import { CalendarCheck, House, UserRound, UsersRound } from 'lucide-react'
import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router'
import { AppProvider, useApp } from '../lib.tsx'
import { Alerts, Auth } from '../shell.tsx'
import '../style.css'
import '../app.css'
import './check.css'
import Home, { Guide, PriceList, Refund } from './Home.tsx'
import { Expert, Experts } from './Experts.tsx'
import { Book } from './Book.tsx'
import { Booking, Mine } from './Bookings.tsx'
import { CustomerReport, ExampleReport } from './Report.tsx'
import { Shared } from './Share.tsx'
import { Legal, Me, Support } from '../customer/Me.tsx'

const from = new URLSearchParams(location.search)
if (from.get('utm_source') && !sessionStorage.getItem('source')) sessionStorage.setItem('source', from.get('utm_source')!.slice(0, 60))

function Shell() {
  const { t } = useApp()
  const loc = useLocation()
  useEffect(() => { scrollTo(0, 0) }, [loc.pathname])
  const tabs = [['/', House, 'nav.home'], ['/experts', UsersRound, 'ck.nav_experts'], ['/bookings', CalendarCheck, 'ck.mine'], ['/me', UserRound, 'nav.me']] as const
  // 예약을 고르고 적는 동안에는 아래 메뉴 대신 진행 단추만 둔다
  const focus = /^\/(book|experts)\/./.test(loc.pathname)
  return <div className={'app' + (focus ? ' focus' : '')}>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/guide" element={<Guide />} />
      <Route path="/refund" element={<Refund />} />
      <Route path="/price" element={<PriceList />} />
      <Route path="/experts" element={<Experts />} />
      <Route path="/experts/:id" element={<Expert />} />
      <Route path="/book/:expert" element={<Book />} />
      <Route path="/bookings" element={<Auth><Mine /></Auth>} />
      <Route path="/bookings/:id" element={<Auth><Booking /></Auth>} />
      <Route path="/bookings/:id/report" element={<Auth><CustomerReport /></Auth>} />
      <Route path="/s/:token" element={<Shared />} />
      <Route path="/example" element={<ExampleReport />} />
      <Route path="/me" element={<Auth><Me /></Auth>} />
      <Route path="/support" element={<Auth><Support /></Auth>} />
      <Route path="/notifications" element={<Auth><Alerts /></Auth>} />
      <Route path="/legal" element={<Legal />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    {!focus && <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>}
  </div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider service="check"><BrowserRouter><Shell /></BrowserRouter></AppProvider></StrictMode>)
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/check-sw.js').catch(() => {})
