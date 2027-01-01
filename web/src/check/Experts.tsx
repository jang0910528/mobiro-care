import { ArrowUpFromLine, BadgeCheck, BatteryCharging, CalendarDays, Camera, Calendar, Car, ChevronDown, ChevronRight, Clock, Droplet, GraduationCap, Info, Layers, MapPin, ShieldCheck, Snowflake, Star, Stethoscope, Thermometer, Wrench, X, Zap, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router'
import { fileUrl, useApi, useApp, type Row, isoDay } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Load, Stars } from '../ui.tsx'
import { Brand, MakeLogo } from './Brand.tsx'
import { Cost, RegionSelect, useCatalog } from './Home.tsx'
import paintGauge from './parts/paint_gauge.webp'
import scanner from './parts/scanner.webp'
import treadGauge from './parts/tread_gauge.webp'
import { readTrip, saveTrip, tripQuery, WHERE } from './trip.ts'
import { carTitle } from '../../../shared/check.ts'

export const Face = ({ e, big }: { e: Row; big?: boolean }) => e.photo ? <img className={'face' + (big ? ' big' : '')} src={fileUrl(e.photo)} alt="" loading="lazy" /> : <span className={'face' + (big ? ' big' : '')} aria-hidden><svg viewBox="0 0 24 24"><circle cx="12" cy="7.6" r="4.4" /><path d="M3.4 21.4c0-5 3.6-7.7 8.6-7.7s8.6 2.7 8.6 7.7c0 .4-.3.6-.7.6H4.1c-.4 0-.7-.2-.7-.6Z" /></svg></span>
/** 주로 보는 제조사. 많으면 앞의 몇 개와 나머지 수만 보이고 전체는 프로필에 있다 */
export function Brands({ list, max }: { list: string[]; max: number }) {
  const { t } = useApp(), rest = list.length - max
  return list.length ? <span className="brands">{list.slice(0, max).map((b) => <i key={b}><Brand name={b} /></i>)}{rest > 0 && <i className="rest" aria-label={t('ck.more_brands', { n: rest })}>+{rest}</i>}</span> : null
}
/** 'Hà Nội - Ba Đình', 'Quận 7 (Phú Mỹ Hưng)'처럼 긴 지역 이름을 도시 이름 뒤에 붙일 만큼 줄인다 */
const district = (name: string) => name.replace(/^(Hà Nội - |하노이 )/, '').replace(/ ?\(.*\)$/, '')
export function ExpertRow({ e, to }: { e: Row; to: string }) {
  const { t, L, money, date } = useApp()
  const s = e.stats, years = t('ck.career_years', { n: e.career_years }).split(/(\d+ ?(?:năm|년))/)
  return <Link className="expert" to={to}>
    <span className="person"><Face e={e} /><span className="grow"><b className="name">{e.name.split(' ').slice(0, -1).join(' ')} <span className="last">{e.name.split(' ').at(-1)} <BadgeCheck size={22} aria-label={t('ck.passed')} /></span></b>
      <span>{years.map((x, i) => i % 2 ? <b key={i}>{x}</b> : x)}</span>
      {s.reviews > 0 && <span className="score"><Star size={19} aria-hidden /> <b>{Number(s.rating).toFixed(1)}</b> ({t('ck.reviews_n', { n: s.reviews })}){s.completed > 0 && <> · {t('ck.seen_n', { n: s.completed })}</>}</span>}
      {(!s.reviews || e.ev) && <span className="kinds">{!s.reviews && <i>{t('cv.new')}</i>}{e.ev && <i className="ev"><Zap size={15} aria-hidden /> {t('ck.sees_ev')}</i>}</span>}</span><ChevronRight size={22} aria-hidden /></span>
    <Brands list={e.brands} max={4} />
    {['HCM', 'HN'].map((c) => { const rs = (e.regions ?? []).filter((r: Row) => r.city === c); return rs.length > 0 && <span className="area" key={c}><MapPin size={20} aria-hidden /><span><b>{t(`ck.city_${c.toLowerCase()}`)}</b> · {rs.slice(0, 4).map((r: Row) => district(L(r, 'name'))).join(', ')}{rs.length > 4 && ` ${t('ck.more_n', { n: rs.length - 4 })}`}</span></span> })}
    {e.first_day && <span className="firstday"><CalendarDays size={20} aria-hidden /><span>{t('ck.first_day')} <b>{date(e.first_day, { long: true })}</b></span></span>}
    {e.price != null && <span className="cost"><small className="muted">{t('ck.travel_included')}</small><Cost price={e.price} regular={e.regular} /></span>}</Link>
}
export function Experts() {
  const { t, L, date, boot } = useApp()
  const [sp, setSp] = useSearchParams()
  const cat = useCatalog()
  const p = Object.fromEntries(sp) as Record<string, string>
  const q = useApi('/check/experts?' + sp)
  // 연달아 눌러도 앞의 변경이 되돌아오지 않게 지금 주소를 기준으로 바꾼다
  const put = (o: Record<string, string>) => { const n = new URLSearchParams(location.search); for (const [k, v] of Object.entries(o)) if (v) n.set(k, v); else n.delete(k); saveTrip(Object.fromEntries(Object.entries(o).filter(([k, v]) => (WHERE as readonly string[]).includes(k) && (v || sp.has(k))))); setSp(n, { replace: true }) }
  // 연달아 바꾸면 앞 화면이 늦게 그려진다. 지금 주소와 다르면 저장하지 않아야 뺀 조건이 되살아나지 않는다
  useEffect(() => { if (new URLSearchParams(location.search).toString() === sp.toString()) saveTrip(Object.fromEntries(tripQuery(p))) }, [sp]) // eslint-disable-line
  const m = cat.data?.models.find((x: Row) => String(x.id) === p.model)
  const makes = [...new Set((cat.data?.models ?? []).map((x: Row) => x.make as string))] as string[]
  // 홈에서 고르고 온 차와 날짜는 단추로 보여 주고, 눌러서 뺀다
  const picked = [m && ['model', carTitle(m)], p.date && ['date', date(p.date)]].filter(Boolean) as [string, string][]
  // 아래 탭으로 다시 와도 앞에서 넣은 조건으로 찾는다
  const saved = tripQuery(readTrip())
  if (!sp.size && saved.size) return <Navigate to={'/experts?' + saved} replace />
  return <Page title={t('ck.experts')} back={false} action={<b className="barlogo">MOBIRO CHECK</b>}><div className="finds">
    <div className="picks"><label><MapPin size={22} aria-hidden /><RegionSelect aria-label={t('f.region')} blank={t('f.region')} value={p.region ?? ''} onChange={(region) => put({ region })} /></label>
      <label><Car size={24} aria-hidden /><select name="make" aria-label={t('f.make')} value={p.make ?? ''} onChange={(e) => put({ make: e.target.value, model: '' })}><option value="">{t('f.make')}</option>{makes.map((x) => <option key={x}>{x}</option>)}</select></label>
      <label><span className={'datebox' + (p.date ? '' : ' empty')}><input type="date" name="date" aria-label={t('ck.when')} min={isoDay()} max={isoDay(60)} value={p.date ?? ''} onChange={(e) => put({ date: e.target.value })} />{!p.date && <span className="ph" aria-hidden>{t('ck.when_s')}</span>}<Calendar size={20} strokeWidth={1.8} aria-hidden /></span></label>
      <button type="button" className="freebtn" aria-pressed={p.free === '1'} onClick={() => put({ free: p.free === '1' ? '' : '1' })}>{t('ck.free_travel')}</button></div>
    {picked.length > 0 && <div className="chosen">{picked.map(([k, v]) => <button type="button" key={k} aria-label={t('ck.drop', { v })} onClick={() => put({ [k]: '' })}>{v} <X size={16} aria-hidden /></button>)}</div>}
    {m && cat.data!.classes.find((c: Row) => c.code === m.class)?.price == null && <p className="note warn">{t('ck.contact_only')} <Link className="link" to="/support">{t('ck.contact')}</Link></p>}
    <div className="sorts"><h2 aria-live="polite">{q.data ? t('ck.found', { n: q.data.experts.length }) : ' '}</h2><select aria-label={t('ck.sort')} value={p.sort ?? 'recommended'} onChange={(e) => put({ sort: e.target.value })}>{['recommended', 'rating', 'career', 'new'].map((s) => <option key={s} value={s}>{t(`ck.sort_${s}`)}</option>)}</select><button type="button" aria-pressed={p.ev === '1'} onClick={() => put({ ev: p.ev === '1' ? '' : '1' })}><Zap size={17} aria-hidden /> {t('ck.ev_cars')}</button></div>
    <Load q={q}>{(d) => d.experts.length ? <div className="elist">{d.eased.length > 0 && <p className="note" role="status">{d.eased.includes('free') && <span>{t('ck.no_free')} </span>}{d.eased.includes('region') && <span>{t('ck.no_region', { region: L(boot.regions.find((r: Row) => String(r.id) === p.region), 'name') })} </span>}{d.eased.includes('date') && <span>{t('ck.no_date', { date: date(p.date) })} </span>}{t('ck.eased')}</p>}
      {d.experts.map((e: Row) => <ExpertRow key={e.id} e={e} to={`/experts/${e.id}?${tripQuery({ ...p, region: d.eased.includes('region') ? '' : p.region, date: e.first_day ?? p.date })}`} />)}</div> : <div className="state"><p>{t('ck.no_match')}</p><Btn kind="line" onClick={() => setSp({ all: '1' }, { replace: true })}>{t('ck.reset')}</Btn></div>}</Load>
  </div></Page>
}
const GEAR_IMAGE: Record<string, string> = { paint_gauge: paintGauge, scanner, tread_gauge: treadGauge }
const GEAR_ICON: Record<string, LucideIcon> = { battery_tester: BatteryCharging, endoscope: Camera, thermal_camera: Thermometer, brake_fluid_tester: Droplet, coolant_tester: Snowflake, portable_lift: ArrowUpFromLine, stethoscope: Stethoscope }
function Gear({ code }: { code: string }) {
  const { t } = useApp()
  const I = GEAR_ICON[code] ?? Wrench
  return <li>{GEAR_IMAGE[code] ? <img src={GEAR_IMAGE[code]} width={300} height={240} alt="" /> : <span><I size={40} strokeWidth={1.5} aria-hidden /></span>}{t('eq.' + code)}</li>
}
export function Review({ r }: { r: Row }) {
  const { t, date } = useApp()
  return <article className="creview"><div className="rline"><span className="five" role="img" aria-label={`${r.rating}/5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={24} className={n <= r.rating ? 'on' : ''} aria-hidden />)}</span><time className="muted">{date(r.created_at)}</time></div>
    <p className="rcar"><MakeLogo make={r.make ?? ''} /><b>{r.model}</b></p>
    <p className="pre">{r.body}</p>{r.keywords.length > 0 && <ul className="tags">{r.keywords.map((k: string) => <li key={k}>{t(`cv.k_${k}`)}</li>)}</ul>}<p className="small muted">{[r.author, r.grade && t('cv.result', { g: r.grade, n: r.defects })].filter(Boolean).join(' • ')}</p>{r.reply && <p className="note pre"><b>{t('cv.expert_said')}</b> {r.reply}</p>}</article>
}
/** 시간이 같은 요일끼리 묶는다. 월요일부터 시작한다 */
function WorkHours({ hours }: { hours: Row }) {
  const { t } = useApp()
  const rows: { from: number; to: number; time: string }[] = []
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const time = hours[d]?.join(' – ') ?? t('closed_day'), last = rows.at(-1)
    if (last && last.time === time) last.to = d
    else rows.push({ from: d, to: d, time })
  }
  return <dl className="worktime">{rows.map((r) => <div key={r.from}><dt className={r.from === 0 ? 'sun' : ''}>{r.from === r.to ? t('ck.day_full', { d: t('day.' + r.from) }) : r.from === 1 && r.to === 0 ? t('ck.every_day') : t('ck.day_range', { a: t('day.' + r.from), b: t('day.' + r.to) })}</dt><dd>{r.time}</dd></div>)}</dl>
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
      <div className="pfolds"><details className="fold"><summary><MapPin size={24} aria-hidden /><b>{t('ck.travel')}</b><ChevronDown className="go" size={24} aria-hidden /></summary><table className="tariff"><tbody>{(e.regions ?? []).map((r: Row) => <tr key={r.region_id}><th scope="row">{L(r, 'name')}</th><td>{r.travel_fee ? money(r.travel_fee) : t('ck.free')}</td></tr>)}</tbody></table></details>
      <details className="fold" open><summary><Clock size={24} aria-hidden /><b>{t('ck.hours')}</b><ChevronDown className="go" size={24} aria-hidden /></summary><WorkHours hours={e.hours} /></details></div>
      {reviews.length > 0 && <section className="heard"><div className="between"><h2><svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3.5c5.2 0 9.3 3.3 9.3 7.6s-4.1 7.6-9.3 7.6c-1.3 0-2.5-.2-3.6-.6L3.6 20.5l1.2-4.2c-1.3-1.4-2.1-3.2-2.1-5.2 0-4.3 4.1-7.6 9.3-7.6zM12 7.7l1.1 2.2 2.4.3-1.7 1.7.4 2.4-2.2-1.1-2.2 1.1.4-2.4-1.7-1.7 2.4-.3z" /></svg>{t('cv.list')} <span>({reviews.length})</span></h2>{reviews.length > 1 && <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('ck.fold') : t('ck.see_all')} <ChevronRight size={18} aria-hidden /></button>}</div>{(all ? reviews : reviews.slice(0, 1)).map((r: Row) => <Review key={r.id} r={r} />)}</section>}
      <div className="dock">{boot.check.open ? <Link className="btn" to={`/book/${e.id}?${sp}`}><CalendarDays size={22} aria-hidden /> {t('ck.book')}</Link> : <Btn disabled>{t('ck.opening')}</Btn>}</div>
    </div> }}</Load></Page>
}
