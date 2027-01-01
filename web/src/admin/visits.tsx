// 방문 현황: 어느 나라와 지역에서, 어디를 거쳐, 언제 들어와 무엇을 얼마나 보았는지
import { useEffect, useState, type ReactNode } from 'react'
import { LOCALE } from '../../../shared/lang.ts'
import { AREAS, cityKo, KINDS, SOURCES, type Area } from '../../../shared/visit.ts'
import { api, useApi, useApp, type Row } from '../lib.tsx'
import { Load } from '../ui.tsx'
import { Bars, BLUE, ORANGE, PeriodBar, useAsked } from './summary.tsx'
import { H, Subs, Table } from './ui.tsx'

type Group = { key: string | null; visits: number; visitors: number; seconds: number; items: Group[] }
/** 방문 기록의 값을 읽을 말로 바꾼다 */
function useWords() {
  const { t, lang } = useApp(), names = new Intl.DisplayNames(LOCALE[lang], { type: 'region' }), none = t('vs.unknown')
  const country = (c: string | null) => { try { return c ? names.of(c) ?? c : none } catch { return c ?? none } }
  const city = (c: string | null) => (!c ? none : lang === 'ko' ? cityKo(c) : c)
  const via = (k: string, more?: string | null) => `${t(`vs.via_${k}`)}${more ? `: ${more}` : ''}`
  const tongue = new Intl.DisplayNames(LOCALE[lang], { type: 'language' })
  return {
    lang: (l: string) => tongue.of(l) ?? l, country, city, place: (r: Row) => (r.country ? [country(r.country), ...(r.city || r.region ? [city(r.city || r.region)] : [])].join(' › ') : none), kind: (k: string) => t(`vs.k_${k}`), section: (k: string) => t(`vs.g_${k}`), os: (k: string | null) => (k ? t(`vs.o_${k}`) : none),
    way: (k: string | null) => { if (!k) return none; const [a, ...b] = k.split('|'); return via(a!, b.join('|')) }, via, page: (p: string) => t(`vs.p_${p}`), device: (d: string) => t(`vs.d_${d}`),
    source: (s: string) => ((SOURCES as readonly string[]).includes(s) ? t(`vs.s_${s}`) : s),
    time: (s: number) => s < 60 ? t('vs.s', { s }) : s < 3600 ? t('vs.ms', { m: Math.floor(s / 60), s: s % 60 }) : t('vs.hm', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) }),
  }
}
/** 대분류 아래에 중분류와 소분류를 들여 보여 준다. 막대는 전체 방문에서 차지하는 만큼이다 */
function Tree({ title, rows, all, names }: { title: string; rows: Group[]; all: number; names: ((k: any) => string)[] }) {
  const { t } = useApp(), w = useWords(), [more, setMore] = useState(false), n = (v: number) => v.toLocaleString('vi-VN')
  // 아래가 '알 수 없음' 하나뿐이면 되풀이하지 않는다
  const list = (g: Group[], d: number): ReactNode => <ul>{g.map((r) => <li key={String(r.key)}><div><span>{names[d]!(r.key)}</span><b>{t('vs.times', { n: n(r.visits) })} <small>{Math.round((r.visits / Math.max(1, all)) * 100)}%</small></b></div>{d === 0 && <i className="kline" aria-hidden><i style={{ width: `${Math.min(100, (r.visits / Math.max(1, all)) * 100)}%` }} /></i>}<small className="muted">{t('vs.people', { n: n(r.visitors) })}, {t('vs.avg', { v: w.time(r.seconds) })}</small>{names[d + 1] && r.items.some((x) => x.key !== null) && list(r.items, d + 1)}</li>)}</ul>
  return <div className="kchart vtree"><h3>{title}</h3>{list(more ? rows : rows.slice(0, 8), 0)}{rows.length > 8 && !more && <button type="button" className="link" onClick={() => setMore(true)}>{t('ck.see_all')}</button>}</div>
}
function Sum({ s, bots }: { s: string; bots: () => void }) {
  const { t, date } = useApp(), w = useWords(), q = useApi(`/admin/check/visits?${s}`), n = (v: number) => v.toLocaleString('vi-VN')
  return <Load q={q}>{(d) => { const x = d.total; return <>
    {d.since && date(d.since) !== date(d.from + 'T00:00:00+07:00') && Date.parse(d.since) > Date.parse(d.from + 'T00:00:00+07:00') && <p className="note">{t('vs.since', { at: date(d.since) })}</p>}
    {d.bots > 0 && <p className="note">{t('vs.bots_out', { n: n(d.bots) })} <button type="button" className="link" onClick={bots}>{t('vs.bots_see')}</button></p>}
    {!x.visits ? <p className="state">{t('vs.none')}</p> : <>
      <div className="ksum">{([['visits', t('vs.times', { n: n(x.visits) }), []], ['visitors', t('vs.people', { n: n(x.visitors) }), [['fresh', x.fresh], ['back', x.back]]], ['seconds', w.time(x.seconds), []], ['views', t('vs.pages_n', { n: x.views }), []]] as [string, string, [string, number][]][]).map(([k, big, more]) => <div key={k}><span className="kname">{t(`vs.${k}`)}</span><b className="kbig">{big}</b>{more.length > 0 && <dl>{more.map(([m, v]) => <div key={m}><dt>{t(`vs.${m}`)}</dt><dd>{t('vs.people', { n: n(v) })}</dd></div>)}</dl>}</div>)}</div>
      <h2 className="vpart">{t('vs.q_from')}</h2><div className="kcharts"><Tree title={t('vs.by_place')} rows={d.places} all={x.visits} names={[w.country, w.city]} /><Tree title={t('vs.by_source')} rows={d.sources} all={x.visits} names={[w.kind, w.source, w.way]} /></div>
      <h2 className="vpart">{t('vs.q_what')}</h2><div className="kcharts"><Tree title={t('vs.by_page')} rows={d.pages} all={x.visits} names={[w.section, w.page]} /><div className="vcol"><Tree title={t('vs.by_device')} rows={d.devices} all={x.visits} names={[w.device, w.os]} /><Tree title={t('vs.lang')} rows={d.langs} all={x.visits} names={[w.lang]} /></div></div>
      <h2 className="vpart">{t('vs.q_when')}</h2><div className="kcharts"><Bars title={t('vs.flow')} d={d} series={[{ k: 'visits', c: BLUE }, { k: 'visitors', c: ORANGE }]} show={n} /><Bars title={t('vs.hours')} d={{ rows: d.hours, total: x }} series={[{ k: 'visits', c: BLUE }]} show={n} name={(r) => t('vs.hour', { h: r.at })} /></div></>}</> }}</Load>
}
type Show = 'real' | 'bots' | 'tests'
function List({ s, show, setShow }: { s: string; show: Show; setShow: (x: Show) => void }) {
  const { t, date, toast } = useApp(), w = useWords(), tests = show === 'tests', bots = show === 'bots', [busy, setBusy] = useState(''), q = useApi(`/admin/check/visits/list?${s}&show=${show}`)
  const mark = (id: string) => { setBusy(id); (bots ? api('PUT', `/admin/check/visits/${id}/real`) : api('PUT', `/admin/check/visits/${id}/test`, { test: !tests })).then(() => { toast(t(tests || bots ? 'vs.test_back' : 'vs.test_done')); q.reload() }, (e) => toast(t('err.' + e.code), true)).finally(() => setBusy('')) }
  return <><div className="split"><h2>{t('vs.v_list')}</h2><a className="link" href={`/api/admin/check/visits.csv?${s}`} download>{t('ks.save')}</a></div>
    <div className="vshow">{([['bots', 'vs.bots'], ['tests', 'vs.tests']] as const).map(([k, l]) => <label key={k} className={`chip v${k}`}><input type="checkbox" checked={show === k} onChange={(e) => setShow(e.target.checked ? k : 'real')} />{t(l)}</label>)}</div>
    {bots && <p className="note">{t('vs.bots_how')}</p>}
    <Load q={q}>{(d) => d.rows.length ? <>{d.more && <p className="note">{t('ks.first', { n: d.rows.length })}</p>}<Table kind="vlist"><thead><tr>{['when', 'where', 'by_source', 'stay', 'by_page', 'by_device', 'lang', 'who', 'test'].map((k) => <th key={k}>{t(`vs.${k}`)}</th>)}</tr></thead>
      <tbody>{d.rows.map((v: Row) => <tr key={v.id}><td>{date(v.at, { time: true })}</td><td>{w.place(v)}{v.why && <small className="muted vway">{t(`vs.why_${v.why}`)}</small>}</td><td>{w.kind(KINDS[v.source] ?? 'site')} › {w.source(v.source)}{v.via && <small className="muted vway">{w.via(v.via, [v.medium, v.campaign].filter(Boolean).join(', ') || v.ref)}</small>}</td><td><b>{w.time(v.seconds)}</b></td><td className="wide">{[v.landing, ...Object.keys(v.pages).filter((p) => p !== v.landing)].map(w.page).join(', ')}</td><td>{w.device(v.device)}{v.os && ` › ${w.os(v.os)}`}</td><td>{w.lang(v.lang)}</td><td>{t('vs.person', { n: v.who })}<small className="muted vway">{t(v.back ? 'vs.again' : 'vs.new')}</small></td><td><button type="button" className="link" disabled={busy === v.id} onClick={() => mark(v.id)}>{t(tests || bots ? 'vs.test_undo' : 'vs.test_do')}</button></td></tr>)}</tbody></Table></> : <p className="state">{t(bots ? 'vs.bots_none' : tests ? 'vs.tests_none' : 'vs.none')}</p>}</Load></>
}
export function Visits() {
  const { t } = useApp(), [f, put] = useAsked(), [area, setArea] = useState<Area>('customer'), [view, go] = useState<'sum' | 'list'>('sum'), [show, setShow] = useState<Show>('real'), s = new URLSearchParams({ from: f.from, to: f.to, area }).toString()
  // 이 화면을 연 기기는 대표나 운영자의 것이므로 통계에서 먼저 뺀다
  const [ready, setReady] = useState(false)
  useEffect(() => { let v: string | null = null; try { v = localStorage.getItem('visitor') } catch { /* 저장을 막은 브라우저 */ } if (v) void api('POST', '/admin/check/visits/mine', { visitor: v }).catch(() => {}).finally(() => setReady(true)); else setReady(true) }, [])
  return <><H title={t('vs.title')} /><Subs label={t('ks.view')} now={view} go={go} list={[['sum', t('vs.v_sum')], ['list', t('vs.v_list')]]} />
    <PeriodBar f={f} put={put}><select aria-label={t('vs.area')} value={area} onChange={(e) => setArea(e.target.value as Area)}>{AREAS.map((a) => <option key={a} value={a}>{t(`vs.a_${a}`)}</option>)}</select></PeriodBar>
    {!ready || !f.from || !f.to ? null : view === 'sum' ? <Sum key={s} s={s} bots={() => { setShow('bots'); go('list') }} /> : <List key={s} s={s} show={show} setShow={setShow} />}
    <details className="khow"><summary>{t('ks.how_title')}</summary><p className="pre">{t('vs.how')}</p></details></>
}
