import { CalendarCheck, House, UserRound, UsersRound } from 'lucide-react'
import { lazy, StrictMode, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router'
import { api, AppProvider, useApp } from '../lib.tsx'
import { Alerts } from '../shell.tsx'
import '../style.css'
import '../app.css'
import './check.css'
import Home, { Guide, PriceList, Refund } from './Home.tsx'
import { useSeen } from '../inbox.tsx'
import { usePush } from '../push.tsx'
import { Expert, Experts } from './Experts.tsx'
import { Book } from './Book.tsx'
import { Booking, Mine, Reports, SignedOut } from './Bookings.tsx'
import { AppLogin } from './Zalo.tsx'
import { Auth } from './SignIn.tsx'
import { CustomerReport, ExampleReport } from './Report.tsx'
import { Shared } from './Share.tsx'
import { Legal, Me, Support } from '../customer/Me.tsx'
import Reviews from './Reviews.tsx'
import { Safe } from './Safe.tsx'
import { tidyWorker } from './store.ts'
import { dropTrip } from './trip.ts'
import { useVisit } from './visit.ts'
import { PcTop, usePc } from './Pc.tsx'
// 3D 엔진은 무거워서 쇼룸을 열 때만 받는다
const Showroom = lazy(() => import('./showroom/Showroom.tsx'))

const from = new URLSearchParams(location.search)
if (from.get('utm_source') && !sessionStorage.getItem('source')) sessionStorage.setItem('source', from.get('utm_source')!.slice(0, 60))

/** 모비로 앱이 넘긴 일회용 코드로 자동 로그인한다. 코드는 # 뒤에 있어 서버 기록에 남지 않는다. 끝날 때까지 true */
function useMobiroLogin() {
  const { refresh, toast, t } = useApp()
  const nav = useNavigate(), here = useLocation()
  const [code] = useState(() => /^#mobiro_code=(.+)$/.exec(location.hash)?.[1])
  const [busy, setBusy] = useState(!!code), sent = useRef(false)
  useEffect(() => {
    if (!code || sent.current) return
    sent.current = true
    nav(here.pathname + here.search, { replace: true })
    void (async () => {
      try { await api('POST', '/auth/mobiro', { code }) } catch (e) {
        const why = (e as { code: string }).code
        toast(t(why === 'signup_required' ? 'ck.mobiro_new' : 'err.' + why), why !== 'signup_required')
        // 모비로 계정이 이 앱의 회원이 아니면, 전에 쓰던 다른 사람의 로그인을 남겨 두지 않는다
        if (['signup_required', 'account_blocked'].includes(why)) { await api('POST', '/auth/logout').catch(() => {}); nav('/me') }
      }
      await refresh().catch(() => {})
      setBusy(false)
    })()
  }, [code, nav, refresh, t, toast])
  return busy
}
/** 로그인했으면 바로 목록을, 로그아웃 상태면 로그인 안내를 보여 준다 */
function Own({ of, children }: { of: 'mine' | 'reports'; children: ReactNode }) {
  const { me } = useApp()
  const [p] = useSearchParams()
  return me || p.has('login') ? <Auth>{children}</Auth> : <SignedOut of={of} />
}
function Shell() {
  const { t, me } = useApp()
  usePush('customer')
  useSeen('customer', useLocation().pathname)
  useVisit('customer')
  const loc = useLocation()
  const joining = useMobiroLogin(), pc = usePc()
  useEffect(() => { scrollTo(0, 0) }, [loc.pathname])
  // 로그아웃하거나 다른 사람으로 바뀌면 앞사람이 넣던 차와 판매자 정보를 지운다
  const last = useRef(me?.id)
  useEffect(() => { if (last.current && last.current !== me?.id) dropTrip(); last.current = me?.id }, [me?.id])
  const tabs = [['/', House, 'nav.home'], ['/experts', UsersRound, 'ck.nav_experts'], ['/bookings', CalendarCheck, 'ck.mine'], ['/me', UserRound, 'nav.me']] as const
  // 예약을 고르고 적는 동안에는 아래 메뉴 대신 진행 단추만 둔다
  const focus = /^\/(book|experts)\/./.test(loc.pathname)
  if (joining) return <div className="fullpage" role="status"><div className="spinner" /><p>{t('ck.mobiro_login')}</p></div>
  const menu = <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>
  return <div className={'app' + (focus ? ' focus' : '')}>
    {pc && <PcTop>{menu}</PcTop>}
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/guide" element={<Guide />} />
      <Route path="/refund" element={<Refund />} />
      <Route path="/reviews" element={<Reviews />} />
      <Route path="/price" element={<PriceList />} />
      <Route path="/experts" element={<Experts />} />
      <Route path="/experts/:id" element={<Expert />} />
      <Route path="/book/:expert" element={<Book />} />
      <Route path="/bookings" element={<Own of="mine"><Mine /></Own>} />
      <Route path="/reports" element={<Own of="reports"><Reports /></Own>} />
      <Route path="/bookings/:id" element={<Auth><Booking /></Auth>} />
      <Route path="/bookings/:id/showroom" element={<Auth><Suspense fallback={<div className="state" />}><Showroom /></Suspense></Auth>} />
      <Route path="/bookings/:id/report" element={<Auth><CustomerReport /></Auth>} />
      <Route path="/s/:token" element={<Shared />} />
      <Route path="/showroom" element={<Suspense fallback={<div className="state" />}><Showroom /></Suspense>} />
      <Route path="/example" element={<ExampleReport />} />
      <Route path="/me" element={<Auth lang><Me /></Auth>} />
      <Route path="/support" element={<Auth><Support /></Auth>} />
      <Route path="/notifications" element={<Auth><Alerts push="customer" /></Auth>} />
      <Route path="/app-login" element={<AppLogin />} />
      <Route path="/legal" element={<Legal />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    {!pc && !focus && menu}
  </div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><Safe><AppProvider service="check"><BrowserRouter><Shell /></BrowserRouter></AppProvider></Safe></StrictMode>)
tidyWorker()
