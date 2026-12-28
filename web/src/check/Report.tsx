import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import type { Result } from '../../../shared/inspection.ts'
import { fileUrl, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Load } from '../ui.tsx'
import './report.css'

/** 등급: 정비사가 차에 분필로 표시하듯 노란 동그라미를 친다. 이유를 항상 함께 적는다 */
export function GradeMark({ r }: { r: Result }) {
  const { t } = useApp()
  const g = r.grade
  return <div className="grade"><svg viewBox="0 0 120 120" aria-hidden><path d="M88 22C62 4 24 14 13 44C3 74 24 106 60 109C94 111 115 84 109 53C104 27 78 11 47 17" /><text x="60" y="80">{g ?? '?'}</text></svg>
    <div><b className="verdict">{t(g ? `cr.g_${g.toLowerCase()}` : 'cr.g_hold')}</b><p>{g ? t('cr.score', { n: r.score.toLocaleString('vi-VN') }) : t('cr.hold_why', { n: r.counts.unknown })}</p>{r.caps.map((c) => <p key={c}>{t(`cr.cap_${c}`, { g: g ?? '' })}</p>)}</div>
    <dl>{(['defect', 'caution', 'unknown', 'ok', 'na'] as const).map((k) => <div key={k} className={k}><dt>{t(`cr.a_${k}`)}</dt><dd>{r.counts[k]}</dd></div>)}</dl></div>
}
const Pics = ({ ids }: { ids: string[] }) => ids.length > 0 && <div className="files">{ids.map((x) => <a key={x} className="thumb" href={fileUrl(x)} target="_blank" rel="noopener"><img src={fileUrl(x)} alt="" loading="lazy" /></a>)}</div>

function Report({ d, onEdition }: { d: Row; onEdition?: (n: number) => void }) {
  const { t, L, lang, date, money } = useApp()
  const r = d.report, c = r.content, v = c.inspected_vehicle
  const all: Row[] = c.sections.flatMap((s: Row) => s.items), changed = new Set<string>(d.changed)
  const range = (i: Row) => { const a = i.cost_min ?? i.cost_max, b = i.cost_max ?? i.cost_min; return a == null ? '' : a === b ? money(a) : `${money(a)} ~ ${money(b)}` }
  const other = c.lang !== lang && <small className="muted">{t(`cr.wrote_${c.lang}`)}</small>
  const item = (i: Row, full = true) => <li key={i.code} className={'ritem ' + i.answer}><div className="between"><b>{L(i, 'name')}{changed.has(i.code) && <span className="mark">{t('cr.changed')}</span>}</b><span className="ans">{t(`cr.a_${i.answer}`)}</span></div>
    {full && <>{i.phrases.length > 0 && <p>{i.phrases.map((p: Row) => p[lang]).join(', ')}</p>}{i.note && <p className="pre">{i.note} {other}</p>}{range(i) && <p className="small">{t('cr.cost_one', { v: range(i) })}</p>}<Pics ids={i.photos} /></>}</li>
  const list = (rows: Row[], none: string) => rows.length ? <ul className="ritems">{rows.map((i) => item(i))}</ul> : <p className="muted">{none}</p>
  const must = all.filter((i) => i.answer === 'defect' && i.weight !== 'normal').sort((a, b) => Number(b.weight === 'safety') - Number(a.weight === 'safety'))
  const minor = all.filter((i) => i.answer === 'caution' || (i.answer === 'defect' && i.weight === 'normal')), unknown = all.filter((i) => i.answer === 'unknown')
  const priced = all.filter((i) => range(i)), sum = (k: string, k2: string) => priced.reduce((n, i) => n + (i[k] ?? i[k2]), 0), unpriced = all.filter((i) => i.answer === 'defect' && !range(i)).length
  const trace = (code: string) => {
    const s = c.sections.find((x: Row) => x.code === code)
    if (!s) return null
    const n = (a: string) => s.items.filter((i: Row) => i.answer === a).length, found = n('defect') + n('caution'), miss = n('unknown')
    return <div className="pair" key={code}><dt>{t(`cr.trace_${code}`)}</dt><dd>{found ? t('cr.trace_found', { n: found }) : t('cr.trace_none')}{miss > 0 && ` ${t('cr.trace_miss', { n: miss })}`}</dd></div>
  }
  const swapped = c.vehicle.model !== v.model || c.vehicle.year !== v.year || c.vehicle.fuel !== v.fuel
  return <article className="report">
    {d.example && <p className="sample">{t('cr.example')}</p>}
    <section><h2 className="carname">{v.make} {v.model} {v.year}</h2><p>{[c.odometer != null && `${c.odometer.toLocaleString('vi-VN')} km`, t('fuel.' + v.fuel), t('cr.inspected', { at: date(c.inspected_at) })].filter(Boolean).join(', ')}</p>
      {c.vehicle.mileage != null && c.odometer != null && c.vehicle.mileage !== c.odometer && <p className="note warn">{t('cr.km_differs', { a: c.vehicle.mileage.toLocaleString('vi-VN'), b: c.odometer.toLocaleString('vi-VN') })}</p>}
      {swapped && <p className="note warn">{t('cr.car_differs', { v: `${c.vehicle.make} ${c.vehicle.model} ${c.vehicle.year}, ${t('fuel.' + c.vehicle.fuel)}` })}</p>}
      {(r.private.plate || r.private.vin) && <p className="small muted">{[r.private.plate, r.private.vin].filter(Boolean).join(', ')}</p>}</section>
    <section><GradeMark r={c.result} /></section>
    {r.reason && <div className="next"><b>{t('cr.edition_why', { n: r.edition })}</b><span className="pre">{r.reason}</span>{d.changed.length > 0 && <span>{t('cr.changed_n', { n: d.changed.length })}</span>}</div>}
    <section><h2>{t('cr.must')}</h2>{list(must, t('cr.must_none'))}</section>
    {minor.length > 0 && <section><h2>{t('cr.minor')}</h2>{list(minor, '')}</section>}
    {unknown.length > 0 && <section><h2>{t('cr.unknown', { n: unknown.length })}</h2>{list(unknown, '')}</section>}
    <section><h2>{t('cr.cost')}</h2><p className="when">{priced.length ? `${money(sum('cost_min', 'cost_max'))} ~ ${money(sum('cost_max', 'cost_min'))}` : t('cr.cost_none')}</p>{unpriced > 0 && <p className="note">{t('cr.cost_missing', { n: unpriced })}</p>}<p className="note">{t('cr.cost_note')}</p></section>
    <section><h2>{t('cr.traces')}</h2><dl className="info">{trace('frame')}{trace('flood')}</dl><p className="note">{t('cr.trace_note')}</p></section>
    <section><h2>{t('cr.opinion')}</h2><p className="pre">{c.summary}</p>{other}</section>
    {c.base_photos.length > 0 && <section><h2>{t('cr.photos')}</h2><div className="carshots">{c.base_photos.map((p: Row) => <a key={p.file} href={fileUrl(p.file)} target="_blank" rel="noopener"><img src={fileUrl(p.file)} alt="" loading="lazy" /><span>{t(p.item === 'engine' && v.fuel === 'ev' ? 'cr.p_frunk' : `cr.p_${p.item}`)}</span></a>)}</div></section>}
    <section className="faq"><h2>{t('cr.all', { n: all.length })}</h2>{c.sections.map((s: Row) => { const bad = s.items.filter((i: Row) => ['defect', 'caution', 'unknown'].includes(i.answer)).length; return <details key={s.code}><summary>{L(s, 'name')} <span className="muted small">{s.items.length}{bad > 0 && `, ${t('cr.look_n', { n: bad })}`}</span></summary><ul className="ritems">{s.items.map((i: Row) => item(i))}</ul></details> })}</section>
    <section><h2>{t('cr.limits')}</h2><p className="note">{t('cr.limits_d')}</p>{!c.checklist.reviewed && <p className="note">{t('cr.unreviewed')}</p>}</section>
    <section className="signed"><svg viewBox="0 0 320 130" role="img" aria-label={t('cr.signature')}><path d={r.signature} /></svg><p><b>{r.signed_name}</b>, {date(r.at, { time: true })}</p><p className="small muted">{t('cr.signed')}</p><p className="small muted">{t('cr.edition', { n: r.edition })}, {t('cr.checklist_v', { n: c.checklist.version })}</p>
      {d.editions.length > 1 && onEdition && <label className="field">{t('cr.editions')}<select value={r.edition} onChange={(e) => onEdition(Number(e.target.value))}>{d.editions.map((e: Row) => <option key={e.edition} value={e.edition}>{t('cr.edition', { n: e.edition })}, {date(e.at)}</option>)}</select></label>}</section>
  </article>
}
export const ReportView = ({ q, onEdition, foot }: { q: ReturnType<typeof useApi>; onEdition?: (n: number) => void; foot?: ReactNode }) => <Load q={q}>{(d) => <><Report d={d} onEdition={onEdition} />{foot}</>}</Load>
export function CustomerReport() {
  const { id } = useParams()
  const { t } = useApp()
  const [edition, setEdition] = useState(0)
  return <Page title={t('cr.title')}><ReportView q={useApi(`/check/bookings/${id}/report${edition ? `?edition=${edition}` : ''}`)} onEdition={setEdition} /></Page>
}
export const ExampleReport = () => { const { t } = useApp(); return <Page title={t('cr.example_title')}><ReportView q={useApi('/check/example')} /></Page> }
export function DisputeView({ d }: { d: Row }) {
  const { t, date, money } = useApp()
  return <div className="dispute"><p className="small muted">{date(d.created_at, { time: true })}</p><p className="pre">{d.reason}</p>{d.photos.length > 0 && <div className="files">{d.photos.map((x: string) => <a key={x} className="thumb" href={`/api/files/${x}`} target="_blank" rel="noopener"><img src={`/api/files/${x}`} alt="" loading="lazy" /></a>)}</div>}
    {d.reply && <><h3>{t('cd.expert_reply')}</h3><p className="pre">{d.reply}</p></>}{d.outcome && <><h3>{t(`cd.out_${d.outcome}`)}{d.refund > 0 && ` ${money(d.refund)}`}</h3><p className="pre">{d.note}</p></>}</div>
}
