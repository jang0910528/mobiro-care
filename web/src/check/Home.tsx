import { Calendar, ChevronDown, ChevronRight, ClipboardCheck, UsersRound, Zap } from 'lucide-react'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { Page, BellLink } from '../shell.tsx'
import { Btn, Lang, Load, Stars } from '../ui.tsx'
import { Face } from './Experts.tsx'
import { BookingCard } from './Bookings.tsx'
import hero from './hero.webp'
import icons from './quick.webp'
import { Brand } from './Brand.tsx'
import car from './parts/car.webp'
import engine from './parts/engine.webp'
import paint from './parts/paint.webp'
import cabin from './parts/cabin.webp'
import under from './parts/under.webp'
import tire from './parts/tire.webp'
import { CLASS_MARK } from '../../../shared/check.ts'

export const useCatalog = () => useApi('/check/catalog')

/** 지역을 도시별로 묶은 선택 상자. ids를 주면 그 지역만 보여 준다 */
export function RegionSelect({ value, onChange, ids, blank, ...p }: { value: string; onChange: (v: string) => void; ids?: number[]; blank?: string } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'>) {
  const { t, L, boot } = useApp()
  const list = boot.regions.filter((r: Row) => !ids || ids.includes(r.id))
  return <select name="region" {...p} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{blank ?? t('ck.pick_region')}</option>{['HCM', 'HN'].map((c) => { const rs = list.filter((r: Row) => r.city === c); return rs.length > 0 && <optgroup key={c} label={t(`ck.city_${c.toLowerCase()}`)}>{rs.map((r: Row) => <option key={r.id} value={r.id}>{L(r, 'name')}</option>)}</optgroup> })}</select>
}
/** 고른 차의 차급과 검수비. 가격이 없는 차급은 따로 문의받는다 */
function ClassPrice({ m, c }: { m: Row; c: Row }) {
  const { t, L, money } = useApp()
  return <p className="carprice" role="status"><i>{CLASS_MARK[c.code]}</i><span><b>{L(c, 'name')}</b>{m.ev && <small className="ev"><Zap size={13} aria-hidden /> {t('ck.ev_only')}</small>}</span>{c.price == null ? <Link className="link" to="/support">{t('ck.contact')}</Link> : <span className="sum"><b>{money(c.price)}</b><small>{t('ck.travel_apart')}</small></span>}</p>
}
/** 제조사를 고르면 모델이 열린다 */
export function ModelSelect({ models, classes, value, onChange, required }: { models: Row[]; classes?: Row[]; value: string; onChange: (id: string) => void; required?: boolean }) {
  const { t } = useApp()
  const picked = models.find((m) => String(m.id) === value)
  const [make, setMake] = useState('')
  const now = picked?.make ?? make
  const makes = useMemo(() => [...new Set(models.map((m) => m.make as string))], [models])
  return <>
    <label className="field">{t('f.make')}<select name="make" required={required} value={now} onChange={(e) => { setMake(e.target.value); onChange('') }}><option value="">{t('ck.pick_make')}</option>{makes.map((m) => <option key={m}>{m}</option>)}</select></label>
    <label className="field">{t('f.model')}<select name="model" required={required || !!now} disabled={!now} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{t('ck.pick_model')}</option>{models.filter((m) => m.make === now).map((m) => <option key={m.id} value={m.id}>{m.model}</option>)}</select></label>
    {picked && classes && <ClassPrice m={picked} c={classes.find((c) => c.code === picked.class)!} />}
  </>
}
export function Finder({ init = {}, title, done }: { init?: Row; title?: string; done?: () => void }) {
  const { t } = useApp()
  const nav = useNavigate()
  const cat = useCatalog()
  const [v, setV] = useState<Row>({ model: '', region: '', date: '', ...init })
  const go = (e: FormEvent) => {
    e.preventDefault()
    nav('/experts?' + new URLSearchParams(Object.entries(v).filter(([, x]) => x) as [string, string][]))
    done?.()
  }
  return <form className="finder" onSubmit={go}>{title && <h2>{title}</h2>}
    <ModelSelect classes={cat.data?.classes} models={cat.data?.models ?? []} value={v.model} onChange={(model) => setV({ ...v, model })} />
    <label className="field">{t('ck.where')}<RegionSelect value={v.region} onChange={(region) => setV({ ...v, region })} /></label>
    <label className="field">{t('ck.when')}<span className={'datebox' + (v.date ? '' : ' empty')}><input type="date" name="date" min={isoDay()} max={isoDay(60)} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />{!v.date && <span className="ph" aria-hidden>{t('ck.pick_date')}</span>}<Calendar size={20} strokeWidth={1.8} aria-hidden /></span></label>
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
  return <><table className="tariff classes"><tbody>{d.classes.map((c: Row) => <tr key={c.code}><th scope="row"><i>{CLASS_MARK[c.code]}</i>{L(c, 'name')}</th><td>{c.price == null ? <Link className="link" to="/support">{t('ck.contact')}</Link> : money(c.price)}</td></tr>)}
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
  return <div className="block"><div className="blockhead"><h2>{t('ck.ongoing')}</h2><Link to="/bookings">{t('ck.see_all')}<ChevronRight size={18} aria-hidden /></Link></div><BookingCard b={live[0]} next /></div>
}
const FILTERS = { all: () => true, ev: (e: Row) => e.ev, hcm: (e: Row) => e.regions?.some((r: Row) => r.city === 'HCM'), hn: (e: Row) => e.regions?.some((r: Row) => r.city === 'HN') } as const
const FILTER_NAME = { all: 'ck.f_all', ev: 'ck.sees_ev', hcm: 'ck.city_hcm', hn: 'ck.city_hn' } as const
function ExpertStrip() {
  const { t, money } = useApp()
  const q = useApi('/check/experts')
  const [f, setF] = useState<keyof typeof FILTERS>('all')
  return <div className="block"><div className="blockhead"><h2>{t('ck.approved')}</h2><Link to="/experts">{t('ck.see_all')}<ChevronRight size={18} aria-hidden /></Link></div><p className="why">{t('ck.approved_d')}</p>
    <Load q={q}>{(d) => { const list = d.experts.filter(FILTERS[f]).slice(0, 8); return <>
      <div className="pills" role="group" aria-label={t('ck.sort')}>{(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((k) => <button type="button" key={k} aria-pressed={f === k} onClick={() => setF(k)}>{t(FILTER_NAME[k])}</button>)}</div>
      {list.length ? <div className="xstrip">{list.map((e: Row) => <Link key={e.id} className="xcard" to={`/experts/${e.id}`}><span className="who"><Face e={e} /><span><b>{e.name}</b><span className="small muted">{t('ck.career_years', { n: e.career_years })}</span>
        <span className="small">{e.stats.reviews ? <Stars value={e.stats.rating} count={e.stats.reviews} /> : <span className="fresh">{t('cv.new')}</span>}</span></span></span>
        {e.brands.length > 0 && <span className="brands">{e.brands.slice(0, 3).map((b: string) => <i key={b}><Brand name={b} /></i>)}</span>}{e.price != null && <b className="amount">{money(e.price)}</b>}<span className="more">{t('ck.profile')}</span></Link>)}</div> : <p className="state">{t('ck.no_experts_yet')}</p>}</> }}</Load></div>
}
export default function Home() {
  const { t, me } = useApp()
  document.title = 'MOBIRO CHECK'
  const quick = [['/example', 'ck.q_example'], ['/price', 'ck.q_price'], ['/guide', 'ck.q_guide'], ['/refund', 'ck.q_refund'], ['/support', 'ck.q_support']] as const
  return <main className="home">
    <header className="top"><b className="logo">MOBIRO <span>CHECK</span></b><Lang short />{me && <BellLink />}</header>
    {me && <Ongoing />}
    <div className="intro"><img src={hero} width={719} height={408} alt="" /><div><h1>{t('ck.hero')}</h1><p>{t('ck.hero_sub')}</p></div></div>
    <Finder title={t('ck.finder')} />
    <nav className="quick" aria-label={t('ck.quick')}>{quick.map(([to, k], i) => <Link key={k} to={to}><i style={{ backgroundImage: `url(${icons})`, backgroundPositionX: `${i * 25}%` }} aria-hidden /><span>{t(k)}</span></Link>)}</nav>
    <section className="ways"><h2>{t('ck.modes')}</h2>{([['accompany', UsersRound], ['proxy', ClipboardCheck]] as const).map(([m, I]) => <div key={m}><i aria-hidden><I size={24} strokeWidth={1.8} /></i><span><b>{t(`ck.mode_${m}`)}</b><span className="small muted">{t(`ck.mode_${m}_d`)}</span></span></div>)}</section>
    <ExpertStrip />
    <div className="cards">
      <section><h2>{t('ck.how')}</h2><Steps /></section>
      <section><h2>{t('ck.looks')}</h2><CarParts /></section>
      <div className="faq"><h2>{t('ck.faq')}</h2><section>{[1, 2, 3, 4, 5].map((n) => <details key={n}><summary>{t(`ck.q${n}`)}<ChevronDown size={22} strokeWidth={1.8} aria-hidden /></summary><p>{t(`ck.a${n}`)}</p></details>)}</section></div>
    </div>
    <footer className="cfoot"><Link to="/guide">{t('ck.guide')}</Link><Link to="/support">{t('support')}</Link><Link to="/legal">{t('legal')}</Link><a href="/pro">{t('ck.for_experts')}</a></footer>
  </main>
}
export function RefundRules() {
  const { t, money } = useApp()
  const q = useCatalog()
  return <table className="tariff"><tbody>{(['full', 'fee', 'none', 'expert'] as const).map((k) => <tr key={k}><th scope="row">{t(`ck.rf_${k}`)}</th><td>{k === 'fee' ? (q.data?.cancelFee ? t('ck.rf_minus', { fee: money(q.data.cancelFee) }) : t('ck.rf_all')) : t(k === 'none' ? 'ck.rf_zero' : 'ck.rf_all')}</td></tr>)}</tbody></table>
}
export function PriceList() {
  const { t } = useApp()
  const q = useCatalog()
  const [model, setModel] = useState('')
  return <Page title={t('ck.price')}><Load q={q}>{(d) => <><section className="mycar"><h2>{t('ck.my_price')}</h2><div className="form"><ModelSelect models={d.models} classes={d.classes} value={model} onChange={setModel} /></div></section>
    <section><h2>{t('ck.class_prices')}</h2><Prices d={d} /></section><ClassCars d={d} />
    <section><Link className="btn wide" to={'/experts' + (model && `?model=${model}`)}>{t('ck.find')}</Link></section></>}</Load></Page>
}
export function Refund() {
  const { t } = useApp()
  return <Page title={t('ck.refund_rules')}><section><RefundRules /><p className="note">{t('ck.a4')}</p></section></Page>
}
export function Guide() {
  const { t } = useApp()
  return <Page title={t('ck.guide')}>
    <section><h2>{t('ck.modes')}</h2><div className="compare">{(['accompany', 'proxy'] as const).map((m) => <div key={m}><b>{t(`ck.mode_${m}`)}</b><p className="muted">{t(`ck.mode_${m}_d`)}</p></div>)}</div></section>
    <section><h2>{t('ck.looks')}</h2><dl className="info">{POINTS.map(([k]) => <div className="pair" key={k}><dt>{t(`ck.pt_${k}`)}</dt><dd>{t(`ck.pt_${k}_d`)}</dd></div>)}</dl></section>
    <section><h2>{t('ck.prepare')}</h2><ul className="plain">{[1, 2, 3].map((n) => <li key={n}>{t(`ck.prep${n}`)}</li>)}</ul></section>
    <section><Link className="btn wide" to="/experts">{t('ck.find')}</Link></section>
  </Page>
}
