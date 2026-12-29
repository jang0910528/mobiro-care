import { Banknote, CalendarClock, ChevronRight, ClipboardList, IdCard, Landmark, ListChecks, MapPin, Phone, type LucideIcon } from 'lucide-react'
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, AppProvider, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Alerts, Auth, BellLink, Page } from '../shell.tsx'
import { Btn, CarTile, Form, Lang, Load, Sheet, Status, Timeline } from '../ui.tsx'
import '../style.css'
import '../app.css'
import './check.css'
import { ApplyHow, ProfileForm, ScheduleForm } from './Apply.tsx'
import { readDraft, saveDraft } from './draft.ts'
import { Inspect, LocalJobs, FieldPanel, ProReport, useSync } from './Inspect.tsx'
import { leaveSafely, tidyWorker } from './store.ts'
import { carName, Left, usePolling } from './Bookings.tsx'
import { Face } from './Experts.tsx'
import { Seg } from './parts.tsx'
import { BANKS } from '../../../shared/banks.ts'
import { BankPage, PayLine, Payouts } from './Payouts.tsx'
import { Safe } from './Safe.tsx'

const Banner = ({ e }: { e: Row }) => {
  const { t } = useApp()
  return e.status === 'approved' ? null : <div className={'next' + (['applied', 'reviewing'].includes(e.status) ? ' calm' : '')}><b>{t(`cp.is_${e.status}`)}</b>{e.review_note && <span>{e.review_note}</span>}</div>
}
function Job({ b }: { b: Row }) {
  const { t, L, date, money } = useApp()
  return <Link className="job" to={`/bookings/${b.id}`}><CarTile /><span className="grow"><b>{carName(b)}</b><span>{date(b.slot_start, { time: true })}</span><span className="small muted">{L(b, 'region')}, {t(`ck.mode_${b.mode}`)}</span>{b.status === 'requested' && <span className="small warn-text"><Left until={b.accept_by} /></span>}</span><span className="end"><Status s={b.status} ns="cst" />{!['cancelled', 'no_show'].includes(b.status) && <b>{money(b.share)}</b>}</span></Link>
}
/** 아직 신청하지 않은 사람의 '예약' 화면. 적을 것은 내 정보에 모여 있다 */
function Start() {
  const { t } = useApp()
  return <div className="apply"><ApplyHow />
    <div className="astart"><h2>{t('cp.no_jobs')}</h2><p className="muted">{t('cp.start_how')}</p></div>
    <Link className="btn wide" to="/profile/edit">{t('cp.st_go')}</Link><a className="link" href="/">{t('cp.to_customer')}</a></div>
}
const revising = (b: Row) => !!(b.revise_requested_at || b.revising_at)
const GROUPS = ['new', 'work', 'done', 'off'] as const
const groupOf = (b: Row): (typeof GROUPS)[number] => (['requested', 'accepted'].includes(b.status) ? 'new' : ['cancelled', 'no_show'].includes(b.status) ? 'off' : b.status === 'completed' && !revising(b) ? 'done' : 'work')
const by = (k: string) => (x: Row, y: Row) => (x[k] ?? '').localeCompare(y[k] ?? '')
function Home() {
  const { t, me } = useApp()
  const q = useApi('/check/pro/profile'), list = useApi<Row[]>('/check/pro/bookings')
  const [sp, setSp] = useSearchParams()
  usePolling(list.reload)
  const none = q.error?.code === 'no_expert'
  const top = <header className="bar"><h1>{none ? t('cp.apply_title') : me!.name}</h1><BellLink /></header>
  if (none) return <>{top}<main><Start /></main></>
  return <>{top}<main><LocalJobs /><Load q={q}>{({ expert: e, regions }) => <>
    <Banner e={e} />
    {['needs_info', 'rejected'].includes(e.status) && <div className="apply"><Link className="btn wide" to="/profile/edit">{t('cp.fix')}</Link></div>}
    {e.status !== 'suspended' && (!regions.length || !Object.keys(e.hours).length) && <div className="next"><b>{t('cp.need_schedule')}</b><Link className="btn" to="/profile/schedule">{t('cp.schedule')}</Link></div>}
    <Load q={list}>{(d: Row[]) => {
      const of = (k: string) => d.filter((b) => groupOf(b) === k)
      // 처음에는 비어 있지 않은 첫 칸을 연다
      const on = GROUPS.find((k) => k === sp.get('tab')) ?? GROUPS.find((k) => of(k).length) ?? 'new', g = of(on)
      const parts: [string, Row[]][] = on === 'new' ? [['cp.g_requested', g.filter((b) => b.status === 'requested').sort(by('accept_by'))], ['cp.g_accepted', g.filter((b) => b.status === 'accepted').sort(by('pay_by'))]]
        : on === 'work' ? [['cp.g_working', g.filter((b) => b.status !== 'confirmed')], ['cp.g_confirmed', g.filter((b) => b.status === 'confirmed').sort(by('slot_start'))]] : [['', g]]
      return <><Seg label={t('cp.jobs')} on={on} flip={(k) => setSp({ tab: k }, { replace: true })} list={GROUPS.map((k) => [k, t(`cp.b_${k}`), of(k).length])} />
        {g.length ? parts.filter(([, x]) => x.length).map(([k, x]) => <section key={k}>{k && <h2>{t(k)}</h2>}<div className="rows">{x.map((b) => <Job key={b.id} b={b} />)}</div></section>) : <p className="state">{t(d.length ? `cp.none_${on}` : 'cp.no_jobs')}</p>}
        {['done', 'off'].includes(on) && g.length > 0 && <p className="center"><Link className="link" to="/working?tab=history">{t('cp.h_find')}</Link></p>}</>
    }}</Load></>}</Load></main></>
}
const STEPS = ['confirmed', 'inspecting', 'reporting', 'completed']
/** 진행 중인 예약 한 건: 어디까지 왔고 지금 무엇을 해야 하는지 */
function WorkCard({ b }: { b: Row }) {
  const { t, L, date } = useApp()
  const todo = revising(b) ? 'revise' : b.status, at = b.status === 'confirmed' ? b.slot_start : b.report_due
  const now = b.status === 'disputed' || revising(b) ? 3 : STEPS.indexOf(b.status)
  return <Link className="wcard" to={`/bookings/${b.id}`}><span className="split"><Status s={b.status} ns="cst" /><span className="small muted">{b.code}</span></span>
    <b>{carName(b)}</b><span className="small muted">{date(b.slot_start, { time: true })}, {L(b, 'region')}</span>
    <span className="prog">{STEPS.map((s, i) => <i key={s} className={i < now ? 'past' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>{t(`cp.p_${s}`)}</i>)}</span>
    <span className="wdo">{t(`cp.do_${todo}`, { at: at ? date(at, { time: true }) : '' })}<ChevronRight size={20} aria-hidden /></span></Link>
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
function Working() {
  const { t } = useApp()
  const list = useApi<Row[]>('/check/pro/bookings')
  const [sp, setSp] = useSearchParams(), on = sp.get('tab') === 'history' ? 'history' : 'now'
  usePolling(list.reload)
  if (list.error?.code === 'no_expert') return <Page title={t('cp.work_title')} back={false}><p className="state">{t('cp.none_work')}</p></Page>
  const work = list.data?.filter((b) => groupOf(b) === 'work').sort(by('slot_start'))
  return <Page title={t('cp.work_title')} back={false}><Seg label={t('cp.work_title')} on={on} flip={(k) => setSp(k === 'now' ? {} : { tab: k }, { replace: true })} list={[['now', t('cp.w_now'), work?.length], ['history', t('cp.w_history')]]} />
    {on === 'history' ? <History /> : <>{list.error && <LocalJobs />}<Load q={{ ...list, data: work }}>{(d: Row[]) => d.length ? <div className="wlist">{d.map((b) => <WorkCard key={b.id} b={b} />)}</div> : <p className="state">{t('cp.none_work')}</p>}</Load></>}</Page>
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
        {open ? <><p className="when">{b.address}</p><div className="calls"><a className="btn line" href={`https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`} target="_blank" rel="noopener"><MapPin size={18} aria-hidden />{t('cp.map')}</a>{b.user_phone && <a className="btn line" href={`tel:${b.user_phone}`}><Phone size={18} aria-hidden />{t('cp.call_customer')}</a>}{b.seller_phone && <a className="btn line" href={`tel:${b.seller_phone}`}><Phone size={18} aria-hidden />{t('cp.call_seller')}</a>}</div></> : ['requested', 'accepted'].includes(b.status) && <p className="note">{t('cp.hidden')}</p>}
        <dl className="info">{([['f.region', L(b, 'region')], ['actor.customer', b.user_name], ['ck.seller', b.seller_name], ['f.fuel', t('fuel.' + b.vehicle.fuel)], ['f.mileage', b.vehicle.mileage?.toLocaleString('vi-VN')], ['ck.modes', t(`ck.mode_${b.mode}`)], ['ck.contract', b.contract && t('yes')], ['ck.listing', b.listing_url && <a className="link" href={b.listing_url} target="_blank" rel="noopener noreferrer">{t('open_detail')}</a>], ['ck.ask', b.notes]] as [string, ReactNode][]).filter(([, x]) => x).map(([k, x]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl></section>
      <section><h2>{t('cp.earn')}</h2><table className="tariff breakdown"><tbody><tr><th scope="row">{t('ck.inspection_fee')}</th><td>{money(b.price_inspection)}</td></tr>{b.price_contract > 0 && <tr><th scope="row">{t('ck.contract')}</th><td>{money(b.price_contract)}</td></tr>}<tr><th scope="row">{t('ck.travel_fee')}</th><td>{money(b.travel_fee)}</td></tr><tr><th scope="row">{t('commission')} {b.commission_rate}%</th><td>-{money(b.total - b.share)}</td></tr><tr className="grand"><th scope="row">{t(pay ? 'cpo.base' : 'cp.share')}</th><td>{money(b.share)}</td></tr></tbody></table>{pay ? <PayLine pay={pay} /> : <p className="note">{t('cp.earn_note')}</p>}</section>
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
        return <><div className="pme"><Face e={{ photo: photos.at(-1)?.id }} /><span><b>{me!.name}</b><small className="muted">{t('cp.years')} {e.career_years}{t('cp.year_unit')}</small></span></div><Banner e={e} />
          {menu([['/profile/edit', IdCard, 'cp.m_form', t(['needs_info', 'rejected'].includes(e.status) ? 'cp.fix' : 'cp.st_form_d'), false], ['/profile/schedule', CalendarClock, 'cp.st_schedule', regions.length && days ? t('cp.m_regions', { a: regions.length, b: days }) : t('cp.m_unset'), false], ['/profile/bank', Landmark, 'cp.st_bank', bank === 'none' ? t('cp.m_unset') : `${BANKS[e.bank_bin]} ****${e.bank_account.slice(-4)}, ${t(`cpo.b_${bank}`)}`, bank === 'ok']])}</> }}</Load>}</div>
    <section className="foot"><Lang /><a className="btn line" href="/">{t('cp.to_customer')}</a><Btn kind="line" busy={busy} onClick={() => leaveSafely(t).then((ok) => ok && run(async () => { await api('POST', '/auth/logout'); await refresh() }))}>{t('logout')}</Btn></section></main></>
}
/** 신청서와 프로필 고치기 */
function EditProfile() {
  const { t, refresh, toast } = useApp()
  const go = useNavigate()
  const q = useApi('/check/pro/profile')
  const none = q.error?.code === 'no_expert', again = ['needs_info', 'rejected'].includes(q.data?.expert.status)
  const sent = () => { toast(t('cp.sent')); refresh(); go('/') }
  return <Page title={t(none || again ? 'cp.apply_title' : 'cp.m_form')}>
    {none ? <div className="apply"><ApplyHow /><ProfileForm apply done={sent} /></div> : <Load q={q}>{({ expert: e, certs, docs, photos }) => <><Banner e={e} /><div className="apply">{again
      ? <><p className="note">{t('cp.again')}</p><ProfileForm key={e.id} apply had={docs} hadCerts={certs} prev={{ ...e, photo: photos.at(-1)?.id ?? '' }} done={sent} /></>
      : <><p className="note">{t('cp.review_note')}</p><ProfileForm key={e.id} apply={false} had={docs} hadCerts={certs} prev={{ ...e, photo: photos.at(-1)?.id ?? '' }} done={() => { toast(t('ok.saved')); q.reload(); refresh() }} /></>}</div></>}</Load>}</Page>
}
function Shell() {
  const { t, me } = useApp()
  const loc = useLocation()
  useEffect(() => { scrollTo(0, 0) }, [loc.pathname])
  useSync()
  const tabs = [['/', ClipboardList, 'cp.jobs'], ['/working', ListChecks, 'cp.tab_work'], ['/payouts', Banknote, 'cpo.title'], ['/profile', IdCard, 'cp.profile']] as const
  return <div className={'app pro' + (/^\/inspect\/|\/report$/.test(loc.pathname) ? '' : ' flat')}><Auth why="cp.login_why"><Routes>
    <Route path="/" element={<Home />} />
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
  </Routes></Auth>{me && !loc.pathname.startsWith('/inspect/') && <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>}</div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><Safe><AppProvider service="check" offline><BrowserRouter basename="/pro"><Shell /></BrowserRouter></AppProvider></Safe></StrictMode>)
tidyWorker()
