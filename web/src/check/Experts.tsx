import { ArrowUpFromLine, BadgeCheck, BatteryCharging, CalendarDays, Camera, Car, ChevronRight, Clock, Droplet, GraduationCap, Info, Layers, MapPin, ShieldCheck, Snowflake, Star, Stethoscope, Thermometer, Wrench, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { fileUrl, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Load, Sheet, Stars } from '../ui.tsx'
import { Brand } from './Brand.tsx'
import { Finder, useCatalog } from './Home.tsx'
import paintGauge from './parts/paint_gauge.webp'
import scanner from './parts/scanner.webp'
import treadGauge from './parts/tread_gauge.webp'

export const Face = ({ e, big }: { e: Row; big?: boolean }) => e.photo ? <img className={'face' + (big ? ' big' : '')} src={fileUrl(e.photo)} alt="" loading="lazy" /> : <span className={'face' + (big ? ' big' : '')} aria-hidden><svg viewBox="0 0 24 24"><circle cx="12" cy="7.6" r="4.4" /><path d="M3.4 21.4c0-5 3.6-7.7 8.6-7.7s8.6 2.7 8.6 7.7c0 .4-.3.6-.7.6H4.1c-.4 0-.7-.2-.7-.6Z" /></svg></span>
export function ExpertRow({ e, to }: { e: Row; to: string }) {
  const { t, L, money } = useApp()
  return <Link className="expert" to={to}><Face e={e} /><span className="grow"><b>{e.name}</b><span className="small">{t('ck.career_years', { n: e.career_years })}{e.ev && `, ${t('ck.sees_ev')}`}</span>
    <span className="small">{e.stats.reviews ? <Stars value={e.stats.rating} count={e.stats.reviews} /> : <span className="fresh">{t('cv.new')}</span>}{e.stats.completed > 0 && ` ${t('cv.completed', { n: e.stats.completed })}`}</span>
    {e.brands.length > 0 && <span className="small muted">{t('ck.good_at', { v: e.brands.join(', ') })}</span>}<span className="small muted">{(e.regions ?? []).slice(0, 4).map((r: Row) => L(r, 'name')).join(', ')}</span></span>
    {e.price != null && <span className="cost"><b>{money(e.price)}</b><small className="muted">{t('ck.travel_included')}</small></span>}</Link>
}
export function Experts() {
  const { t, L, boot, date } = useApp()
  const [sp, setSp] = useSearchParams()
  const [edit, setEdit] = useState(false)
  const cat = useCatalog()
  const p = Object.fromEntries(sp) as Record<string, string>
  const q = useApi('/check/experts?' + sp)
  const put = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }
  const m = cat.data?.models.find((x: Row) => String(x.id) === p.model)
  const r = boot.regions.find((x: Row) => String(x.id) === p.region)
  const chosen = [m && `${m.make} ${m.model}`, r && L(r, 'name'), p.date && date(p.date)].filter(Boolean).join(', ')
  const keep = new URLSearchParams(Object.entries(p).filter(([k]) => ['model', 'region', 'date'].includes(k)))
  return <Page title={t('ck.experts')} back={false}>
    <div className="query"><span>{chosen || t('ck.no_filter')}</span><Btn kind="line small" onClick={() => setEdit(true)}>{t('ck.change')}</Btn></div>
    <div className="filters"><select aria-label={t('ck.sort')} value={p.sort ?? 'recommended'} onChange={(e) => put('sort', e.target.value)}>{['recommended', 'career', 'new'].map((s) => <option key={s} value={s}>{t(`ck.sort_${s}`)}</option>)}</select><button type="button" className="chip" aria-pressed={p.ev === '1'} onClick={() => put('ev', p.ev === '1' ? '' : '1')}>{t('ck.sees_ev')}</button></div>
    <section><Load q={q}>{(d) => d.experts.length ? d.experts.map((e: Row) => <ExpertRow key={e.id} e={e} to={`/experts/${e.id}?${keep}`} />) : <div className="state"><p>{t('ck.no_match')}</p>{p.date && <Btn kind="line" onClick={() => put('date', '')}>{t('ck.any_date')}</Btn>}</div>}</Load></section>
    {edit && <Sheet title={t('ck.finder')} onClose={() => setEdit(false)}><Finder init={p} done={() => setEdit(false)} /></Sheet>}
  </Page>
}
const GEAR_IMAGE: Record<string, string> = { paint_gauge: paintGauge, scanner, tread_gauge: treadGauge }
const GEAR_ICON: Record<string, LucideIcon> = { battery_tester: BatteryCharging, endoscope: Camera, thermal_camera: Thermometer, brake_fluid_tester: Droplet, coolant_tester: Snowflake, portable_lift: ArrowUpFromLine, stethoscope: Stethoscope }
function Gear({ code }: { code: string }) {
  const { t } = useApp()
  const I = GEAR_ICON[code] ?? Wrench
  return <li>{GEAR_IMAGE[code] ? <img src={GEAR_IMAGE[code]} width={300} height={240} alt="" /> : <span><I size={40} strokeWidth={1.5} aria-hidden /></span>}{t('eq.' + code)}</li>
}
function Review({ r }: { r: Row }) {
  const { t, date } = useApp()
  return <article className="creview"><div className="rline"><span className="five" role="img" aria-label={`${r.rating}/5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={20} className={n <= r.rating ? 'on' : ''} aria-hidden />)}</span><span className="muted">{r.model} · {date(r.created_at)}</span></div><p className="pre">{r.body}</p>{r.keywords.length > 0 && <ul className="tags">{r.keywords.map((k: string) => <li key={k}>{t(`cv.k_${k}`)}</li>)}</ul>}<p className="small muted">{r.author}{r.grade && `, ${t('cv.result', { g: r.grade, n: r.defects })}`}</p>{r.reply && <p className="note pre"><b>{t('cv.expert_said')}</b> {r.reply}</p>}</article>
}
export function Expert() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const { t, L, money, boot, lang } = useApp()
  const q = useApi(`/check/experts/${id}`)
  const cat = useCatalog()
  const [all, setAll] = useState(false)
  return <Page title={t('ck.expert_page')} action={<b className="barlogo">MOBIRO CHECK</b>}><Load q={q}>{({ expert: e, reviews }) => {
    const s = e.stats, job = e.certificates?.split(/[\n,;·]/)[0].trim()
    const cannot = [...e.excluded_classes.map((c: string) => L(cat.data?.classes.find((x: Row) => x.code === c), 'name')), !e.ev && t('ck.ev_cars')].filter(Boolean).join(', ')
    return <div className="profile">
      <div className="who"><div className="id"><Face e={e} big /><div><h2>{e.name.split(' ').slice(0, -1).join(' ')} <span className="last">{e.name.split(' ').at(-1)} <BadgeCheck size={26} aria-hidden /></span></h2>{job && <p className="job">{job}</p>}<p className="passed"><ShieldCheck size={20} aria-hidden /> {t('ck.passed')}</p></div></div>
        <dl className="facts"><div><dt>{t('ck.exp')}</dt><dd>{t('ck.exp_n', { n: e.career_years })}</dd></div><div><dt>{s.reviews ? t('ck.reviews_n', { n: s.reviews }) : t('ck.no_reviews')}</dt><dd>{s.reviews ? <><Star size={22} aria-hidden /> {Number(s.rating).toFixed(1)}</> : t('cv.new')}</dd></div><div><dt>{t('ck.checked')}</dt><dd>{t('ck.checked_n', { n: s.completed })}</dd></div></dl>
        <p className={'motto pre' + (lang === 'vi' ? ' said' : '')}>{e.intro}</p>{e.notice && <p className="note pre">{e.notice}</p>}</div>
      <section className="skill"><h2>{t('ck.skill')}</h2>
        <div className="srow"><GraduationCap size={26} aria-hidden /><h3>{t('ck.certs')}</h3><p className="pre">{[e.certificates, e.career].filter(Boolean).join(' · ')}</p></div>
        {e.brands.length > 0 && <div className="srow"><Car size={26} aria-hidden /><h3>{t('ck.brands')}</h3><ul>{e.brands.map((b: string) => <li key={b}><Brand name={b} /></li>)}</ul></div>}
        {e.equipment.length > 0 && <div className="srow gear"><Layers size={26} aria-hidden /><h3>{t('ck.equipment')}</h3><ul>{e.equipment.map((x: string) => <Gear key={x} code={x} />)}</ul></div>}
        {cannot && <p className="cannot"><Info size={20} aria-hidden /> {t('ck.unsupported', { v: lang === 'vi' ? cannot[0].toLowerCase() + cannot.slice(1) : cannot })}</p>}
        <p className="small muted">{t('ck.reviewed_note')}</p></section>
      <details className="fold"><summary><MapPin size={24} aria-hidden /><b>{t('ck.travel')}</b><ChevronRight className="go" size={22} aria-hidden /></summary><table className="tariff"><tbody>{(e.regions ?? []).map((r: Row) => <tr key={r.region_id}><th scope="row">{L(r, 'name')}</th><td>{r.travel_fee ? money(r.travel_fee) : t('ck.free')}</td></tr>)}</tbody></table></details>
      <details className="fold"><summary><Clock size={24} aria-hidden /><b>{t('ck.hours')}</b><ChevronRight className="go" size={22} aria-hidden /></summary><table className="hours"><tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => <tr key={d}><th scope="row">{t('day.' + d)}</th><td>{e.hours[d]?.join('–') ?? t('closed_day')}</td></tr>)}</tbody></table></details>
      {reviews.length > 0 && <section className="heard"><div className="between"><h2>{t('cv.list')} ({reviews.length})</h2>{reviews.length > 1 && <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('ck.fold') : t('ck.see_all')} <ChevronRight size={18} aria-hidden /></button>}</div>{(all ? reviews : reviews.slice(0, 1)).map((r: Row) => <Review key={r.id} r={r} />)}</section>}
      <div className="dock">{boot.check.open ? <Link className="btn" to={`/book/${e.id}?${sp}`}><CalendarDays size={22} aria-hidden /> {t('ck.book')}</Link> : <Btn disabled>{t('ck.opening')}</Btn>}</div>
    </div> }}</Load></Page>
}
