import { CalendarCheck, House, UserRound, UsersRound } from 'lucide-react'
import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useSearchParams } from 'react-router'
import { AppProvider, useApp } from '../lib.tsx'
import { Alerts, Auth } from '../shell.tsx'
import '../style.css'
import '../app.css'
import './check.css'
import Home, { Guide, PriceList, Refund } from './Home.tsx'
import { Expert, Experts } from './Experts.tsx'
import { Book } from './Book.tsx'
import { Booking, Mine, NoneYet } from './Bookings.tsx'
import { CustomerReport, ExampleReport } from './Report.tsx'
import { Shared } from './Share.tsx'
import { Legal, Me, Support } from '../customer/Me.tsx'
import { Safe } from './Safe.tsx'
import { tidyWorker } from './store.ts'

const from = new URLSearchParams(location.search)
if (from.get('utm_source') && !sessionStorage.getItem('source')) sessionStorage.setItem('source', from.get('utm_source')!.slice(0, 60))

/** 예약 탭은 로그인하지 않아도 열린다. 예약하면서 로그인한 뒤에는 바로 목록이 나온다 */
function MyBookings() {
  const { me } = useApp()
  const [p] = useSearchParams()
  return me || p.has('login') ? <Auth><Mine /></Auth> : <NoneYet />
}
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
      <Route path="/bookings" element={<MyBookings />} />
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
createRoot(document.getElementById('root')!).render(<StrictMode><Safe><AppProvider service="check"><BrowserRouter><Shell /></BrowserRouter></AppProvider></Safe></StrictMode>)
tidyWorker()
