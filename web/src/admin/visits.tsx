// 방문 현황: 어느 나라와 지역에서, 어디를 거쳐, 언제 들어와 무엇을 얼마나 보았는지
import { useEffect, useState } from 'react'
import { LOCALE } from '../../../shared/lang.ts'
import { AREAS, SOURCES, type Area } from '../../../shared/visit.ts'
import { api, useApi, useApp, type Row } from '../lib.tsx'
import { Load } from '../ui.tsx'
import { Bars, BLUE, ORANGE, PeriodBar, useAsked } from './summary.tsx'
import { H, Subs, Table } from './ui.tsx'

const CITY: Record<string, string> = { 'Ho Chi Minh City': 'hcm', Hanoi: 'hn', 'Da Nang': 'dn', Haiphong: 'hp', 'Can Tho': 'ct', Seoul: 'seoul', Busan: 'busan', Incheon: 'incheon' }
/** 방문 기록의 값을 읽을 말로 바꾼다 */
function useWords() {
  const { t, lang } = useApp(), names = new Intl.DisplayNames(LOCALE[lang], { type: 'region' }), none = t('vs.unknown')
  const country = (c: string | null) => { try { return c ? names.of(c) ?? c : none } catch { return c ?? none } }
  const city = (r: Row) => (r.city ? (CITY[r.city] ? t(`vs.c_${CITY[r.city]}`) : r.city) : r.region || '')
  const tongue = new Intl.DisplayNames(LOCALE[lang], { type: 'language' })
  return {
    lang: (l: string) => tongue.of(l) ?? l, country, place: (r: Row) => [country(r.country), city(r)].filter(Boolean).join(', '), page: (p: string) => t(`vs.p_${p}`), device: (d: string) => t(`vs.d_${d}`),
    source: (s: string) => ((SOURCES as readonly string[]).includes(s) ? t(`vs.s_${s}`) : s),
    time: (s: number) => s < 60 ? t('vs.s', { s }) : s < 3600 ? t('vs.ms', { m: Math.floor(s / 60), s: s % 60 }) : t('vs.hm', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) }),
  }
}
/** 많은 순서의 목록. 막대는 전체 방문에서 차지하는 만큼이다 */
function Rank({ title, rows, all, name }: { title: string; rows: Row[]; all: number; name: (r: Row) => string }) {
  const { t } = useApp(), w = useWords(), [more, setMore] = useState(false), few = more ? rows : rows.slice(0, 8)
  return <div className="kchart vrank"><h3>{title}</h3><ol>{few.map((r, i) => { const p = all ? Math.round((r.visits / all) * 100) : 0; return <li key={i}><div><span>{name(r)}</span><b>{t('vs.times', { n: r.visits.toLocaleString('vi-VN') })} <small>{p}%</small></b></div><i className="kline" aria-hidden><i style={{ width: `${Math.min(100, (r.visits / Math.max(1, all)) * 100)}%` }} /></i><small className="muted">{t('vs.avg', { v: w.time(r.seconds) })}</small></li> })}</ol>
    {rows.length > 8 && !more && <button type="button" className="link" onClick={() => setMore(true)}>{t('ck.see_all')}</button>}</div>
}
function Sum({ s }: { s: string }) {
  const { t, date } = useApp(), w = useWords(), q = useApi(`/admin/check/visits?${s}`), n = (v: number) => v.toLocaleString('vi-VN')
  return <Load q={q}>{(d) => { const x = d.total; return <>
    {d.since && date(d.since) !== date(d.from + 'T00:00:00+07:00') && Date.parse(d.since) > Date.parse(d.from + 'T00:00:00+07:00') && <p className="note">{t('vs.since', { at: date(d.since) })}</p>}
    {!x.visits ? <p className="state">{t('vs.none')}</p> : <>
      <div className="ksum">{([['visits', t('vs.times', { n: n(x.visits) }), []], ['visitors', t('vs.people', { n: n(x.visitors) }), [['fresh', x.fresh], ['back', x.back]]], ['seconds', w.time(x.seconds), []], ['views', t('vs.pages_n', { n: x.views }), []]] as [string, string, [string, number][]][]).map(([k, big, more]) => <div key={k}><span className="kname">{t(`vs.${k}`)}</span><b className="kbig">{big}</b>{more.length > 0 && <dl>{more.map(([m, v]) => <div key={m}><dt>{t(`vs.${m}`)}</dt><dd>{t('vs.people', { n: n(v) })}</dd></div>)}</dl>}</div>)}</div>
      <div className="kcharts"><Rank title={t('vs.by_source')} rows={d.sources} all={x.visits} name={(r) => w.source(r.source)} /><Rank title={t('vs.by_country')} rows={d.countries} all={x.visits} name={(r) => w.country(r.country)} />
        <Rank title={t('vs.by_place')} rows={d.places} all={x.visits} name={w.place} /><Rank title={t('vs.by_page')} rows={d.pages} all={x.visits} name={(r) => w.page(r.page)} />
        <Bars title={t('vs.flow')} d={d} series={[{ k: 'visits', c: BLUE }, { k: 'visitors', c: ORANGE }]} show={n} /><Bars title={t('vs.hours')} d={{ rows: d.hours, total: x }} series={[{ k: 'visits', c: BLUE }]} show={n} name={(r) => t('vs.hour', { h: r.at })} />
        <Rank title={t('vs.by_device')} rows={d.devices} all={x.visits} name={(r) => w.device(r.device)} /></div></>}</> }}</Load>
}
function List({ s }: { s: string }) {
  const { t, date, toast } = useApp(), w = useWords(), [tests, setTests] = useState(false), [busy, setBusy] = useState(''), q = useApi(`/admin/check/visits/list?${s}${tests ? '&tests=1' : ''}`)
  const mark = (id: string) => { setBusy(id); api('PUT', `/admin/check/visits/${id}/test`, { test: !tests }).then(() => { toast(t(tests ? 'vs.test_back' : 'vs.test_done')); q.reload() }, (e) => toast(t('err.' + e.code), true)).finally(() => setBusy('')) }
  return <><div className="split"><h2>{t('vs.v_list')}</h2><a className="link" href={`/api/admin/check/visits.csv?${s}`} download>{t('ks.save')}</a></div>
    <label className="chip vtests"><input type="checkbox" checked={tests} onChange={(e) => setTests(e.target.checked)} />{t('vs.tests')}</label>
    <Load q={q}>{(d) => d.rows.length ? <>{d.more && <p className="note">{t('ks.first', { n: d.rows.length })}</p>}<Table kind="vlist"><thead><tr>{['when', 'where', 'by_source', 'stay', 'by_page', 'by_device', 'lang', 'who', 'test'].map((k) => <th key={k}>{t(`vs.${k}`)}</th>)}</tr></thead>
      <tbody>{d.rows.map((v: Row) => <tr key={v.id}><td>{date(v.at, { time: true })}</td><td>{w.place(v)}</td><td>{w.source(v.source)}{v.campaign && <small className="muted"> {t('vs.campaign', { v: v.campaign })}</small>}</td><td><b>{w.time(v.seconds)}</b></td><td className="wide">{[v.landing, ...Object.keys(v.pages).filter((p) => p !== v.landing)].map(w.page).join(', ')}</td><td>{w.device(v.device)}</td><td>{w.lang(v.lang)}</td><td>{t(v.back ? 'vs.again' : 'vs.new')}</td><td><button type="button" className="link" disabled={busy === v.id} onClick={() => mark(v.id)}>{t(tests ? 'vs.test_undo' : 'vs.test_do')}</button></td></tr>)}</tbody></Table></> : <p className="state">{t(tests ? 'vs.tests_none' : 'vs.none')}</p>}</Load></>
}
export function Visits() {
  const { t } = useApp(), [f, put] = useAsked(), [area, setArea] = useState<Area>('customer'), [view, go] = useState<'sum' | 'list'>('sum'), s = new URLSearchParams({ from: f.from, to: f.to, area }).toString()
  // 이 화면을 연 기기는 대표나 운영자의 것이므로 통계에서 먼저 뺀다
  const [ready, setReady] = useState(false)
  useEffect(() => { let v: string | null = null; try { v = localStorage.getItem('visitor') } catch { /* 저장을 막은 브라우저 */ } if (v) void api('POST', '/admin/check/visits/mine', { visitor: v }).catch(() => {}).finally(() => setReady(true)); else setReady(true) }, [])
  return <><H title={t('vs.title')} /><Subs label={t('ks.view')} now={view} go={go} list={[['sum', t('vs.v_sum')], ['list', t('vs.v_list')]]} />
    <PeriodBar f={f} put={put}><select aria-label={t('vs.area')} value={area} onChange={(e) => setArea(e.target.value as Area)}>{AREAS.map((a) => <option key={a} value={a}>{t(`vs.a_${a}`)}</option>)}</select></PeriodBar>
    {!ready || !f.from || !f.to ? null : view === 'sum' ? <Sum key={s} s={s} /> : <List key={s} s={s} />}
    <details className="khow"><summary>{t('ks.how_title')}</summary><p className="pre">{t('vs.how')}</p></details></>
}
