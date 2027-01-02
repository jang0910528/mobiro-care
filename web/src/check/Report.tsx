import { Camera, ChevronDown, ChevronRight, CircleAlert, CircleCheck, CircleQuestionMark, FileText, Car as CarIcon, Info, Layers, MessageCircle, TriangleAlert, UserRound, Wrench } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { costOf, digest, SHARES, type ReportItem, type Result } from '../../../shared/inspection.ts'
import { fileUrl, useApi, useApp, type Row, textsIn } from '../lib.tsx'
import { LOCALE, say } from '../../../shared/lang.ts'
import { toBuy, todoText, type Todo } from '../../../shared/tobuy.ts'
import { Page } from '../shell.tsx'
import { Load } from '../ui.tsx'
import { GroupIcon, PartImage } from './parts.tsx'
import vios from './parts/vios.webp'
import { Coat } from './Coat.tsx'
import { paintOf } from '../../../shared/paint.ts'
import { ReportTools } from './Share.tsx'
import './report.css'
import { bookedCar, carTitle } from '../../../shared/check.ts'

/** 등급과 점수, 항목 수, 정상 항목 비율. 등급을 낮춘 이유를 항상 함께 적는다 */
export function GradeMark({ r, brief }: { r: Result; brief?: boolean }) {
  const { t, lang } = useApp()
  const g = r.grade, sum = SHARES.reduce((n, k) => n + r.counts[k], 0), fine = (r.counts.ok / (sum || 1)) * 100
  const num = (n: number) => n.toLocaleString(LOCALE[lang], { maximumFractionDigits: 1 })
  const why = [...(g ? [] : [t('cr.hold_why', { n: r.counts.unknown })]), ...r.caps.map((c) => t(`cr.cap_${c}`, { g: g ?? '' }))]
  return <div className={'grade g-' + (g ?? 'none').toLowerCase()}>
    <div className="gtop"><svg viewBox="0 0 120 120" aria-hidden><circle className="rail" cx="60" cy="60" r="52" />{g && <circle className="arc" cx="60" cy="60" r="52" pathLength={100} strokeDasharray={`${r.score} 100`} transform="rotate(-90 60 60)" />}<text x="60" y="80">{g ?? '?'}</text></svg><b className="verdict">{t(g ? `cr.g_${g.toLowerCase()}` : 'cr.g_hold')}</b>{g && <p className="points"><strong>{num(r.score)}</strong> {t('cr.of100')}</p>}</div>
    {why.length > 0 && <div className="gwhy">{why.map((x) => <p key={x}>{x}</p>)}</div>}
    {!brief && <><h3>{t('cr.result')} <small>{t('cr.total_n', { n: sum })}</small></h3>
    <dl>{(['defect', 'caution', 'unknown', 'ok', 'na'] as const).map((k) => <div key={k} className={k !== 'ok' && k !== 'na' && r.counts[k] ? 'some' : ''}><dt>{t(`cr.a_${k}`)}</dt><dd>{r.counts[k]}</dd></div>)}</dl>
    <p className="rate"><b>{t('cr.ok_rate')}</b><strong>{num(fine)}%</strong></p><div className="rail" aria-hidden><i style={{ width: `${fine}%` }} /></div></>}</div>
}
const Pics = ({ ids, src }: { ids: string[]; src: (id: string) => string }) => ids.length > 0 && <div className="files">{ids.map((x) => <a key={x} className="thumb" href={src(x)} target="_blank" rel="noopener"><img src={src(x)} alt="" loading="lazy" /></a>)}</div>

/** 결함의 자리와 측정값, 추가 점검이 필요한지 */
export function Facts({ i, spots }: { i: ReportItem; spots?: boolean }) { const { t } = useApp(); return <>{spots && !!i.spots?.length && <p>{t('cr.spots', { v: i.spots.map((p) => t(`sr.p_${p}`)).join(', ') })}</p>}{i.measure && <p>{t('cr.measure', { v: i.measure })}</p>}{i.recheck && <p className="again">{t('cr.recheck')}</p>}</> }
/** 찍지 못한 곳과 이유 */
export function Missed({ list }: { list?: Row[] }) { const { t } = useApp(); return list?.length ? <p className="small muted">{t('cr.skipped', { v: list.map((s) => `${t(`cr.p_${s.item}`)} (${t(`ci.skip_${s.reason}`)})`).join(', ') })}</p> : null }
/** 언어가 다른 글: 자동 번역이 있으면 원문과 함께, 없으면 어느 언어로 썼는지 알린다 */
export function Said({ text, tr, from }: { text: string; tr?: string; from: string }) {
  const { t, lang } = useApp()
  if (!text) return null
  if (from === lang) return <p className="pre">{text}</p>
  return tr ? <><p className="pre">{tr} <small className="muted">{t('cr.auto')}</small></p><p className="pre small muted orig" lang={from}>{t('cr.original')} {text}</p></> : <p className="pre">{text} <small className="muted">{t(`cr.wrote_${from}`)}</small></p>
}
/** 종합 의견. 번역이 있으면 번역만 먼저 보이고 원문은 접어 둔다 */
function Opinion({ text, tr, from }: { text: string; tr?: string; from: string }) {
  const { t, lang } = useApp()
  if (from === lang || !tr) return <div className="say"><Said text={text} from={from} /></div>
  return <><div className="say"><p className="pre">{tr}</p></div><p className="small muted">{t('cr.auto_note')}</p><details className="source"><summary>{t('cr.see_original')}<ChevronDown size={18} aria-hidden /></summary><p className="pre small muted orig" lang={from}>{text}</p></details></>
}
/** 구매 전 확인 사항: 할 일의 종류, 할 일, 전문가가 적은 근거 */
function ToBuy({ list, rest, why }: { list: Todo[]; rest: number; why: (i: ReportItem) => string }) {
  const { t, lang } = useApp(), [all, setAll] = useState(false), FIRST = 8
  // 숫자뿐인 메모는 그래프로 대신한다
  const graph = (x: Todo) => x.items[0]!.answer !== 'unknown' && !!paintOf(x.items[0]!)?.others
  return <><h3>{t('cr.tobuy')}</h3>{list.length ? <ul className="tobuy">{list.slice(0, all ? undefined : FIRST).map((x) => <li key={x.act + x.items[0]!.code} className={'act-' + x.act}><em>{t(`cr.act_${x.act}`)}</em><div><b>{todoText(x, lang, t)}</b>{why(x.items[0]!) && !(graph(x) && paintOf(x.items[0]!)?.bare) && <p>{why(x.items[0]!)}</p>}</div>{graph(x) && <Coat i={x.items[0]!} />}</li>)}</ul> : <p>{t('cr.tobuy_none')}</p>}
    {!all && list.length > FIRST && <button type="button" className="btn line wide" onClick={() => setAll(true)}>{t('cr.tobuy_more', { n: list.length - FIRST })}</button>}{rest > 0 && <p className="small muted">{t('cr.tobuy_rest', { n: rest })}</p>}</>
}
type View = { d: Row; onEdition?: (n: number) => void; src?: (id: string) => string }
export function Report({ d, onEdition, src = fileUrl }: View) {
  const { t, L, lang, date, money } = useApp()
  const r = d.report, c = r.content, v = c.inspected_vehicle, x = digest(c.sections), changed = new Set<string>(d.changed), tr = textsIn(d, lang)
  const range = (c: [number, number] | null) => (c ? (c[0] === c[1] ? money(c[0]) : `${c[0].toLocaleString('vi-VN')} ~ ${money(c[1])}`) : '')
  const buy = toBuy(c.sections), last = useRef<HTMLElement>(null)
  const noteOf = (i: ReportItem): string => (c.lang !== lang && tr?.notes?.[i.code]) || i.note
  /** 접힌 줄에 보일 한 줄 설명. 번역이 있으면 번역을 쓴다 */
  const brief = (i: ReportItem) => [i.phrases.map((p) => say(p, lang)).join(', '), noteOf(i)].filter(Boolean).join(' · ')
  const mark = (i: ReportItem) => changed.has(i.code) && <span className="mark">{t('cr.changed')}</span>
  const bad = (i: ReportItem) => i.answer === 'caution' || i.answer === 'defect'
  const more = (i: ReportItem) => <>{i.phrases.length > 0 && <p>{i.phrases.map((p) => say(p, lang)).join(', ')}</p>}<Facts i={bad(i) && paintOf(i) ? { ...i, measure: '' } : i} spots /><Said text={i.note} tr={tr?.notes?.[i.code]} from={c.lang} />{bad(i) && <Coat i={i} />}{costOf(i) && <p className="small">{t('cr.cost_one', { v: range(costOf(i)) })}</p>}<Pics ids={i.photos} src={src} /></>
  const item = (i: ReportItem) => <li key={i.code} className={'ritem ' + i.answer}><div className="between"><b>{L(i, 'name')}{mark(i)}</b><span className="ans">{t(`cr.a_${i.answer}`)}</span></div>{more(i)}</li>
  const group = new Map<string, string>(c.sections.flatMap((s: Row) => s.items.map((i: Row) => [i.code, s.code])))
  const issue = (i: ReportItem) => <details key={i.code} className={'issue ' + i.answer}><summary><PartImage item={i.code} group={group.get(i.code) ?? ''} />
    <span className="what"><span className="line"><b>{L(i, 'name')}{mark(i)}</b><span className="tag">{t(`cr.a_${i.answer}`)}</span></span><span className="brief">{brief(i)}</span>{costOf(i) && <span className="worth">{range(costOf(i))}</span>}{i.photos.length > 0 && <span className="shots"><Camera size={15} aria-hidden /> {t('cr.shot_n', { n: i.photos.length })}</span>}</span><ChevronRight className="go" size={20} aria-hidden /></summary>
    <div className="inside">{more(i)}<p className="small muted">{t('cr.weight', { v: t(`cr.w_${i.weight}`) })}</p>{!i.photos.length && <p className="small muted">{t(d.example ? 'cr.shot_example' : 'cr.shot_none')}</p>}</div></details>
  const trace = (code: 'frame' | 'flood') => { const s = x.traces[code]; if (!s) return null
    const I = s.found ? TriangleAlert : s.miss ? CircleQuestionMark : CircleCheck
    return <div key={code} className={s.found ? 'caution' : s.miss ? 'unknown' : 'ok'}><dt>{t(`cr.trace_${code}`)}</dt><dd><I size={20} aria-hidden /><span>{[s.found ? t('cr.trace_found', { n: s.found }) : t('cr.trace_none'), s.miss > 0 && t('cr.trace_miss', { n: s.miss })].filter(Boolean).join(', ')}</span></dd></div> }
  // 전문가가 현장에서 찍은 대표 사진. 이 칸이 생기기 전 리포트와 번호판을 뺀 공유본은 다른 겉모습 사진을 쓴다
  const hero = ['cover', 'front', 'left', 'right', 'rear'].map((k) => c.base_photos.find((p: Row) => p.item === k)?.file).find(Boolean)
  const km = (n: number) => n.toLocaleString(LOCALE[lang])
  const other = bookedCar(c.vehicle, v, (f) => t('fuel.' + f))
  return <article className="report">
    <div className="hero-car">{(hero || (d.example && (d.showroom?.photo || v.model === 'Vios'))) && <div className="shot">{hero ? <a href={src(hero)} target="_blank" rel="noopener"><img src={src(hero)} alt={t('cr.p_cover')} /></a> : <img src={d.showroom?.photo ? src(d.showroom.photo) : vios} alt="" />}<span>{t(hero && !d.drawn ? 'cr.on_site' : 'cr.car_example')}</span></div>}
      <h2 className="carname">{carTitle(v)} {v.year}</h2><p>{[c.odometer != null && `${km(c.odometer)} km`, t('fuel.' + v.fuel), t('cr.inspected', { at: date(c.inspected_at) })].filter(Boolean).join(' · ')}</p>
      {(r.private?.plate || r.private?.vin) && <p className="muted">{[r.private.plate, r.private.vin].filter(Boolean).join(' · ')}</p>}</div>
    {c.vehicle.mileage != null && c.odometer != null && c.vehicle.mileage !== c.odometer && <div className="differs"><Info size={30} aria-hidden /><div><b>{t('cr.km_gap', { n: km(Math.abs(c.odometer - c.vehicle.mileage)) })}</b><p><span>{t('cr.km_said', { n: km(c.vehicle.mileage) })}</span> <span>{t('cr.km_seen', { n: km(c.odometer) })}</span></p></div></div>}
    {other && <div className="differs"><Info size={30} aria-hidden /><div><p>{t('cr.car_differs', { v: other })}</p></div></div>}
    <section><GradeMark r={c.result} />{buy.list.length > 0 && <button type="button" className="btn line wide gobuy" onClick={() => last.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>{t('cr.tobuy_go', { n: buy.list.length })}<ChevronDown size={20} aria-hidden /></button>}</section>
    {r.reason && <div className="next"><b>{t('cr.edition_why', { n: r.edition })}</b><Said text={r.reason} tr={tr?.reason} from={c.lang} />{d.changed.length > 0 && <span>{t('cr.changed_n', { n: d.changed.length })}</span>}</div>}
    <section className="fact"><i><Wrench size={26} aria-hidden /></i><div><h2>{t('cr.cost')}</h2><p className="sum">{x.cost ? range(x.cost) : t('cr.cost_none')}</p><p className="small muted">{x.unpriced > 0 && <>{t('cr.cost_missing', { n: x.unpriced })} · </>}{t('cr.cost_note')}</p></div></section>
    <section className="fact"><i><CarIcon size={26} aria-hidden /></i><div><h2>{t('cr.traces')}</h2><dl className="traces">{trace('frame')}{trace('flood')}</dl><p className="small muted">{t('cr.trace_note')}</p></div></section>
    <div className="rblock"><h2><CircleAlert className="solid" size={26} aria-hidden /> {t('cr.issues')}</h2>{x.issues.length ? <><p className="small muted">{t('cr.parts_note')}</p>{x.issues.map(issue)}</> : <p>{t('cr.issues_none')}</p>}
      {x.unknown.length > 0 && <details className="issue miss"><summary><span className="ptile"><FileText size={28} aria-hidden /></span><span className="what"><b>{t('cr.unknown', { n: x.unknown.length })}</b><span className="brief">{x.unknown.map((i) => L(i, 'name')).join(', ')}</span></span><ChevronRight className="go" size={20} aria-hidden /></summary><ul className="ritems inside">{x.unknown.map(item)}</ul></details>}</div>
    {c.base_photos.length > 0 && <section><h2>{t('cr.photos')}</h2><div className="carshots">{c.base_photos.map((p: Row) => <a key={p.file} href={src(p.file)} target="_blank" rel="noopener"><img src={src(p.file)} alt="" loading="lazy" /><span>{t(p.item === 'engine' && v.fuel === 'ev' ? 'cr.p_frunk' : `cr.p_${p.item}`)}</span></a>)}</div><Missed list={c.skipped} /></section>}
    <div className="rblock"><h2><Layers size={26} aria-hidden /> {t('cr.all', { n: x.all.length })}</h2><div className="groups">{c.sections.map((s: Row) => { const bad = s.items.filter((i: Row) => ['defect', 'caution', 'unknown'].includes(i.answer)).length; return <details key={s.code}><summary><GroupIcon code={s.code} /><span>{L(s, 'name')}</span>{bad > 0 && <em>{t('cr.look_n', { n: bad })}</em>}<b>{s.items.length}</b><ChevronRight className="go" size={20} aria-hidden /></summary><ul className="ritems">{s.items.map(item)}</ul></details> })}</div></div>
    <section className="opinion" ref={last}><h2><MessageCircle size={24} aria-hidden /> {t('cr.opinion')}</h2><Opinion text={c.summary} tr={tr?.summary} from={c.lang} /><ToBuy {...buy} why={noteOf} /></section>
    {r.signature && <section className="signed"><h2><UserRound size={24} aria-hidden /> {t('cr.signature')}</h2><div className="ink"><p><b>{d.example ? t('sr.pro_name') : r.signed_name}</b><span>{date(r.at, { time: true })}</span></p><svg viewBox="0 0 320 130" role="img" aria-label={t('cr.signature')}><path d={r.signature} /></svg></div><p className="muted">{t('cr.signed')}</p><p className="small muted">{t('cr.report_v', { n: r.edition })} · {t('cr.checklist_v', { n: c.checklist.version })}</p>
      {d.editions.length > 1 && onEdition && <label className="field">{t('cr.editions')}<select value={r.edition} onChange={(e) => onEdition(Number(e.target.value))}>{d.editions.map((e: Row) => <option key={e.edition} value={e.edition}>{t('cr.edition', { n: e.edition })}, {date(e.at)}</option>)}</select></label>}</section>}
    <div className="limits"><Info size={22} aria-hidden /><div><h2>{t('cr.limits')}</h2><p>{t('cr.limits_d')}</p>{!c.checklist.reviewed && <p>{t('cr.unreviewed')}</p>}</div></div>
  </article>
}
/** 부위별 사진. 누르면 원본이 열린다 */
export const ReportPics = Pics
export const ReportView = ({ q, head, foot, ...p }: { q: ReturnType<typeof useApi>; head?: (d: Row) => ReactNode; foot?: ReactNode } & Omit<View, 'd'>) => <Load q={q}>{(d) => <>{head?.(d)}<Report d={d} {...p} />{foot}</>}</Load>
export function CustomerReport() {
  const { id } = useParams()
  const { t } = useApp()
  const [edition, setEdition] = useState(0)
  return <Page title={t('cr.title')} sub=""><ReportView q={useApi(`/check/bookings/${id}/report${edition ? `?edition=${edition}` : ''}`)} onEdition={setEdition} head={(d) => <ReportTools id={id!} edition={d.report.edition} />} /></Page>
}
export const ExampleReport = () => { const { t } = useApp(); return <Page title={t('cr.example_title')} sub={t('cr.example')}><ReportView q={useApi('/check/example')} /></Page> }
export function DisputeView({ d }: { d: Row }) {
  const { t, date, money } = useApp()
  return <div className="dispute"><p className="small muted">{date(d.created_at, { time: true })}</p><p className="pre">{d.reason}</p>{d.photos.length > 0 && <div className="files">{d.photos.map((x: string) => <a key={x} className="thumb" href={`/api/files/${x}`} target="_blank" rel="noopener"><img src={`/api/files/${x}`} alt="" loading="lazy" /></a>)}</div>}
    {d.reply && <><h3>{t('cd.expert_reply')}</h3><p className="pre">{d.reply}</p></>}{d.unsolved_at && <><h3>{t('cd.out_unsolved')}</h3><p className="small muted">{date(d.unsolved_at, { time: true })}</p>{d.unsolved_note && <p className="pre">{d.unsolved_note}</p>}</>}{d.outcome && <><h3>{t(`cd.out_${d.outcome}`)}{d.refund > 0 && ` ${money(d.refund)}`}</h3><p className="pre">{d.note}</p></>}</div>
}
