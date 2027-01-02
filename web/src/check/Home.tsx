import { ArrowRight, BadgeCheck, Calendar, CalendarDays, CarFront, Check, ChevronDown, ChevronRight, ClipboardCheck, Engine, Star, Ticket, TriangleAlert, UserRound, UsersRound, Wallet, Wrench, Zap } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type UIEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { fileUrl, isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { Page, BellLink } from '../shell.tsx'
import { Btn, Load } from '../ui.tsx'
import { Face } from './Experts.tsx'
import { BookingCard, Head } from './Bookings.tsx'
import hero from './hero.webp'
import icons from './quick.webp'
import carIcon from './showroom/icon.webp'
import car3d from './showroom/banner.webp'
import { once, seen } from './showroom/visits.ts'
import './showroom/banner.css'
import { Brand } from './Brand.tsx'
import { ModePick } from './Mode.tsx'
import { MakePick } from './MakePick.tsx'
import car from './parts/car.webp'
import engine from './parts/engine.webp'
import paint from './parts/paint.webp'
import cabin from './parts/cabin.webp'
import under from './parts/under.webp'
import accompany from './parts/mode_accompany.webp'
import proxy from './parts/mode_proxy.webp'
import tire from './parts/tire.webp'
import { ReviewStrip } from './Reviews.tsx'
import { RegionField } from './Where.tsx'
import { readTrip, saveTrip, tripQuery } from './trip.ts'
import { CLASS_MARK } from '../../../shared/check.ts'

export const useCatalog = () => useApi('/check/catalog')

/** 지역을 도시별로 묶은 선택 상자. ids를 주면 그 지역만 보여 준다 */
export function RegionSelect({ value, onChange, ids, blank, ...p }: { value: string; onChange: (v: string) => void; ids?: number[]; blank?: string } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'>) {
  const { t, L, boot } = useApp()
  const list = boot.regions.filter((r: Row) => !ids || ids.includes(r.id))
  return <select name="region" {...p} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{blank ?? t('ck.pick_region')}</option>{['HCM', 'HN'].map((c) => { const rs = list.filter((r: Row) => r.city === c); return rs.length > 0 && <optgroup key={c} label={t(`ck.city_${c.toLowerCase()}`)}>{rs.map((r: Row) => <option key={r.id} value={r.id}>{L(r, 'name')}</option>)}</optgroup> })}</select>
}
/** 할인 중이면 정상가에 줄을 긋고 할인가를 파랗게 보인다 */
export function Cost({ price, regular }: { price: number; regular?: number | null }) {
  const { t, money } = useApp()
  return regular ? <span className="deal"><del><span className="sr">{t('ck.regular')} </span>{money(regular)}</del><b><span className="sr">{t('ck.deal')} </span>{money(price)}</b></span> : <b>{money(price)}</b>
}
/** 할인하는 등급과 금액. 등급마다 금액이 다르면 가장 큰 금액을 '최대'로 적는다 */
function usePromo(d: Row | null | undefined) {
  const { t, money, date } = useApp(), cut = d?.promo ? d.classes.filter((c: Row) => c.regular) : [], off = cut.map((c: Row) => c.regular - c.price)
  if (!d?.promo || !cut.length) return null
  const top = Math.max(...off), marks = cut.map((c: Row) => CLASS_MARK[c.code]), all = Object.values(CLASS_MARK) as string[], row = marks.length > 1 && all.indexOf(marks.at(-1)) - all.indexOf(marks[0]) === marks.length - 1
  const v = off.every((x: number) => x === top) ? money(top) : t('ck.promo_max', { v: money(top) }), range = row ? marks[0] + t('ck.promo_to') + marks.at(-1) : marks.join(', ')
  return { cut: t('ck.promo_cut', { v }), badge: t('ck.promo_badge', { range, v }), line: t('ck.promo_line', { range, v }), note: d.promo.until ? t('ck.promo_until', { date: date(d.promo.until) }) : t('ck.promo_note') }
}
/** 홈 배너 바로 아래의 할인 줄. 누르면 가격표로 간다. 불러오는 동안에도 자리를 잡아 화면이 밀리지 않게 한다 */
function HomePromo() {
  const { t } = useApp(), q = useCatalog(), p = usePromo(q.data)
  return p ? <Link className="ipromo" to="/price"><Ticket size={28} strokeWidth={1.8} aria-hidden /><span className="what">{t('ck.promo_open')} <b>{p.cut}</b></span><span className="see">{t('ck.promo_see')}<ChevronRight size={20} aria-hidden /></span></Link> : q.data || q.error ? null : <span className="ipromo wait" aria-hidden />
}
/** 고른 차의 차급과 검수비. 가격이 없는 차급은 따로 문의받는다 */
export function ClassPrice({ m, c }: { m: Row; c: Row }) {
  const { t, L } = useApp()
  return <p className="carprice" role="status"><i>{CLASS_MARK[c.code]}</i><span><b>{L(c, 'name')}</b>{m.ev && <small className="ev"><Zap size={13} aria-hidden /> {t('ck.ev_only')}</small>}</span>{c.price == null ? <Link className="link" to="/support">{t('ck.contact')}</Link> : <span className="sum"><Cost price={c.price} regular={c.regular} /><small>{t('ck.travel_apart')}</small></span>}</p>
}
/** 제조사를 고르면 모델이 열린다 */
export function ModelSelect({ models, classes, value, onChange, required, bare }: { bare?: boolean; models: Row[]; classes?: Row[]; value: string; onChange: (id: string) => void; required?: boolean }) {
  const { t } = useApp()
  const picked = models.find((m) => String(m.id) === value)
  const [make, setMake] = useState('')
  const now = picked?.make ?? make
  const makes = useMemo(() => [...new Set(models.map((m) => m.make as string))], [models])
  return <>
    <div className="field"><span className={bare ? 'sr' : undefined}>{t('f.make')}</span><MakePick required={required} makes={makes} value={now} blank={t('ck.pick_make')} onChange={(m) => { setMake(m); onChange('') }} /></div>
    <label className="field">{bare ? <span className="sr">{t('f.model')}</span> : t('f.model')}<select name="model" required={required || !!now} disabled={!now} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{t('ck.pick_model')}</option>{models.filter((m) => m.make === now).map((m) => <option key={m.id} value={m.id}>{m.model}</option>)}</select></label>
    {picked && classes && <ClassPrice m={picked} c={classes.find((c) => c.code === picked.class)!} />}
  </>
}
/** 칸 안의 안내가 제목을 겸한다. 제목은 화면 낭독기만 읽는다 */
export function Finder({ title }: { title?: string }) {
  const { t } = useApp()
  const nav = useNavigate()
  const cat = useCatalog()
  const [v, setV] = useState<Row>(readTrip), set = (x: Row) => setV(saveTrip(x))
  const go = (e: FormEvent) => {
    e.preventDefault()
    const s = tripQuery(v)
    nav('/experts?' + (s.size ? s : 'all=1'))
  }
  return <form className="finder" onSubmit={go}>{title && <h2>{title}</h2>}
    <ModePick bare value={v.mode} onChange={(mode) => set({ mode })} />
    <ModelSelect bare classes={cat.data?.classes} models={cat.data?.models ?? []} value={v.model} onChange={(model) => set({ model })} />
    <RegionField bare label={t('ck.where')} value={v.region} onChange={(region) => set({ region })} />
    <label className="field"><span className="sr">{t('ck.when')}</span><span className={'datebox' + (v.date ? '' : ' empty')}><input type="date" name="date" min={isoDay()} max={isoDay(60)} value={v.date} onChange={(e) => set({ date: e.target.value })} />{!v.date && <span className="ph" aria-hidden>{t('ck.pick_when')}</span>}<Calendar size={20} strokeWidth={1.8} aria-hidden /></span></label>
    <Btn type="submit">{t('ck.find')}</Btn>
  </form>
}

/** 검수 항목: 자동차 사진 위 번호의 위치(%)와 부품 사진. 순서가 곧 번호다 */
const POINTS = [['engine', 16.9, 33.9, engine], ['paint', 40.7, 49.3, paint], ['cabin', 59.5, 18.7, cabin], ['under', 50.2, 75.6, under], ['tire', 79.8, 77.3, tire]] as const
function CarParts() {
  const { t } = useApp()
  const [on, setOn] = useState<string>('engine')
  const tabs = useRef<HTMLDivElement>(null)
  const pick = (k: string, i: number) => {
    setOn(k)
    const row = tabs.current, b = row?.children[i] as HTMLElement | undefined
    if (row && b) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' })
  }
  return <div className="parts">
    <div className="carmap" role="group" aria-label={t('ck.map_label')}><img src={car} width={1095} height={422} alt="" />
      {POINTS.map(([k, x, y], i) => <button type="button" key={k} style={{ left: x + '%', top: y + '%' }} aria-pressed={on === k} aria-label={`${i + 1}. ${t(`ck.pt_${k}`)}`} onClick={() => pick(k, i)}><i>{i + 1}</i></button>)}
    </div>
    <div className="ptabs" ref={tabs} role="group" aria-label={t('ck.looks')}>{POINTS.map(([k], i) => <button type="button" key={k} aria-pressed={on === k} onClick={() => pick(k, i)}>{t(`ck.pt_${k}`)}</button>)}</div>
    <div className="part">{POINTS.map(([k, , , src]) => <img key={k} src={src} width={400} height={320} alt="" hidden={on !== k} />)}<p aria-live="polite"><b>{t(`ck.pt_${on}`)}</b>{t(`ck.pt_${on}_d`)}</p></div>
  </div>
}
function Prices({ d }: { d: Row }) {
  const { t, L, money } = useApp()
  const promo = usePromo(d)
  return <><div className="classhead"><h2>{t('ck.class_prices')}</h2>{promo && <span className="off">{promo.badge}</span>}</div><table className="tariff classes"><tbody>{d.classes.map((c: Row) => <tr key={c.code}><th scope="row"><i>{CLASS_MARK[c.code]}</i>{L(c, 'name')}</th><td>{c.price == null ? <Link className="link" to="/support">{t('ck.contact')}</Link> : <Cost price={c.price} regular={c.regular} />}</td></tr>)}
    {promo && <tr className="promo"><td><b>{t('ck.promo_title')}</b><span>{promo.line}</span><small>※ {promo.note}</small></td></tr>}
    {d.contractPrice != null && <tr><th scope="row"><span>{t('ck.contract')}<small>{t('ck.contract_d')}</small></span></th><td>+{money(d.contractPrice)}</td></tr>}</tbody></table><p className="note">{t('ck.travel_note')}</p></>
}
/** 차급마다 어떤 차가 들어가는지. 가격표에는 넣지 않고 따로 펼쳐 본다 */
function ClassCars({ d }: { d: Row }) {
  const { t, L } = useApp()
  return <section className="classcars"><h2>{t('ck.class_cars')}</h2><p className="muted">{t('ck.class_cars_d')}</p>{d.classes.map((c: Row) => {
    const list = d.models.filter((m: Row) => m.class === c.code), makes = [...new Set(list.map((m: Row) => m.make as string))] as string[]
    return <details key={c.code}><summary><i>{CLASS_MARK[c.code]}</i><b>{L(c, 'name')}</b><span className="muted">{t('ck.n_models', { n: list.length })}</span><ChevronDown size={22} strokeWidth={1.8} aria-hidden /></summary>
      <dl>{makes.map((k) => <div key={k}><dt><Brand name={k} /></dt><dd>{list.filter((m: Row) => m.make === k).map((m: Row) => <span key={m.id}>{m.model}{m.ev && <Zap size={14} aria-label={t('ck.ev_cars')} />}</span>)}</dd></div>)}</dl></details>
  })}<p className="note">{t('ck.class_missing')} <Link className="link" to="/support">{t('ck.contact')}</Link></p></section>
}
export const Steps = () => { const { t } = useApp(); return <ol className="steps">{[1, 2, 3, 4, 5].map((n) => <li key={n}><div><b>{t(`ck.step${n}`)}</b><span>{t(`ck.step${n}_d`)}</span></div></li>)}</ol> }

/** 진행 중인 예약. 앱을 다시 열었을 때 가장 먼저 찾는 것이라 맨 위에 둔다 */
function Ongoing() {
  const { t } = useApp()
  const q = useApi<Row[]>('/check/bookings')
  const live = (q.data ?? []).filter((b) => !['completed', 'cancelled', 'no_show'].includes(b.status))
  if (!live.length) return null
  return <div className="block"><div className="blockhead"><h2>{t('ck.ongoing')}</h2><Link to="/bookings">{t('ck.see_all')}<ChevronRight size={18} aria-hidden /></Link></div><BookingCard b={live[0]} /></div>
}
const FILTERS = { all: () => true, ev: (e: Row) => e.ev, hcm: (e: Row) => e.regions?.some((r: Row) => r.city === 'HCM'), hn: (e: Row) => e.regions?.some((r: Row) => r.city === 'HN') } as const
const FILTER_NAME = { all: 'ck.f_all', ev: 'ck.sees_ev', hcm: 'ck.city_hcm', hn: 'ck.city_hn' } as const
function ExpertStrip() {
  const { t } = useApp()
  const q = useApi('/check/experts')
  const [f, setF] = useState<keyof typeof FILTERS>('all')
  return <div className="block xblock"><div className="blockhead"><h2>{t('ck.approved')}</h2><Link to="/experts?all=1">{t('ck.see_all')}<ChevronRight size={18} aria-hidden /></Link></div><p className="why">{t('ck.approved_d')}</p>
    <Load q={q}>{(d) => { const list = d.experts.filter(FILTERS[f]).slice(0, 8); return <>
      <div className="pills" role="group" aria-label={t('ck.sort')}>{(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((k) => <button type="button" key={k} aria-pressed={f === k} onClick={() => setF(k)}>{k === 'ev' && <Zap size={17} fill="currentColor" aria-hidden />}{t(FILTER_NAME[k])}</button>)}</div>
      {list.length ? <Slides key={f} list={list} /> : <p className="state">{t('ck.no_experts_yet')}</p>}</> }}</Load></div>
}
/** 옆으로 넘기는 전문가 카드. 점 하나가 카드 두 장이다 */
function Slides({ list }: { list: Row[] }) {
  const { t } = useApp(), [at, setAt] = useState(0), pages = Math.ceil(list.length / 2)
  const move = (e: UIEvent<HTMLElement>) => { const x = e.currentTarget, room = x.scrollWidth - x.clientWidth; setAt(room > 0 ? Math.round(x.scrollLeft / room * (pages - 1)) : 0) }
  return <><div className={'xstrip' + (list.length < 3 ? ' few' : '')} onScroll={move}>{list.map((e) => { const names = e.name.split(' '), s = e.stats
    return <Link key={e.id} className="xcard" to={`/experts/${e.id}`}><Face e={e} />
      <b className="xname">{names.slice(0, -1).join(' ')} <span>{names.at(-1)} <BadgeCheck size={20} aria-label={t('ck.passed')} /></span></b>
      <span className="years">{t('ck.card_years', { n: e.career_years }).split(/(\d+(?: ?năm|년)?)/).map((x, i) => i % 2 ? <b key={i}>{x}</b> : x)}</span>
      {s.reviews > 0 ? <span className="xscore"><Star size={17} aria-hidden /> <b>{Number(s.rating).toFixed(1)}</b> ({t('ck.n_reviews', { n: s.reviews })})</span> : <span className="xnew">{t('cv.new')}</span>}
      <span className="more">{t('ck.profile')}</span></Link> })}</div>
    {pages > 1 && <div className="rdots xdots" aria-hidden>{Array.from({ length: pages }, (_, i) => <i key={i} className={i === at ? 'on' : ''} />)}</div>}</>
}
export default function Home() {
  const { t, me, boot } = useApp(), banner = useRef<HTMLAnchorElement>(null), own3d = boot.check?.banner3d as string | null
  // 체험 배너가 화면에 들어온 방문을 한 번 센다
  useEffect(() => { const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { o.disconnect(); if (once('home')) seen('home', 'home') } }, { threshold: .4 }); if (banner.current) o.observe(banner.current); return () => o.disconnect() }, [])
  document.title = 'MOBIRO CHECK'
  const quick = [['/showroom', 'ck.q_showroom', -1], ['/example', 'ck.q_example', 0], ['/price', 'ck.q_price', 1], ['/guide', 'ck.q_guide', 2], ['/support', 'ck.q_support', 4]] as const
  return <main className="home">
    <header className="top"><b className="logo">MOBIRO <span>CHECK</span></b><Link to="/me" className={'topacct' + (me ? '' : ' in')}>{me ? <><i aria-hidden><UserRound size={18} strokeWidth={2} /></i><span><b>{me.name}</b><small>{t('ck.signed_in')}</small></span></> : <b>{t('login')}</b>}</Link>{me && <BellLink />}</header>
    {me && <Ongoing />}
    <div className="intro"><img src={hero} width={2000} height={667} alt="" /><div><b className="hmark">MOBIRO CHECK</b><h1>{t('ck.hero')}</h1><p>{t('ck.hero_sub')}</p></div></div>
    <HomePromo />
    <Finder title={t('ck.finder')} />
    <nav className="quick" aria-label={t('ck.quick')}>{quick.map(([to, k, i]) => <Link key={k} to={to}>{i < 0 ? <><i className="car3d" style={{ backgroundImage: `url(${carIcon})` }} aria-hidden /><em>{t('sr.new')}</em></> : <i style={{ backgroundImage: `url(${icons})`, backgroundPositionX: `${i * 25}%` }} aria-hidden />}<span>{t(k)}</span></Link>)}</nav>
    <section className="ways"><h2>{t('ck.modes')}</h2>{([['accompany', UsersRound], ['proxy', ClipboardCheck]] as const).map(([m, I]) => <div key={m}><i aria-hidden><I size={22} strokeWidth={1.8} /></i><span><b>{t(`ck.mode_${m}`)}</b><span className="small muted">{t(`ck.mode_${m}_d`)}</span></span></div>)}</section>
    <Link className="try3d" to="/showroom" ref={banner}><div><h2>{t('sr.b_title')}</h2><p>{t('sr.b_d')}</p><span className="go">{t('sr.b_go')} <ArrowRight size={16} aria-hidden /></span></div><span className="shot" aria-hidden><img src={own3d ? fileUrl(own3d) : car3d} width={1100} height={620} alt="" loading="lazy" />{!own3d && ([['ok', 44.5, 33], ['caution', 57.5, 52], ['repair', 41, 74]] as const).map(([l, x, y]) => <i key={l} className={'lv ' + l} style={{ left: x + '%', top: y + '%' }}>{l === 'ok' ? <Check size={11} strokeWidth={3} /> : l === 'caution' ? <TriangleAlert size={11} strokeWidth={2.4} /> : <Wrench size={11} strokeWidth={2.4} />}</i>)}</span></Link>
    <ReviewStrip />
    <ExpertStrip />
    <div className="cards">
      <section><h2>{t('ck.how')}</h2><Steps /></section>
      <section><h2>{t('ck.looks')}</h2><CarParts /></section>
      <div className="faq"><h2>{t('ck.faq')}</h2><section>{[1, 2, 3, 4, 5].map((n) => <details key={n}><summary>{t(`ck.q${n}`)}<ChevronDown size={22} strokeWidth={1.8} aria-hidden /></summary><p>{t(`ck.a${n}`)}</p></details>)}</section></div>
    </div>
    <footer className="cfoot"><Link to="/guide">{t('ck.guide')}</Link><Link to="/support">{t('support')}</Link><Link to="/legal">{t('legal')}</Link><a href={`/expert`}>{t('ck.for_experts')}</a></footer>
  </main>
}
/** 취소 시점별 환불. 입금 전 확인 화면과 환불 규정 화면이 함께 쓴다 */
export function RefundRules({ who = 'me' }: { who?: 'me' | 'expert' }) {
  const { t, money } = useApp()
  const q = useCatalog()
  // 수수료를 모르는 채로 '100% 환불'이라고 보이면 안 된다
  return <Load q={q}>{({ cancelFee: fee }) => <dl className="rrules">{(who === 'me' ? ['full', 'fee', 'none'] : ['expert']).map((k) => <div key={k}><dt>{t(`ck.rf_${k}`)}</dt><dd>{t(`ck.rf_${k === 'none' ? 'zero' : k === 'fee' && fee ? 'minus' : 'all'}`, { fee: money(fee ?? 0) })}</dd></div>)}</dl>}</Load>
}
export function PriceList() {
  const { t } = useApp()
  const q = useCatalog()
  const [model, setModel] = useState<string>(() => readTrip().model)
  return <Page title={t('ck.price')}><Load q={q}>{(d) => <><section className="mycar"><h2>{t('ck.my_price')}</h2><div className="form"><ModelSelect models={d.models} classes={d.classes} value={model} onChange={(id) => { setModel(id); saveTrip({ model: id }) }} /></div></section>
    <section><Prices d={d} /></section><ClassCars d={d} />
    <section><Link className="btn wide" to="/experts">{t('ck.find')}</Link></section></>}</Load></Page>
}
export function Refund() {
  const { t } = useApp()
  return <Page title={t('ck.refund_rules')}><div className="refunds">
    <article><Head icon={CalendarDays}>{t('ck.rf_me')}</Head><RefundRules /></article>
    <article><Head icon={UserRound}>{t('ck.rf_pro')}</Head><RefundRules who="expert" /></article>
    <article><Head icon={Wallet}>{t('ck.rf_pay')}</Head><p>{t('ck.rf_pay_d')}</p><p>{t('ck.rf_know1')} {t('ck.rf_know2')}</p></article>
  </div></Page>
}
/** 아이콘 묶음에 없는 검수 항목의 선 그림. 24칸 기준 */
const LINES: Record<string, string> = {
  cabin: 'M15 3h2a1.5 1.5 0 0 1 1.5 1.7l-.2 1.3h-3.6l-.3-1.5A1.3 1.3 0 0 1 15 3zM14.7 6 12.5 15H6a2.5 2.5 0 0 0-2.5 2.5V20h13a2 2 0 0 0 2-1.7L20 8a2 2 0 0 0-2-2z',
  under: 'M3.5 6h2A1.5 1.5 0 0 1 7 7.5v9A1.5 1.5 0 0 1 5.5 18h-2A1.5 1.5 0 0 1 2 16.5v-9A1.5 1.5 0 0 1 3.5 6zM18.5 6h2A1.5 1.5 0 0 1 22 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-2a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 18.5 6zM7 12h3M14 12h3M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0z',
  tire: 'M2.5 12a9.5 9.5 0 1 0 19 0 9.5 9.5 0 1 0-19 0zM6 12a6 6 0 1 0 12 0 6 6 0 1 0-12 0zM10.5 12a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0zM12 10.5V6M13.43 11.54l4.28-1.39M12.88 13.21l2.65 3.64M11.12 13.21l-2.65 3.64M10.57 11.54 6.29 10.15',
}
export function Guide() {
  const { t } = useApp()
  return <Page title={t('ck.guide')}><div className="howto">
    <h2>{t('ck.modes')}</h2>
    <div className="gmodes">{([['accompany', accompany, 345, 204], ['proxy', proxy, 220, 220]] as const).map(([m, src, w, h]) => <div key={m} className={m}><img src={src} width={w} height={h} alt="" /><b>{t(`ck.mode_${m}`)}</b><p>{t(`ck.gm_${m}`)}</p></div>)}</div>
    <h2>{t('ck.looks')}</h2>
    <dl className="glooks">{POINTS.map(([k]) => <div key={k}><dt>{k === 'engine' ? <Engine strokeWidth={1.7} aria-hidden /> : k === 'paint' ? <CarFront strokeWidth={1.7} aria-hidden /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={LINES[k]} /></svg>}{t(`ck.pt_${k}`)}</dt><dd>{t(`ck.gd_${k}`)}</dd></div>)}</dl>
    <div className="gprep"><h2>{t('ck.prepare')}</h2><ul>{[1, 2, 3].map((n) => <li key={n}><Check size={22} strokeWidth={3} aria-hidden />{t(`ck.prep${n}`)}</li>)}</ul></div>
    <h2>{t('ck.refund_rules')}</h2>
    <div className="gprep"><RefundRules /><Link className="link" to="/refund">{t('ck.refund_more')}</Link></div>
    <Link className="btn wide" to="/experts">{t('ck.find')}</Link>
  </div></Page>
}
