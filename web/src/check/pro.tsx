import { ModeTag } from './Mode.tsx'
import { useVisit } from './visit.ts'
import { FileText, Banknote, Bell, CalendarClock, CalendarDays, ChevronDown, ChevronRight, CircleX, ClipboardList, Globe, House, IdCard, Landmark, ListChecks, LogOut, MapPin, Monitor, Phone, RotateCcw, Search, ShieldCheck, type LucideIcon } from 'lucide-react'
import { StrictMode, useEffect, useLayoutEffect, useRef, useState, type ReactNode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router'
import { api, AppProvider, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { LOCALE } from '../../../shared/lang.ts'
import { Alerts, BellLink, Page } from '../shell.tsx'
import { Legal } from '../customer/Me.tsx'
import { useSeen } from '../inbox.tsx'
import { usePush } from '../push.tsx'
import { Btn, Form, Lang, Load, Sheet } from '../ui.tsx'
import '../style.css'
import '../app.css'
import './check.css'
import { ProfileForm, ScheduleForm } from './Apply.tsx'
import { applying, readDraft, saveDraft, startApply } from './draft.ts'
import { Inspect, LocalJobs, FieldPanel, ProReport, useSync, ReportPreview } from './Inspect.tsx'
import { leaveSafely, tidyWorker } from './store.ts'
import { carName, Left, usePolling } from './Bookings.tsx'
import { Seg } from './parts.tsx'
import { Welcome } from './Welcome.tsx'
import { needPledge, Pledge } from './Pledge.tsx'
import { BANKS } from '../../../shared/banks.ts'
import { BankPage, PayLine, Payouts } from './Payouts.tsx'
import { ApplyForm, Banner, by, JobList, Renew, Who } from './pro-parts.tsx'
import { Badge, DueChip, groupOf, JobCard, Progress, Trail, useLeft, useOff } from './ProCard.tsx'
import { ProHome, ready } from './ProHome.tsx'
import { Safe } from './Safe.tsx'
import { PcSide, usePc } from './Pc.tsx'
const ShowroomPreview = lazy(() => import('./showroom/Showroom.tsx').then((m) => ({ default: m.ShowroomPreview })))

/** 접수된 예약만 본다: 답을 기다리는 신청과 입금 대기. 입금이 확인되면 진행 탭으로 넘어간다 */
function Jobs() {
  const { t, toast } = useApp()
  const list = useApi<Row[]>('/check/pro/bookings')
  usePolling(list.reload)
  const none = list.error?.code === 'no_expert'
  const mine = useApi('/check/pro/profile'), e = mine.data?.expert
  // 승인된 뒤 처음 한 번만 여기서 받는다. 저장하면 사라지고, 고치는 곳은 내 정보다
  if (e?.approved_at && e.status !== 'suspended' && !ready(e, mine.data.regions)) return <Page title={t('cp.jobs_title')} back={false} action={<BellLink />}><div className="next"><b>{t('cp.first_title')}</b><span>{t('cp.first_text')}</span></div>
    <div className="apply"><ScheduleForm prev={{ ...e, regions: mine.data.regions }} save={async (v) => { await api('PUT', '/check/pro/schedule', v); toast(t('cp.first_saved')); mine.reload(); scrollTo(0, 0) }} /></div></Page>
  return <Page title={t('cp.jobs_title')} back={false} action={<BellLink />}>{list.error && !none && <LocalJobs />}
    <Load q={none ? { ...list, data: [], error: undefined } : list}>{(d: Row[]) => <><p className="pfresh"><Bell size={20} aria-hidden /><span>{t('cp.new_count')}</span><b>{d.filter((b) => b.status === 'requested').length}</b></p>
      <JobList d={d} on="new" reload={list.reload} empty={<section className="pempty pcal"><CalendarArt /><b>{t('cp.none_new')}</b><p>{t('cp.none_new_d')}</p><Renew line go={list.reload} label={t('cp.renew_jobs')} /></section>} /></>}</Load></Page>
}
/** 새 예약이 없을 때의 달력 그림. 장식이라 읽지 않는다 */
const CalendarArt = () => <svg className="calart" viewBox="0 0 200 160" aria-hidden>
  <rect x="42" y="30" width="110" height="108" rx="14" fill="#f5f8ff" stroke="#3f63c9" strokeWidth="4" /><path d="M44 58V44a12 12 0 0 1 12-12h82a12 12 0 0 1 12 12v14z" fill="#c9d9ff" /><path d="M42 59h110" stroke="#3f63c9" strokeWidth="3" />
  {[68, 126].map((x) => <rect key={x} x={x - 5} y="19" width="10" height="24" rx="5" fill="#e8efff" stroke="#3f63c9" strokeWidth="3.500" />)}
  {[72, 92, 112].map((y) => [58, 78, 98, 118].map((x) => <rect key={x + '-' + y} x={x} y={y} width="13" height="12" rx="3" fill="#dbe5ff" />))}
  <circle cx="128" cy="112" r="19" fill="#5f86f5" stroke="#fff" strokeWidth="4" /><path d="m119 112 6.500 6.500 12-13" fill="none" stroke="#fff" strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round" />
  <path d="m166 42 5-12M172 52l12-7M174 64h12" stroke="#3f63c9" strokeWidth="3.500" strokeLinecap="round" />
</svg>
/** 전체 이력. 찾던 말과 달은 주소에 남겨 상세에 다녀와도 그대로 있다 */
function History() {
  const { t } = useApp()
  const [sp, setSp] = useSearchParams(), month = sp.get('month') ?? '', find = sp.get('q') ?? '', [word, setWord] = useState(find)
  const put = (k: string, v: string) => setSp((p) => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true })
  useEffect(() => { if (word.trim() === find) return; const id = setTimeout(() => put('q', word.trim()), 350); return () => clearTimeout(id) }, [word])
  const q = useApi(`/check/pro/history?month=${/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ? month : ''}&q=${encodeURIComponent(find.slice(0, 60))}`)
  usePolling(q.reload)
  const clear = () => { setWord(''); setSp({ tab: 'history' }, { replace: true }) }
  const y = new Date(Date.now() + 7 * 3600e3), months = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(y.getUTCFullYear(), y.getUTCMonth() + 1 - i, 1)).toISOString().slice(0, 7))
  return <><div className="hfind"><label><Search size={19} aria-hidden /><input type="search" value={word} maxLength={60} placeholder={t('cp.h_ph')} aria-label={t('search')} onChange={(e) => setWord(e.target.value)} /></label><select value={month} aria-label={t('f.month')} onChange={(e) => put('month', e.target.value)}><option value="">{t('cp.h_all')}</option>{months.map((m) => <option key={m} value={m}>{m.slice(5)}/{m.slice(0, 4)}</option>)}</select></div>
    <Load q={q}>{(d) => d.rows.length ? <div className="hist prows">{d.rows.map((b: Row) => <JobCard key={b.id} b={b} reload={q.reload} />)}{d.more && <p className="note">{t('cp.h_more')}</p>}</div> : <div className="state"><p>{t('cp.h_none')}</p>{(find || month) && <Btn kind="line" onClick={clear}><RotateCcw size={18} aria-hidden />{t('cp.h_clear')}</Btn>}</div>}</Load></>
}
const VIEWS = ['work', 'done', 'off', 'history'] as const
/** 접수가 끝난 예약: 진행, 완료, 취소와 전체 이력 */
function Working() {
  const { t } = useApp()
  const list = useApi<Row[]>('/check/pro/bookings')
  const [sp, setSp] = useSearchParams(), on = VIEWS.find((k) => k === sp.get('tab')) ?? 'work'
  usePolling(list.reload)
  const none = list.error?.code === 'no_expert', all: Row[] | undefined = none ? [] : list.data
  const of = (k: string) => all?.filter((b) => groupOf(b) === k)
  const empty = (k: string) => <p className="state">{t(k)}</p>
  return <Page title={t('cp.work_title')} back={false} action={<BellLink />}><Seg label={t('cp.work_title')} on={on} flip={(k) => setSp(k === 'work' ? {} : { tab: k }, { replace: true })} list={VIEWS.map((k) => k === 'history' ? [k, t('cp.w_history')] as const : [k, t(`cp.b_${k}`), of(k)?.length] as const)} />
    {on === 'history' ? none ? empty('cp.h_none') : <History /> : <>{list.error && !none && <LocalJobs />}<Load q={{ ...list, data: all, error: none ? undefined : list.error }}>{(d: Row[]) => on !== 'work' ? <JobList d={d} on={on} empty={empty(`cp.none_${on}`)} />
      : of('work')?.length ? <div className="wlist">{of('work')!.sort(by('slot_start')).map((b) => <JobCard key={b.id} b={b} />)}</div> : empty('cp.none_work')}</Load></>}</Page>
}
/** 정산 내역: 받을 돈이 어떻게 나왔는지. 이용료는 기본 검수비와 추가 서비스에만 붙는다 */
function Earn({ b, box }: { b: Row; box: boolean }) {
  const { t, money } = useApp()
  const rows: [string, number][] = [['cp.base_fee', b.price_inspection], ...(b.price_contract > 0 ? [['ck.contract', b.price_contract] as [string, number]] : []), ['ck.travel_fee', b.travel_fee]]
  return <><table className="earn"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{t(k)}</th><td>{money(v)}</td></tr>)}<tr><th scope="row">{t('cp.fee')} ({b.commission_rate}%)</th><td>-{money(b.total - b.share)}</td></tr>{!box && <tr className="etotal"><th scope="row">{t('cp.share')}</th><td>{money(b.share)}</td></tr>}</tbody></table>
    {box && <p className="paybox"><span>{t('cp.share')}</span><b>{money(b.share)}</b></p>}<p className="ehint">{t('cp.earn_note')}</p></>
}
const Fold = ({ title, children }: { title: string; children: ReactNode }) => <details className="efold"><summary><b>{title}</b><ChevronDown size={20} aria-hidden /></summary>{children}</details>
function Accept({ b, busy, accept, decline, over }: { b: Row; busy: boolean; accept: () => void; decline: () => void; over: () => void }) {
  const { t, date } = useApp()
  const m = useLeft(b.accept_by, over)
  return <div className="next"><b>{t(m ? 'cp.now_requested' : 'cp.due_over')}</b><span className="duerow"><DueChip m={m} />{date(b.accept_by, { time: true })}</span><div className="two"><Btn busy={busy} disabled={!m} onClick={accept}>{t('cp.accept')}</Btn><Btn kind="line" disabled={!m} onClick={decline}>{t('cp.decline')}</Btn></div></div>
}
function Booking() {
  const { id } = useParams()
  const { t, L, lang, date, toast } = useApp()
  const q = useApi(`/check/pro/bookings/${id}`)
  const [sheet, setSheet] = useState('')
  const { busy, run } = useAction(), offOf = useOff()
  usePolling(q.reload)
  return <Page title={t('ck.booking')}><Load q={q}>{({ booking: b, events, dispute, review, pay }) => {
    const open = b.address != null, end = groupOf(b) === 'off', off = offOf(b)
    return <div className="bdetail">
      <section className="bhead"><div><h2>{carName(b)}</h2><Badge b={b} /></div>
        <p><CalendarDays size={20} strokeWidth={1.8} aria-hidden /><b>{date(b.slot_start, { time: true, long: true })}</b></p><p><MapPin size={20} strokeWidth={1.8} aria-hidden />{L(b, 'region')}</p><p><ShieldCheck size={20} strokeWidth={1.8} aria-hidden /><ModeTag m={b.mode} />{b.contract && t('ck.contract')}</p>
        <small>{t('f.code')} {b.code}</small></section>
      {groupOf(b) === 'work' && <section><Progress b={b} /></section>}
      {end && <div className="offbox"><CircleX size={22} strokeWidth={1.8} aria-hidden /><div><b>{off.title}</b>{off.text && <p>{off.text}</p>}</div></div>}
      {b.status === 'requested' && <Accept b={b} busy={busy} over={q.reload} accept={() => run(() => api('POST', `/check/pro/bookings/${id}/accept`), t('cp.accepted')).then(q.reload)} decline={() => setSheet('decline')} />}
      {['accepted', 'confirmed'].includes(b.status) && <div className={'next' + (b.status === 'accepted' ? ' calm' : '')}><b>{t(`cp.now_${b.status}`)}</b>{b.status === 'accepted' && <span><Left until={b.pay_by} /></span>}</div>}
      <FieldPanel b={b} dispute={dispute} review={review} reload={q.reload} />
      <section><h2>{t('cp.info')}</h2>
        {open ? <><p className="when">{b.address}</p><div className="calls"><a className="btn line" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.lat != null ? `${b.lat},${b.lng}` : `${b.address}, ${b.region_vi}`)}`} target="_blank" rel="noopener"><MapPin size={18} aria-hidden />{t('cp.map')}</a>{b.user_phone && <a className="btn line" href={`tel:${b.user_phone}`}><Phone size={18} aria-hidden />{t('cp.call_customer')}</a>}{b.seller_phone && <a className="btn line" href={`tel:${b.seller_phone}`}><Phone size={18} aria-hidden />{t('cp.call_seller')}</a>}</div></> : ['requested', 'accepted'].includes(b.status) && <p className="note">{t('cp.hidden')}</p>}
        <dl className="info">{([['actor.customer', b.user_name], ['ck.seller', b.seller_name], ['f.fuel', b.vehicle.fuel && t('fuel.' + b.vehicle.fuel)], ['cp.odo', b.vehicle.mileage && `${b.vehicle.mileage.toLocaleString(LOCALE[lang])}km`], ['ck.listing', b.listing_url && <a className="link" href={b.listing_url} target="_blank" rel="noopener noreferrer">{t('open_detail')}</a>], ['ck.ask', b.notes]] as [string, ReactNode][]).filter(([, x]) => x).map(([k, x]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl></section>
      <section className="esum"><h2>{t('cp.earn')}</h2>{end ? <><PayLine pay={pay} off /><Fold title={t('cp.earn_show')}><Earn b={b} box={false} /></Fold></> : <><Earn b={b} box={!pay} />{pay && <PayLine pay={pay} />}</>}</section>
      <section className="efoldcard"><Fold title={`${t('history')} (${events.length})`}><Trail events={events} /></Fold></section>
      {['accepted', 'confirmed'].includes(b.status) && <div className="center"><button type="button" className="link bad-text" onClick={() => setSheet('cancel')}>{t('ck.cancel')}</button></div>}
      {sheet && <Sheet title={t(sheet === 'cancel' ? 'ck.cancel' : 'cp.decline')} onClose={() => setSheet('')}><p>{t(sheet === 'cancel' ? 'cp.cancel_note' : 'cp.decline_note')}</p><Form submit={t(sheet === 'cancel' ? 'ck.cancel_do' : 'cp.decline')} fields={[{ k: 'reason', label: t('f.reason'), type: 'area', req: true }]} onSubmit={async (v) => { await api('POST', `/check/pro/bookings/${id}/${sheet}`, v); setSheet(''); toast(t('ok.saved')); q.reload() }} /></Sheet>}
    </div>
  }}</Load></Page>
}
function Schedule() {
  const { t, me, toast } = useApp()
  const q = useApi('/check/pro/profile')
  return <Page title={t('cp.schedule')}><div className="apply">{q.error?.code === 'no_expert'
    ? <><p className="note">{t('cp.before_schedule')}</p><ScheduleForm prev={readDraft(me!.id).schedule ?? {}} save={async (v) => { saveDraft(me!.id, { schedule: v }); toast(t('cp.kept')) }} /></>
    : <Load q={q}>{(d) => <ScheduleForm prev={{ ...d.expert, regions: d.regions }} save={async (v) => { await api('PUT', '/check/pro/schedule', v); toast(t('ok.saved')) }} />}</Load>}</div></Page>
}
/** 내 정보: 프로필, 활동 지역과 시간, 정산 계좌로 가는 곳 */
function Profile() {
  const { t, me, refresh } = useApp()
  const q = useApi('/check/pro/profile')
  const { busy, run } = useAction()
  const none = q.error?.code === 'no_expert', menu = (list: [string, LucideIcon, string, string, boolean][]) => <nav className="menu icons" aria-label={t('cp.profile')}>{list.map(([to, I, k, sub, ok]) => <Link key={to} to={to}><i><I size={21} aria-hidden /></i><span><b>{t(k)}</b><small className={ok ? 'ok-text' : 'muted'}>{sub}</small></span><ChevronRight size={20} aria-hidden /></Link>)}</nav>
  const d = readDraft(me!.id), kept = (x: unknown, k: string) => t(x ? 'cp.st_done' : k)
  return <><header className="bar"><h1>{t('cp.profile')}</h1><BellLink /></header><main><div className="apply">
    {none ? <>{menu([['/profile/edit', IdCard, 'cp.st_form', t('cp.st_form_d'), false], ['/profile/schedule', CalendarClock, 'cp.st_schedule', kept(d.schedule, 'cp.st_schedule_d'), !!d.schedule], ['/profile/bank', Landmark, 'cp.st_bank', kept(d.bank, 'cp.st_bank_d'), !!d.bank]])}</>
      : <Load q={q}>{({ expert: e, regions, photos }) => { const days = Object.keys(e.hours).length, bank = !e.bank_account ? 'none' : e.bank_confirmed_at ? 'ok' : e.bank_note ? 'rejected' : 'waiting'
        return <><Who e={e} photo={photos.at(-1)?.id} pick={async (photo) => { await api('PUT', '/check/pro/photo', { photo }); q.reload() }} /><Banner e={e} />
          {menu([['/profile/edit', IdCard, 'cp.m_form', t(['needs_info', 'rejected'].includes(e.status) ? 'cp.fix' : 'cp.st_form_d'), false], ['/profile/schedule', CalendarClock, 'cp.st_schedule', regions.length && days ? t('cp.m_regions', { a: regions.length, b: days }) : t('cp.m_unset'), false], ['/profile/bank', Landmark, 'cp.st_bank', bank === 'none' ? t('cp.m_unset') : `${BANKS[e.bank_bin]} ****${e.bank_account.slice(-4)} · ${t(`cp.acct_${bank}`)}`, bank === 'ok']])}</> }}</Load>}</div>
    <div className="apply"><div className="menu icons pset"><div><Globe size={22} aria-hidden /><span><b>{t('cp.lang')}</b></span><Lang /></div><Link to="/legal"><FileText size={22} aria-hidden /><span><b>{t('legal')}</b></span><ChevronRight size={20} aria-hidden /></Link><a href="/"><Monitor size={22} aria-hidden /><span><b>{t('cp.to_customer')}</b></span><ChevronRight size={20} aria-hidden /></a>
      <button type="button" className="out" disabled={busy} onClick={() => leaveSafely(t).then((ok) => ok && run(async () => { await api('POST', '/auth/logout'); await refresh() }))}><LogOut size={22} aria-hidden /><span><b>{t('logout')}</b></span><ChevronRight size={20} aria-hidden /></button></div></div></main></>
}
/** 신청서와 프로필 고치기 */
function EditProfile() {
  const { t, refresh, toast } = useApp()
  const q = useApi('/check/pro/profile')
  const apply = q.error?.code === 'no_expert' || ['needs_info', 'rejected'].includes(q.data?.expert.status)
  return <Page title={t(apply ? 'cp.apply_title' : 'cp.m_form')}>{apply ? <ApplyForm q={q} /> : <Load q={q}>{({ expert: e, certs, docs, photos }) => <><Banner e={e} /><div className="apply"><p className="note">{t('cp.review_note')}</p>
    <ProfileForm key={e.id} apply={false} had={docs} hadCerts={certs} prev={{ ...e, photo: photos.at(-1)?.id ?? '' }} done={() => { toast(t('ok.saved')); q.reload(); refresh() }} /></div></>}</Load>}</Page>
}
/** 새 화면은 맨 위에서, 뒤로 돌아온 화면은 보던 자리에서 시작한다. 목록은 돌아온 뒤에 다시 받으므로 길이가 찰 때까지 기다린다 */
function useScroll() {
  const { key, pathname } = useLocation(), how = useNavigationType(), kept = useRef(new Map<string, number>()), was = useRef('')
  useLayoutEffect(() => {
    const same = was.current === pathname
    was.current = pathname
    const y = how === 'POP' ? kept.current.get(key) ?? scrollY : same ? scrollY : 0, end = Date.now() + 4000
    let id = 0, busy = true
    const stop = () => { busy = false; cancelAnimationFrame(id) }
    const go = () => { if (!busy) return; if (Math.abs(scrollY - y) > 1) scrollTo(0, y); if (Math.abs(scrollY - y) > 1 && Date.now() < end) id = requestAnimationFrame(go); else busy = false }
    const save = () => { if (!busy) kept.current.set(key, scrollY) }
    kept.current.set(key, y); go()
    addEventListener('scroll', save, { passive: true })
    for (const e of ['wheel', 'touchstart', 'keydown']) addEventListener(e, stop, { passive: true })
    return () => { stop(); removeEventListener('scroll', save); for (const e of ['wheel', 'touchstart', 'keydown']) removeEventListener(e, stop) }
  }, [key])
}
function Shell() {
  const { t, me, expert } = useApp()
  usePush('expert')
  useSeen('expert', useLocation().pathname)
  useVisit('expert')
  const go = useNavigate(), [chose, setChose] = useState(false)
  const loc = useLocation(), pc = usePc()
  useScroll()
  useSync()
  useEffect(() => { if (!me) setChose(false) }, [me])
  // 전문가로 등록되지 않은 사람에게는 신규 신청을 고르기 전까지 어느 주소에서나 첫 화면을 보인다
  if (!me || (expert === null && !chose && !applying(me.id))) return <div className="app pro flat"><Welcome start={() => { startApply(); setChose(true); go('/apply', { replace: true }) }} /></div>
  if (needPledge(expert, loc.pathname)) return <div className="app pro flat"><Pledge /></div>
  const tabs = [['/', House, 'nav.home'], ['/bookings', ClipboardList, 'cp.jobs'], ['/working', ListChecks, 'cp.tab_work'], ['/payouts', Banknote, 'cpo.title'], ['/profile', IdCard, 'cp.profile']] as const
  const menu = !loc.pathname.startsWith('/inspect/') && <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>
  return <div className={'app pro' + (/^\/inspect\/|\/report$/.test(loc.pathname) ? '' : ' flat')}>{pc && menu && <PcSide>{menu}</PcSide>}<Routes>
    <Route path="/" element={<ProHome />} />
    <Route path="/apply" element={expert && !['needs_info', 'rejected'].includes(expert.status) ? <Navigate to="/" replace /> : <ProHome />} />
    <Route path="/bookings" element={<Jobs />} />
    <Route path="/bookings/:id" element={<Booking />} />
    <Route path="/bookings/:id/report" element={<ProReport />} />
    <Route path="/inspect/:id/preview/showroom" element={<Suspense fallback={<div className="state" />}><ShowroomPreview /></Suspense>} />
    <Route path="/inspect/:id/preview/report" element={<ReportPreview />} />
    <Route path="/inspect/:id/:part?" element={<Inspect />} />
    <Route path="/working" element={<Working />} />
    <Route path="/schedule" element={<Navigate to="/profile/schedule" replace />} />
    <Route path="/payouts" element={<Payouts />} />
    <Route path="/profile" element={<Profile />} />
    <Route path="/profile/edit" element={<EditProfile />} />
    <Route path="/profile/schedule" element={<Schedule />} />
    <Route path="/profile/bank" element={<BankPage />} />
    <Route path="/legal" element={<Legal pro />} />
    <Route path="/notifications" element={<Alerts push="expert" />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>{!pc && menu}</div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><Safe><AppProvider service="check" offline><BrowserRouter basename="/expert"><Shell /></BrowserRouter></AppProvider></Safe></StrictMode>)
tidyWorker()
