import { BookOpenText, ChevronRight, FileCheck2, MessageCircleQuestion, Tag, UserRoundCheck } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { Page, BellLink } from '../shell.tsx'
import { Btn, Lang, Load, Stars } from '../ui.tsx'
import { GradeMark } from './Report.tsx'
import { Face } from './Experts.tsx'
import { BookingCard, CarArt } from './Bookings.tsx'

export const useCatalog = () => useApi('/check/catalog')

/** 지역을 도시별로 묶은 선택 상자. ids를 주면 그 지역만 보여 준다 */
export function RegionSelect({ value, onChange, ids, ...p }: { value: string; onChange: (v: string) => void; ids?: number[] } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'>) {
  const { t, L, boot } = useApp()
  const list = boot.regions.filter((r: Row) => !ids || ids.includes(r.id))
  return <select name="region" {...p} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{t('ck.pick')}</option>{['HCM', 'HN'].map((c) => { const rs = list.filter((r: Row) => r.city === c); return rs.length > 0 && <optgroup key={c} label={t(`ck.city_${c.toLowerCase()}`)}>{rs.map((r: Row) => <option key={r.id} value={r.id}>{L(r, 'name')}</option>)}</optgroup> })}</select>
}
/** 제조사를 고르면 모델이 열린다 */
export function ModelSelect({ models, value, onChange, required }: { models: Row[]; value: string; onChange: (id: string) => void; required?: boolean }) {
  const { t } = useApp()
  const picked = models.find((m) => String(m.id) === value)
  const [make, setMake] = useState('')
  const now = picked?.make ?? make
  const makes = useMemo(() => [...new Set(models.map((m) => m.make as string))], [models])
  return <>
    <label className="field">{t('f.make')}<select name="make" required={required} value={now} onChange={(e) => { setMake(e.target.value); onChange('') }}><option value="">{t('ck.pick')}</option>{makes.map((m) => <option key={m}>{m}</option>)}</select></label>
    <label className="field">{t('f.model')}<select name="model" required={required || !!now} disabled={!now} value={value} onChange={(e) => onChange(e.target.value)}><option value="">{t('ck.pick')}</option>{models.filter((m) => m.make === now).map((m) => <option key={m.id} value={m.id}>{m.model}</option>)}</select></label>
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
    <ModelSelect models={cat.data?.models ?? []} value={v.model} onChange={(model) => setV({ ...v, model })} />
    <label className="field">{t('ck.where')}<RegionSelect value={v.region} onChange={(region) => setV({ ...v, region })} /></label>
    <label className="field">{t('ck.when')}<input type="date" name="date" min={isoDay()} max={isoDay(60)} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></label>
    <Btn type="submit">{t('ck.find')}</Btn>
  </form>
}

const POINTS = [['engine', 15, 54], ['paint', 38, 62], ['cabin', 55, 33], ['tire', 78, 80], ['under', 51, 85]] as const
function BodyMap() {
  const { t } = useApp()
  const [on, setOn] = useState<string>('paint')
  return <div>
    <div className="body-map" role="group" aria-label={t('ck.map_label')}>
      <svg viewBox="0 0 640 214" aria-hidden>
        <path className="skin" d="M46 168 C36 164 36 128 50 118 C62 110 104 106 152 102 C192 70 228 52 292 50 L372 50 C428 52 462 74 500 98 L572 108 C600 114 608 136 604 164 L544 168 A44 44 0 0 0 456 168 L194 168 A44 44 0 0 0 106 168 Z" />
        <path d="M176 100 C206 76 236 65 290 64 L290 102 Z M304 64 L370 64 C412 66 438 80 468 102 L304 102 Z M297 56 L297 164 M178 104 C172 128 184 150 198 164 M424 106 C430 126 440 136 446 142 M262 118 L280 118 M400 118 L418 118 M50 124 C64 122 76 124 84 130 L48 136 M604 128 L578 124" />
        <circle className="skin" cx="150" cy="170" r="34" /><circle cx="150" cy="170" r="17" /><circle className="skin" cx="500" cy="170" r="34" /><circle cx="500" cy="170" r="17" />
        <line x1="6" y1="206" x2="634" y2="206" />
      </svg>
      {POINTS.map(([k, x, y]) => <button type="button" key={k} style={{ left: x + '%', top: y + '%' }} aria-pressed={on === k} aria-label={t(`ck.pt_${k}`)} onClick={() => setOn(k)} />)}
    </div>
    <p className="point" aria-live="polite"><b>{t(`ck.pt_${on}`)}</b>{t(`ck.pt_${on}_d`)}</p>
  </div>
}
export function Prices() {
  const { t, L, money } = useApp()
  const q = useCatalog()
  return <Load q={q}>{(d) => <><table className="tariff"><tbody>{d.classes.map((c: Row) => <tr key={c.code}><th scope="row">{L(c, 'name')}<small>{d.models.filter((m: Row) => m.class === c.code).slice(0, 4).map((m: Row) => m.model).join(', ')}</small></th><td className={c.price == null ? 'soon' : ''}>{c.price == null ? t('ck.soon') : money(c.price)}</td></tr>)}
    {d.contractPrice != null && <tr><th scope="row">{t('ck.contract')}<small>{t('ck.contract_d')}</small></th><td>+{money(d.contractPrice)}</td></tr>}</tbody></table><p className="note">{t('ck.travel_note')}</p></>}</Load>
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
  return <div className="block"><div className="blockhead"><h2>{t('ck.experts')}</h2><Link to="/experts">{t('ck.see_all')}<ChevronRight size={18} aria-hidden /></Link></div>
    <Load q={q}>{(d) => { const list = d.experts.filter(FILTERS[f]).slice(0, 8); return <>
      <div className="pills" role="group" aria-label={t('ck.sort')}>{(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((k) => <button type="button" key={k} aria-pressed={f === k} onClick={() => setF(k)}>{t(FILTER_NAME[k])}</button>)}</div>
      {list.length ? <div className="xstrip">{list.map((e: Row) => <Link key={e.id} className="xcard" to={`/experts/${e.id}`}><Face e={e} /><b>{e.name}</b><span className="small muted">{t('ck.career_years', { n: e.career_years })}</span>
        <span className="small">{e.stats.reviews ? <Stars value={e.stats.rating} count={e.stats.reviews} /> : <span className="fresh">{t('cv.new')}</span>}</span>{e.brands.length > 0 && <span className="small muted clip">{e.brands.join(', ')}</span>}{e.price != null && <b className="amount">{money(e.price)}</b>}</Link>)}</div> : <p className="state">{t('ck.no_experts_yet')}</p>}</> }}</Load></div>
}
export default function Home() {
  const { t, me } = useApp()
  const ex = useApi('/check/example')
  document.title = 'MOBIRO CHECK'
  const quick = [['/experts', UserRoundCheck, 'ck.q_experts'], ['/example', FileCheck2, 'ck.q_example'], ['#price', Tag, 'ck.q_price'], ['/guide', BookOpenText, 'ck.q_guide'], ['/support', MessageCircleQuestion, 'ck.q_support']] as const
  return <main className="home">
    <header className="top"><b className="logo">MOBIRO <span>CHECK</span></b><Lang short />{me && <BellLink />}</header>
    {me && <Ongoing />}
    <div className="intro"><div className="intro-head"><h1>{t('ck.hero')}</h1><CarArt /></div><Finder title={t('ck.finder')} /></div>
    <nav className="quick" aria-label={t('ck.quick')}>{quick.map(([to, I, k]) => { const x = <><I size={30} strokeWidth={1.8} aria-hidden /><span>{t(k)}</span></>; return to[0] === '#' ? <a key={k} href={to}>{x}</a> : <Link key={k} to={to}>{x}</Link> })}</nav>
    <ExpertStrip />
    <div className="cards">
      <section><h2>{t('ck.how')}</h2><Steps /><Link className="btn soft wide" to="/guide">{t('ck.guide_more')}<ChevronRight size={18} aria-hidden /></Link></section>
      <section className="see-report"><h2>{t('cr.home')}</h2><p className="muted">{t('cr.home_d')}</p>{ex.data && <div className="sampled"><p className="tagline">{t('cr.example')}</p><GradeMark r={ex.data.report.content.result} /></div>}<Link className="btn soft wide" to="/example">{t('cr.example_open')}<ChevronRight size={18} aria-hidden /></Link></section>
      <section id="price"><h2>{t('ck.price')}</h2><Prices /></section>
      <section><h2>{t('ck.looks')}</h2><BodyMap /></section>
      <section className="faq"><h2>{t('ck.faq')}</h2>{[1, 2, 3, 4, 5].map((n) => <details key={n}><summary>{t(`ck.q${n}`)}</summary><p>{t(`ck.a${n}`)}</p></details>)}</section>
    </div>
    <footer className="cfoot"><Link to="/guide">{t('ck.guide')}</Link><Link to="/support">{t('support')}</Link><Link to="/legal">{t('legal')}</Link><a href="/pro">{t('ck.for_experts')}</a></footer>
  </main>
}
export function RefundRules() {
  const { t, money } = useApp()
  const q = useCatalog()
  return <table className="tariff"><tbody>{(['full', 'fee', 'none', 'expert'] as const).map((k) => <tr key={k}><th scope="row">{t(`ck.rf_${k}`)}</th><td>{k === 'fee' ? (q.data?.cancelFee ? t('ck.rf_minus', { fee: money(q.data.cancelFee) }) : t('ck.rf_all')) : t(k === 'none' ? 'ck.rf_zero' : 'ck.rf_all')}</td></tr>)}</tbody></table>
}
export function Guide() {
  const { t } = useApp()
  return <Page title={t('ck.guide')}>
    <section><h2>{t('ck.modes')}</h2><div className="compare">{(['accompany', 'proxy'] as const).map((m) => <div key={m}><b>{t(`ck.mode_${m}`)}</b><p className="muted">{t(`ck.mode_${m}_d`)}</p></div>)}</div></section>
    <section><h2>{t('ck.looks')}</h2><dl className="info">{POINTS.map(([k]) => <div className="pair" key={k}><dt>{t(`ck.pt_${k}`)}</dt><dd>{t(`ck.pt_${k}_d`)}</dd></div>)}</dl></section>
    <section><h2>{t('ck.price')}</h2><Prices /></section>
    <section><h2>{t('ck.refund_rules')}</h2><RefundRules /></section>
    <section><h2>{t('ck.prepare')}</h2><ul className="plain">{[1, 2, 3].map((n) => <li key={n}>{t(`ck.prep${n}`)}</li>)}</ul></section>
    <section><Link className="btn wide" to="/experts">{t('ck.find')}</Link></section>
  </Page>
}
