import { Banknote, CalendarClock, ClipboardList, IdCard, MapPin, Phone } from 'lucide-react'
import { StrictMode, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useParams } from 'react-router'
import { CHECK_EQUIPMENT } from '../../../shared/check.ts'
import { api, AppProvider, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Alerts, Auth, BellLink, Page } from '../shell.tsx'
import { Btn, CarTile, Files, Form, Hours, Lang, Load, Sheet, Status, Timeline, type F } from '../ui.tsx'
import '../style.css'
import '../app.css'
import './check.css'
import { Inspect, LocalJobs, FieldPanel, ProReport, useSync } from './Inspect.tsx'
import { leaveSafely } from './store.ts'
import { carName, Left, usePolling } from './Bookings.tsx'
import { useCatalog } from './Home.tsx'
import { PayLine, Payouts } from './Payouts.tsx'

function ProfileForm({ prev, apply, done }: { prev?: Row; apply: boolean; done: () => void }) {
  const { t, L } = useApp()
  const cat = useCatalog()
  return <Load q={cat}>{(c) => {
    const fields: F[] = [
      { k: 'intro', label: t('cp.intro'), type: 'area', req: true, hint: t('cp.intro_hint') }, { k: 'career_years', label: t('cp.years'), type: 'int', min: 5, max: 70, req: true, hint: t('cp.years_hint') },
      { k: 'career', label: t('cp.career'), type: 'area', req: true, hint: t('cp.career_hint') }, { k: 'certificates', label: t('cp.certs'), type: 'area' },
      { k: 'docs', label: t('cp.docs'), type: 'files', kind: 'expert_doc', accept: 'image/*,application/pdf', hint: t('cp.docs_hint') }, { k: 'photo', label: t('cp.photo'), type: 'photo', kind: 'expert_photo' },
      { k: 'brands', label: t('ck.brands'), type: 'tags', hint: 'Toyota, Hyundai, VinFast' }, { k: 'equipment', label: t('ck.equipment'), type: 'multi', opts: CHECK_EQUIPMENT.map((x) => [x, t('eq.' + x)]) },
      { k: 'excluded_classes', label: t('cp.excluded'), type: 'multi', opts: c.classes.map((x: Row) => [x.code, L(x, 'name')]) }, { k: 'ev', label: t('cp.ev'), type: 'check' },
      { k: 'notice', label: t('cp.notice'), type: 'area' }, { k: 'not_dealer', label: t('cp.not_dealer'), type: 'check', req: true },
    ]
    return <Form submit={t(apply ? 'cp.send' : 'save')} init={prev ?? {}} fields={fields} onSubmit={async (v) => { await api(apply ? 'POST' : 'PUT', apply ? '/check/pro/apply' : '/check/pro/profile', v); done() }} />
  }}</Load>
}
const Banner = ({ e }: { e: Row }) => {
  const { t } = useApp()
  return e.status === 'approved' ? null : <div className={'next' + (['applied', 'reviewing'].includes(e.status) ? ' calm' : '')}><b>{t(`cp.is_${e.status}`)}</b>{e.review_note && <span>{e.review_note}</span>}</div>
}
function Job({ b }: { b: Row }) {
  const { t, L, date, money } = useApp()
  return <Link className="job" to={`/bookings/${b.id}`}><CarTile /><span className="grow"><b>{carName(b)}</b><span>{date(b.slot_start, { time: true })}</span><span className="small muted">{L(b, 'region')}, {t(`ck.mode_${b.mode}`)}</span>{b.status === 'requested' && <span className="small warn-text"><Left until={b.accept_by} /></span>}</span><span className="end"><Status s={b.status} ns="cst" />{!['cancelled', 'no_show'].includes(b.status) && <b>{money(b.share)}</b>}</span></Link>
}
function Home() {
  const { t, me, refresh, toast } = useApp()
  const q = useApi('/check/pro/profile'), list = useApi<Row[]>('/check/pro/bookings')
  usePolling(list.reload)
  const none = q.error?.code === 'no_expert'
  const top = <header className="bar"><h1>{none ? t('cp.title') : me!.name}</h1><BellLink /></header>
  const sent = () => { toast(t('cp.sent')); refresh(); q.reload(); list.reload() }
  if (none) return <>{top}<main><section><p className="lead">{t('cp.how')}</p><ProfileForm apply done={sent} /></section></main></>
  return <>{top}<main><LocalJobs /><Load q={q}>{({ expert: e, regions, docs }) => <>
    <Banner e={e} />
    {['needs_info', 'rejected'].includes(e.status) && <section><h2>{t('cp.again')}</h2><Files list={docs} /><ProfileForm apply prev={{ ...e, docs: [], photo: '' }} done={sent} /></section>}
    {e.status !== 'suspended' && (!regions.length || !Object.keys(e.hours).length) && <div className="next"><b>{t('cp.need_schedule')}</b><Link className="btn" to="/schedule">{t('cp.schedule')}</Link></div>}
    <Load q={list}>{(d) => {
      const pick = (s: string, k: string) => d.filter((b: Row) => b.status === s).sort((x: Row, y: Row) => x[k].localeCompare(y[k]))
      const groups = [['cp.g_requested', pick('requested', 'accept_by')], ['cp.g_working', d.filter((b: Row) => ['inspecting', 'reporting', 'disputed'].includes(b.status) || b.revise_requested_at || b.revising_at)], ['cp.g_confirmed', pick('confirmed', 'slot_start')], ['cp.g_accepted', pick('accepted', 'pay_by')], ['cp.g_past', d.filter((b: Row) => ['completed', 'cancelled', 'no_show'].includes(b.status) && !b.revise_requested_at && !b.revising_at)]] as [string, Row[]][]
      return d.length ? groups.filter(([, g]) => g.length).map(([k, g]) => <section key={k}><h2>{t(k)}</h2><div className="rows">{g.map((b) => <Job key={b.id} b={b} />)}</div></section>) : e.status === 'approved' && <p className="state">{t('cp.no_jobs')}</p>
    }}</Load></>}</Load></main></>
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
function ScheduleForm({ d }: { d: Row }) {
  const { t, L, boot, toast } = useApp()
  const [hours, setHours] = useState<Row>(Object.keys(d.expert.hours).length ? d.expert.hours : Object.fromEntries([1, 2, 3, 4, 5, 6].map((x) => [x, ['08:00', '18:00']])))
  const [fees, setFees] = useState<Record<string, number>>(Object.fromEntries(d.regions.map((r: Row) => [r.region_id, r.travel_fee])))
  return <Form submit={t('save')} init={{ closed_dates: d.expert.closed_dates }} fields={[{ k: 'closed_dates', label: t('cp.off_days'), type: 'tags', hint: '2027-02-05, 2027-02-06' }]} onSubmit={async (v) => { await api('PUT', '/check/pro/schedule', { ...v, hours, regions: Object.entries(fees).map(([k, x]) => ({ region_id: Number(k), travel_fee: x })) }); toast(t('ok.saved')) }}>{() => <>
    <div className="field"><span className="label">{t('ck.hours')}</span><Hours hours={hours} setHours={setHours} /></div>
    <div className="field"><span className="label">{t('ck.travel')}</span><small>{t('cp.regions_hint')}</small>{['HCM', 'HN'].map((city) => <details key={city} open={boot.regions.some((r: Row) => r.city === city && r.id in fees)}><summary>{t(`ck.city_${city.toLowerCase()}`)}</summary>{boot.regions.filter((r: Row) => r.city === city).map((r: Row) => <div className="fee" key={r.id}><label className="check"><input type="checkbox" checked={r.id in fees} onChange={(e) => { const n = { ...fees }; if (e.target.checked) n[r.id] = 0; else delete n[r.id]; setFees(n) }} /><span>{L(r, 'name')}</span></label>{r.id in fees && <input inputMode="numeric" aria-label={`${L(r, 'name')} ${t('ck.travel_fee')}`} value={fees[r.id].toLocaleString('vi-VN')} onChange={(e) => setFees({ ...fees, [r.id]: Number(e.target.value.replace(/\D/g, '').slice(0, 9)) })} />}</div>)}</details>)}</div>
  </>}</Form>
}
const NeedExpert = ({ q, children }: { q: ReturnType<typeof useApi>; children: (d: any) => ReactNode }) => q.error?.code === 'no_expert' ? <Navigate to="/" replace /> : <Load q={q}>{children}</Load>
function Schedule() {
  const { t } = useApp()
  const q = useApi('/check/pro/profile')
  return <Page title={t('cp.schedule')} back={false}><section><NeedExpert q={q}>{(d) => <ScheduleForm d={d} />}</NeedExpert></section></Page>
}
function Profile() {
  const { t, refresh, toast } = useApp()
  const q = useApi('/check/pro/profile')
  const { busy, run } = useAction()
  return <Page title={t('cp.profile')} back={false}><NeedExpert q={q}>{({ expert: e, docs, photos }) => <><Banner e={e} /><section><p className="note">{t('cp.review_note')}</p><Files list={docs} /><ProfileForm key={e.id} apply={false} prev={{ ...e, docs: [], photo: photos.at(-1)?.id ?? '' }} done={() => { toast(t('ok.saved')); q.reload(); refresh() }} /></section></>}</NeedExpert>
    <section className="foot"><Lang /><a className="btn line" href="/">{t('cp.to_customer')}</a><Btn kind="line" busy={busy} onClick={() => leaveSafely(t).then((ok) => ok && run(async () => { await api('POST', '/auth/logout'); await refresh() }))}>{t('logout')}</Btn></section></Page>
}
function Shell() {
  const { t, me } = useApp()
  const loc = useLocation()
  useEffect(() => { scrollTo(0, 0) }, [loc.pathname])
  useSync()
  const tabs = [['/', ClipboardList, 'cp.jobs'], ['/schedule', CalendarClock, 'cp.schedule'], ['/payouts', Banknote, 'cpo.title'], ['/profile', IdCard, 'cp.profile']] as const
  return <div className="app pro"><Auth why="cp.login_why"><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/bookings/:id" element={<Booking />} />
    <Route path="/bookings/:id/report" element={<ProReport />} />
    <Route path="/inspect/:id/:part?" element={<Inspect />} />
    <Route path="/schedule" element={<Schedule />} />
    <Route path="/payouts" element={<Payouts />} />
    <Route path="/profile" element={<Profile />} />
    <Route path="/notifications" element={<Alerts />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></Auth>{me && !loc.pathname.startsWith('/inspect/') && <nav className="tabs" aria-label="Menu">{tabs.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={23} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav>}</div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider service="check" offline><BrowserRouter basename="/pro"><Shell /></BrowserRouter></AppProvider></StrictMode>)
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {})
