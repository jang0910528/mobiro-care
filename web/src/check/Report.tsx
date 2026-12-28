import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { costOf, digest, type ReportItem, type Result } from '../../../shared/inspection.ts'
import { fileUrl, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Load } from '../ui.tsx'
import { ReportTools } from './Share.tsx'
import './report.css'

/** 등급: 정비사가 차에 분필로 표시하듯 노란 동그라미를 친다. 이유를 항상 함께 적는다 */
export function GradeMark({ r }: { r: Result }) {
  const { t } = useApp()
  const g = r.grade
  return <div className="grade"><svg viewBox="0 0 120 120" aria-hidden><path d="M88 22C62 4 24 14 13 44C3 74 24 106 60 109C94 111 115 84 109 53C104 27 78 11 47 17" /><text x="60" y="80">{g ?? '?'}</text></svg>
    <div><b className="verdict">{t(g ? `cr.g_${g.toLowerCase()}` : 'cr.g_hold')}</b><p>{g ? t('cr.score', { n: r.score.toLocaleString('vi-VN') }) : t('cr.hold_why', { n: r.counts.unknown })}</p>{r.caps.map((c) => <p key={c}>{t(`cr.cap_${c}`, { g: g ?? '' })}</p>)}</div>
    <dl>{(['defect', 'caution', 'unknown', 'ok', 'na'] as const).map((k) => <div key={k} className={k}><dt>{t(`cr.a_${k}`)}</dt><dd>{r.counts[k]}</dd></div>)}</dl></div>
}
const Pics = ({ ids, src }: { ids: string[]; src: (id: string) => string }) => ids.length > 0 && <div className="files">{ids.map((x) => <a key={x} className="thumb" href={src(x)} target="_blank" rel="noopener"><img src={src(x)} alt="" loading="lazy" /></a>)}</div>

/** 언어가 다른 글: 자동 번역이 있으면 원문과 함께, 없으면 어느 언어로 썼는지 알린다 */
function Said({ text, tr, from }: { text: string; tr?: string; from: string }) {
  const { t, lang } = useApp()
  if (!text) return null
  if (from === lang) return <p className="pre">{text}</p>
  return tr ? <><p className="pre">{tr} <small className="muted">{t('cr.auto')}</small></p><p className="pre small muted orig" lang={from}>{t('cr.original')} {text}</p></> : <p className="pre">{text} <small className="muted">{t(`cr.wrote_${from}`)}</small></p>
}
type View = { d: Row; onEdition?: (n: number) => void; src?: (id: string) => string }
function Report({ d, onEdition, src = fileUrl }: View) {
  const { t, L, lang, date, money } = useApp()
  const r = d.report, c = r.content, v = c.inspected_vehicle, x = digest(c.sections), changed = new Set<string>(d.changed), tr = d.translation?.lang === lang ? d.translation.texts : null
  const range = (c: [number, number] | null) => (c ? (c[0] === c[1] ? money(c[0]) : `${money(c[0])} ~ ${money(c[1])}`) : '')
  const item = (i: ReportItem) => <li key={i.code} className={'ritem ' + i.answer}><div className="between"><b>{L(i, 'name')}{changed.has(i.code) && <span className="mark">{t('cr.changed')}</span>}</b><span className="ans">{t(`cr.a_${i.answer}`)}</span></div>
    {i.phrases.length > 0 && <p>{i.phrases.map((p) => p[lang]).join(', ')}</p>}<Said text={i.note} tr={tr?.notes?.[i.code]} from={c.lang} />{costOf(i) && <p className="small">{t('cr.cost_one', { v: range(costOf(i)) })}</p>}<Pics ids={i.photos} src={src} /></li>
  const list = (rows: ReportItem[], none: string) => rows.length ? <ul className="ritems">{rows.map(item)}</ul> : <p className="muted">{none}</p>
  const trace = (code: 'frame' | 'flood') => { const s = x.traces[code]; return s && <div className="pair" key={code}><dt>{t(`cr.trace_${code}`)}</dt><dd>{s.found ? t('cr.trace_found', { n: s.found }) : t('cr.trace_none')}{s.miss > 0 && ` ${t('cr.trace_miss', { n: s.miss })}`}</dd></div> }
  const swapped = c.vehicle.model !== v.model || c.vehicle.year !== v.year || c.vehicle.fuel !== v.fuel
  return <article className="report">
    {d.example && <p className="sample">{t('cr.example')}</p>}
    <section><h2 className="carname">{v.make} {v.model} {v.year}</h2><p>{[c.odometer != null && `${c.odometer.toLocaleString('vi-VN')} km`, t('fuel.' + v.fuel), t('cr.inspected', { at: date(c.inspected_at) })].filter(Boolean).join(', ')}</p>
      {c.vehicle.mileage != null && c.odometer != null && c.vehicle.mileage !== c.odometer && <p className="note warn">{t('cr.km_differs', { a: c.vehicle.mileage.toLocaleString('vi-VN'), b: c.odometer.toLocaleString('vi-VN') })}</p>}
      {swapped && <p className="note warn">{t('cr.car_differs', { v: `${c.vehicle.make} ${c.vehicle.model} ${c.vehicle.year}, ${t('fuel.' + c.vehicle.fuel)}` })}</p>}
      {(r.private?.plate || r.private?.vin) && <p className="small muted">{[r.private.plate, r.private.vin].filter(Boolean).join(', ')}</p>}</section>
    <section><GradeMark r={c.result} /></section>
    {r.reason && <div className="next"><b>{t('cr.edition_why', { n: r.edition })}</b><Said text={r.reason} tr={tr?.reason} from={c.lang} />{d.changed.length > 0 && <span>{t('cr.changed_n', { n: d.changed.length })}</span>}</div>}
    <section><h2>{t('cr.must')}</h2>{list(x.must, t('cr.must_none'))}</section>
    {x.minor.length > 0 && <section><h2>{t('cr.minor')}</h2>{list(x.minor, '')}</section>}
    {x.unknown.length > 0 && <section><h2>{t('cr.unknown', { n: x.unknown.length })}</h2>{list(x.unknown, '')}</section>}
    <section><h2>{t('cr.cost')}</h2><p className="when">{x.cost ? range(x.cost) : t('cr.cost_none')}</p>{x.unpriced > 0 && <p className="note">{t('cr.cost_missing', { n: x.unpriced })}</p>}<p className="note">{t('cr.cost_note')}</p></section>
    <section><h2>{t('cr.traces')}</h2><dl className="info">{trace('frame')}{trace('flood')}</dl><p className="note">{t('cr.trace_note')}</p></section>
    <section><h2>{t('cr.opinion')}</h2><Said text={c.summary} tr={tr?.summary} from={c.lang} />{tr && <p className="note">{t('cr.auto_note')}</p>}</section>
    {c.base_photos.length > 0 && <section><h2>{t('cr.photos')}</h2><div className="carshots">{c.base_photos.map((p: Row) => <a key={p.file} href={src(p.file)} target="_blank" rel="noopener"><img src={src(p.file)} alt="" loading="lazy" /><span>{t(p.item === 'engine' && v.fuel === 'ev' ? 'cr.p_frunk' : `cr.p_${p.item}`)}</span></a>)}</div></section>}
    <section className="faq"><h2>{t('cr.all', { n: x.all.length })}</h2>{c.sections.map((s: Row) => { const bad = s.items.filter((i: Row) => ['defect', 'caution', 'unknown'].includes(i.answer)).length; return <details key={s.code}><summary>{L(s, 'name')} <span className="muted small">{s.items.length}{bad > 0 && `, ${t('cr.look_n', { n: bad })}`}</span></summary><ul className="ritems">{s.items.map(item)}</ul></details> })}</section>
    <section><h2>{t('cr.limits')}</h2><p className="note">{t('cr.limits_d')}</p>{!c.checklist.reviewed && <p className="note">{t('cr.unreviewed')}</p>}</section>
    {r.signature && <section className="signed"><svg viewBox="0 0 320 130" role="img" aria-label={t('cr.signature')}><path d={r.signature} /></svg><p><b>{r.signed_name}</b>, {date(r.at, { time: true })}</p><p className="small muted">{t('cr.signed')}</p><p className="small muted">{t('cr.edition', { n: r.edition })}, {t('cr.checklist_v', { n: c.checklist.version })}</p>
      {d.editions.length > 1 && onEdition && <label className="field">{t('cr.editions')}<select value={r.edition} onChange={(e) => onEdition(Number(e.target.value))}>{d.editions.map((e: Row) => <option key={e.edition} value={e.edition}>{t('cr.edition', { n: e.edition })}, {date(e.at)}</option>)}</select></label>}</section>}
  </article>
}
export const ReportView = ({ q, head, foot, ...p }: { q: ReturnType<typeof useApi>; head?: (d: Row) => ReactNode; foot?: ReactNode } & Omit<View, 'd'>) => <Load q={q}>{(d) => <>{head?.(d)}<Report d={d} {...p} />{foot}</>}</Load>
export function CustomerReport() {
  const { id } = useParams()
  const { t } = useApp()
  const [edition, setEdition] = useState(0)
  return <Page title={t('cr.title')}><ReportView q={useApi(`/check/bookings/${id}/report${edition ? `?edition=${edition}` : ''}`)} onEdition={setEdition} head={(d) => <ReportTools id={id!} edition={d.report.edition} />} /></Page>
}
export const ExampleReport = () => { const { t } = useApp(); return <Page title={t('cr.example_title')}><ReportView q={useApi('/check/example')} /></Page> }
export function DisputeView({ d }: { d: Row }) {
  const { t, date, money } = useApp()
  return <div className="dispute"><p className="small muted">{date(d.created_at, { time: true })}</p><p className="pre">{d.reason}</p>{d.photos.length > 0 && <div className="files">{d.photos.map((x: string) => <a key={x} className="thumb" href={`/api/files/${x}`} target="_blank" rel="noopener"><img src={`/api/files/${x}`} alt="" loading="lazy" /></a>)}</div>}
    {d.reply && <><h3>{t('cd.expert_reply')}</h3><p className="pre">{d.reply}</p></>}{d.outcome && <><h3>{t(`cd.out_${d.outcome}`)}{d.refund > 0 && ` ${money(d.refund)}`}</h3><p className="pre">{d.note}</p></>}</div>
}
