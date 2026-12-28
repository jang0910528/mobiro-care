import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { Page, BellLink } from '../shell.tsx'
import { Btn, Lang, Load } from '../ui.tsx'
import { GradeMark } from './Report.tsx'
import { ExpertRow } from './Experts.tsx'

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

export default function Home() {
  const { t, me } = useApp()
  const ex = useApi('/check/example')
  const q = useApi('/check/experts')
  document.title = 'MOBIRO CHECK'
  return <main className="home">
    <div className="chero"><div className="chero-in">
      <div className="top"><b className="logo">MOBIRO <span>CHECK</span></b><Lang />{me && <BellLink />}</div>
      <div className="chero-grid"><div><h1>{t('ck.hero')}</h1><BodyMap /></div><Finder title={t('ck.finder')} /></div>
    </div></div>
    <section><h2>{t('ck.how')}</h2><Steps /><Link className="link" to="/guide">{t('ck.guide_more')}</Link></section>
    <section className="see-report"><div><h2>{t('cr.home')}</h2><p>{t('cr.home_d')}</p><Link className="btn line" to="/example">{t('cr.example_open')}</Link></div>{ex.data && <div><p className="sample">{t('cr.example')}</p><GradeMark r={ex.data.report.content.result} /></div>}</section>
    <section><h2>{t('ck.price')}</h2><Prices /></section>
    <section><h2>{t('ck.experts')}</h2><Load q={q}>{(d) => d.experts.length ? <><div className="experts-2">{d.experts.slice(0, 4).map((e: Row) => <ExpertRow key={e.id} e={e} to={`/experts/${e.id}`} />)}</div><Link className="link" to="/experts">{t('ck.all_experts')}</Link></> : <p className="muted">{t('ck.no_experts_yet')}</p>}</Load></section>
    <section className="faq"><h2>{t('ck.faq')}</h2>{[1, 2, 3, 4, 5].map((n) => <details key={n}><summary>{t(`ck.q${n}`)}</summary><p>{t(`ck.a${n}`)}</p></details>)}</section>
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
