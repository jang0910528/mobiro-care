import { Banknote, Bell, CalendarClock, Check, ChevronRight, CircleAlert, ClipboardList, Globe, House, IdCard, Landmark, ListChecks, LogOut, MapPin, Monitor, Phone, type LucideIcon } from 'lucide-react'
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, AppProvider, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Alerts, BellLink, Page } from '../shell.tsx'
import { Btn, Form, Lang, Load, Sheet, Status, Timeline } from '../ui.tsx'
import '../style.css'
import '../app.css'
import './check.css'
import { ProfileForm, ScheduleForm } from './Apply.tsx'
import { applying, readDraft, saveDraft, startApply } from './draft.ts'
import { Inspect, LocalJobs, FieldPanel, ProReport, useSync } from './Inspect.tsx'
import { leaveSafely, tidyWorker } from './store.ts'
import { carName, Left, usePolling } from './Bookings.tsx'
import { Face } from './Experts.tsx'
import { Seg } from './parts.tsx'
import { Welcome } from './Welcome.tsx'
import { BANKS } from '../../../shared/banks.ts'
import { BankPage, PayLine, Payouts } from './Payouts.tsx'
import { ApplyForm, Banner, by, groupOf, JobList, Renew, Todo, todoOf, urgent, Who } from './pro-parts.tsx'
import { ProHome } from './ProHome.tsx'
import { Safe } from './Safe.tsx'

/** 접수된 예약만 본다: 답을 기다리는 신청과 입금 대기. 입금이 확인되면 진행 탭으로 넘어간다 */
function Jobs() {
  const { t } = useApp()
  const list = useApi<Row[]>('/check/pro/bookings')
  usePolling(list.reload)
  const none = list.error?.code === 'no_expert'
  return <Page title={t('cp.jobs_title')} back={false} action={<BellLink />}>{list.error && !none && <LocalJobs />}
    <Load q={none ? { ...list, data: [], error: undefined } : list}>{(d: Row[]) => <><p className="pfresh"><Bell size={20} aria-hidden /><span>{t('cp.new_count')}</span><b>{d.filter((b) => b.status === 'requested').length}</b></p>
      <JobList d={d} on="new" empty={<section className="pempty pcal"><CalendarArt /><b>{t('cp.none_new')}</b><p>{t('cp.none_new_d')}</p><Renew line go={list.reload} label={t('cp.renew_jobs')} /></section>} /></>}</Load></Page>
}
/** 새 예약이 없을 때의 달력 그림. 장식이라 읽지 않는다 */
const CalendarArt = () => <svg className="calart" viewBox="0 0 200 160" aria-hidden>
  <rect x="42" y="30" width="110" height="108" rx="14" fill="#f5f8ff" stroke="#3f63c9" strokeWidth="4" /><path d="M44 58V44a12 12 0 0 1 12-12h82a12 12 0 0 1 12 12v14z" fill="#c9d9ff" /><path d="M42 59h110" stroke="#3f63c9" strokeWidth="3" />
  {[68, 126].map((x) => <rect key={x} x={x - 5} y="19" width="10" height="24" rx="5" fill="#e8efff" stroke="#3f63c9" strokeWidth="3.500" />)}
  {[72, 92, 112].map((y) => [58, 78, 98, 118].map((x) => <rect key={x + '-' + y} x={x} y={y} width="13" height="12" rx="3" fill="#dbe5ff" />))}
  <circle cx="128" cy="112" r="19" fill="#5f86f5" stroke="#fff" strokeWidth="4" /><path d="m119 112 6.500 6.500 12-13" fill="none" stroke="#fff" strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round" />
  <path d="m166 42 5-12M172 52l12-7M174 64h12" stroke="#3f63c9" strokeWidth="3.500" strokeLinecap="round" />
</svg>
const STEPS = ['confirmed', 'inspecting', 'reporting', 'completed']
/** 진행 중인 예약 한 건: 어디까지 왔고 지금 무엇을 해야 하는지 */
function WorkCard({ b }: { b: Row }) {
  const { t, L, date } = useApp()
  // done: 마친 단계 수. 확정은 이미 된 일이고, 문제 제기와 보완은 네 단계를 모두 지난 뒤에 온다
  const todo = todoOf(b), done = urgent(todo) || b.status === 'disputed' ? 4 : b.status === 'confirmed' ? 1 : STEPS.indexOf(b.status), now = done === 4 ? 3 : Math.max(STEPS.indexOf(b.status), 0)
  return <Link className="wcard" to={`/bookings/${b.id}`}><span className="split"><Status s={b.status} ns="cst" /><span className="small muted">{b.code}</span></span>
    <b>{carName(b)}</b><span className="small muted">{date(b.slot_start, { time: true })} · {L(b, 'region')}</span>
    <span className="prog">{STEPS.map((s, i) => <i key={s} className={(i < done ? 'past' : '') + (i === now ? ' now' : '')} aria-current={i === now ? 'step' : undefined}><em aria-hidden>{i < done && <Check size={14} strokeWidth={3.500} />}</em>{t(`cp.p_${s}`)}</i>)}</span>
    {(urgent(todo) || todo === 'reporting') && <span className={'wnote' + (urgent(todo) ? ' hot' : '')}><CircleAlert size={19} aria-hidden />{t(`cp.do_${todo}`, { at: b.report_due ? date(b.report_due, { time: true }) : '' })}</span>}
    {todo && <Todo todo={todo} />}</Link>
}
function History() {
  const { t, L, date } = useApp()
  const [month, setMonth] = useState(''), [word, setWord] = useState(''), [find, setFind] = useState('')
  useEffect(() => { const id = setTimeout(() => setFind(word.trim()), 350); return () => clearTimeout(id) }, [word])
  const q = useApi(`/check/pro/history?month=${month}&q=${encodeURIComponent(find)}`)
  const y = new Date(Date.now() + 7 * 3600e3), months = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(y.getUTCFullYear(), y.getUTCMonth() + 1 - i, 1)).toISOString().slice(0, 7))
  return <><div className="hfind"><input type="search" value={word} maxLength={60} placeholder={t('cp.h_ph')} aria-label={t('search')} onChange={(e) => setWord(e.target.value)} /><select value={month} aria-label={t('f.month')} onChange={(e) => setMonth(e.target.value)}><option value="">{t('cp.h_all')}</option>{months.map((m) => <option key={m} value={m}>{m.slice(5)}/{m.slice(0, 4)}</option>)}</select></div>
    <Load q={q}>{(d) => d.rows.length ? <div className="hist">{d.rows.map((b: Row) => <details key={b.id}><summary><span><b>{carName(b)}</b><small className="muted">{date(b.slot_start, { time: true })}, {L(b, 'region')}</small><small className="muted">{b.code}, {b.user_name}</small></span><Status s={b.status} ns="cst" /></summary><Timeline events={b.events} ns="cst" /><Link className="link" to={`/bookings/${b.id}`}>{t('open_detail')}</Link></details>)}{d.more && <p className="note">{t('cp.h_more')}</p>}</div> : <p className="state">{t('cp.h_none')}</p>}</Load></>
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
      : of('work')?.length ? <div className="wlist">{of('work')!.sort(by('slot_start')).map((b) => <WorkCard key={b.id} b={b} />)}</div> : empty('cp.none_work')}</Load></>}</Page>
}
function Booking() {
  const { id } = useParams()
  const { t, L, date, money, toast } = useApp()
  const q = useApi(`/check/pro/bookings/${id}`)
  const [sheet, setSheet] = useState('')
  const { busy, run } = useAction()
  usePolling(q.reload)
  return <Page title={t('ck.booking')}><Load q={q}>{({ booking: b, events, dispute, review, pay }) => {
    const open = b.address != null
    return <>
      <section className="jobhead"><Status s={b.status} ns="cst" /><h2>{carName(b)}</h2><p className="when">{date(b.slot_start, { time: true, long: true })}</p><p className="muted">{b.code}</p></section>
      {['requested', 'accepted', 'confirmed'].includes(b.status) && <div className={'next' + (b.status === 'accepted' ? ' calm' : '')}><b>{t(`cp.now_${b.status}`)}</b>{b.status !== 'confirmed' && <span><Left until={b.status === 'requested' ? b.accept_by : b.pay_by} /></span>}
        {b.status === 'requested' && <div className="two"><Btn busy={busy} onClick={() => run(() => api('POST', `/check/pro/bookings/${id}/accept`), t('cp.accepted')).then(q.reload)}>{t('cp.accept')}</Btn><Btn kind="line" onClick={() => setSheet('decline')}>{t('cp.decline')}</Btn></div>}</div>}
      <FieldPanel b={b} dispute={dispute} review={review} reload={q.reload} />
      <section><h2>{t('ck.details')}</h2>
        {open ? <><p className="when">{b.address}</p><div className="calls"><a className="btn line" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.lat != null ? `${b.lat},${b.lng}` : `${b.address}, ${b.region_vi}`)}`} target="_blank" rel="noopener"><MapPin size={18} aria-hidden />{t('cp.map')}</a>{b.user_phone && <a className="btn line" href={`tel:${b.user_phone}`}><Phone size={18} aria-hidden />{t('cp.call_customer')}</a>}{b.seller_phone && <a className="btn line" href={`tel:${b.seller_phone}`}><Phone size={18} aria-hidden />{t('cp.call_seller')}</a>}</div></> : ['requested', 'accepted'].includes(b.status) && <p className="note">{t('cp.hidden')}</p>}
        <dl className="info">{([['f.region', L(b, 'region')], ['actor.customer', b.user_name], ['ck.seller', b.seller_name], ['f.fuel', b.vehicle.fuel && t('fuel.' + b.vehicle.fuel)], ['f.mileage', b.vehicle.mileage?.toLocaleString('vi-VN')], ['ck.modes', t(`ck.mode_${b.mode}`)], ['ck.contract', b.contract && t('yes')], ['ck.listing', b.listing_url && <a className="link" href={b.listing_url} target="_blank" rel="noopener noreferrer">{t('open_detail')}</a>], ['ck.ask', b.notes]] as [string, ReactNode][]).filter(([, x]) => x).map(([k, x]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl></section>
      <section><h2>{t('cp.earn')}</h2><table className="tariff breakdown"><tbody><tr><th scope="row">{t('ck.inspection_fee')}</th><td>{money(b.price_inspection)}</td></tr>{b.price_contract > 0 && <tr><th scope="row">{t('ck.contract')}</th><td>{money(b.price_contract)}</td></tr>}<tr><th scope="row">{t('ck.travel_fee')}</th><td>{money(b.travel_fee)}</td></tr><tr><th scope="row">{t('cp.fee')} {b.commission_rate}%</th><td>-{money(b.total - b.share)}</td></tr><tr className="grand"><th scope="row">{t(pay ? 'cpo.base' : 'cp.share')}</th><td>{money(b.share)}</td></tr></tbody></table>{pay ? <PayLine pay={pay} /> : <p className="note">{t('cp.earn_note')}</p>}</section>
      <section><h2>{t('history')}</h2><Timeline events={events} ns="cst" /></section>
      {['accepted', 'confirmed'].includes(b.status) && <section className="foot"><button type="button" className="link bad-text" onClick={() => setSheet('cancel')}>{t('ck.cancel')}</button></section>}
      {sheet && <Sheet title={t(sheet === 'cancel' ? 'ck.cancel' : 'cp.decline')} onClose={() => setSheet('')}><p>{t(sheet === 'cancel' ? 'cp.cancel_note' : 'cp.decline_note')}</p><Form submit={t(sheet === 'cancel' ? 'ck.cancel_do' : 'cp.decline')} fields={[{ k: 'reason', label: t('f.reason'), type: 'area', req: true }]} onSubmit={async (v) => { await api('POST', `/check/pro/bookings/${id}/${sheet}`, v); setSheet(''); toast(t('ok.saved')); q.reload() }} /></Sheet>}
    </>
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
        return <><Who e={e} photo={photos.at(-1)?.id} /><Banner e={e} />
          {menu([['/profile/edit', IdCard, 'cp.m_form', t(['needs_info', 'rejected'].includes(e.status) ? 'cp.fix' : 'cp.st_form_d'), false], ['/profile/schedule', CalendarClock, 'cp.st_schedule', regions.length && days ? t('cp.m_regions', { a: regions.length, b: days }) : t('cp.m_unset'), false], ['/profile/bank', Landmark, 'cp.st_bank', bank === 'none' ? t('cp.m_unset') : `${BANKS[e.bank_bin]} ****${e.bank_account.slice(-4)} · ${t(`cpo.b_${bank}`)}`, bank === 'ok']])}</> }}</Load>}</div>
    <div className="apply"><div className="menu icons pset"><div><Globe size={22} aria-hidden /><span><b>{t('cp.lang')}</b></span><Lang /></div><a href="/"><Monitor size={22} aria-hidden /><span><b>{t('cp.to_customer')}</b></span><ChevronRight size={20} aria-hidden /></a>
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
function Shell() {
  const { t, me, expert } = useApp()
  const go = useNavigate(), [chose, setChose] = useState(false)
  const loc = useLocation()
  useEffect(() => { scrollTo(0, 0) }, [loc.pathname])
  useSync()
  useEffect(() => { if (!me) setChose(false) }, [me])
  // 전문가로 등록되지 않은 사람에게는 신규 신청을 고르기 전까지 어느 주소에서나 첫 화면을 보인다
  if (!me || (expert === null && !chose && !applying(me.id))) return <div className="app pro flat"><Welcome start={() => { startApply(); setChose(true); go('/', { replace: true }) }} /></div>
  const tabs = [['/', House, 'nav.home'], ['/bookings', ClipboardList, 'cp.jobs'], ['/working', ListChecks, 'cp.tab_work'], ['/payouts', Banknote, 'cpo.title'], ['/profile', IdCard, 'cp.profile']] as const
  return <div className={'app pro' + (/^\/inspect\/|\/report$/.test(loc.pathname) ? '' : ' flat')}><Routes>
    <Route path="/" element={<ProHome />} />
    <Route path="/bookings" element={<Jobs />} />
    <Route path="/bookings/:id" element={<Booking />} />
    <Route path="/bookings/:id/report" element={<ProReport />} />
    <Route path="/inspect/:id/:part?" element={<Inspect />} />
    <Route path="/working" element={<Working />} />
    <Route path="/schedule" element={<Navigate to="/profile/schedule" replace />} />
    <Route path="/payouts" element={<Payouts />} />
    <Route path="/profile" element={<Profile />} />
    <Route path="/profile/edit" element={<EditProfile />} />
    <Route path="/profile/schedule" element={<Schedule />} />
    <Route path="/profile/bank" element={<BankPage />} />
    <Route path="/notifications" element={<Alerts />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>{!loc.pathname.startsWith('/inspect/') && <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>}</div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><Safe><AppProvider service="check" offline><BrowserRouter basename="/pro"><Shell /></BrowserRouter></AppProvider></Safe></StrictMode>)
tidyWorker()
