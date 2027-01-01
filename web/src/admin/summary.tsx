// CHECK 현황: 기간의 예약, 수납, 환불·취소, 매출을 숫자와 막대그래프, 날짜별 표로 보인다
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { Load } from '../ui.tsx'
import { Subs, Table } from './ui.tsx'
import './summary.css'

export type Period = { from: string; to: string }
/** 고르는 기간. 달은 베트남 날짜로 자른다 */
export const PERIODS: Record<string, () => Period> = {
  today: () => ({ from: isoDay(), to: isoDay() }),
  month: () => ({ from: isoDay().slice(0, 8) + '01', to: isoDay() }),
  last: () => { const end = new Date(Date.parse(isoDay().slice(0, 8) + '01') - 864e5).toISOString().slice(0, 10); return { from: end.slice(0, 8) + '01', to: end } },
  d30: () => ({ from: isoDay(-29), to: isoDay() }),
  d90: () => ({ from: isoDay(-89), to: isoDay() }),
}
export type Asked = Period & { test: string }
/** 주소에 적힌 기간(period, test)으로 시작한다 */
export function useAsked(): [Asked, (o: Partial<Asked>) => void] {
  const ask = useSearchParams()[0], [f, set] = useState<Asked>({ ...(PERIODS[ask.get('period') ?? ''] ?? PERIODS.d30)(), test: ask.get('test') === '1' ? '1' : '0' })
  return [f, (o) => set((v) => ({ ...v, ...o }))]
}
/** 기간을 고르는 줄. 통계, 전문가 실적, 방문 현황이 함께 쓴다. 방문 현황은 시험용 대신 다른 고르는 칸을 둔다 */
export function PeriodBar({ f, put, children }: { f: Asked; put: (o: Partial<Asked>) => void; children?: ReactNode }) {
  const { t } = useApp()
  return <div className="kbar"><div className="kpick" role="group" aria-label={t('kp.period')}>{Object.entries(PERIODS).map(([k, of]) => { const p = of(); return <button key={k} type="button" className="chip" aria-pressed={p.from === f.from && p.to === f.to} onClick={() => put(p)}>{t(`ks.p_${k}`)}</button> })}</div>
    <div className="filters"><input type="date" aria-label={t('ckst.from')} value={f.from} max={f.to} onChange={(e) => put({ from: e.target.value })} /><span aria-hidden>~</span><input type="date" aria-label={t('ckst.to')} value={f.to} min={f.from} onChange={(e) => put({ to: e.target.value })} />{children ?? <label className="chip"><input type="checkbox" checked={f.test === '1'} onChange={(e) => put({ test: e.target.checked ? '1' : '0' })} />{t('cpo.test_only')}</label>}</div></div>
}
/** 시험용이라 빠진 예약이 있다는 알림 */
export function Tests({ n, see }: { n: number; see: () => void }) { const { t } = useApp(); return n > 0 ? <p className="note warn">{t('ks.tests', { n })} <button type="button" className="link" onClick={see}>{t('cpo.test_only')}</button></p> : null }
type Tile = { k: string; big: string; rows: [string, string, boolean?][] }
function useTiles() {
  const { t, money } = useApp(), n = (v: number) => t('ks.n', { n: v.toLocaleString('vi-VN') })
  return (x: Row): Tile[] => [
    { k: 'bookings', big: n(x.requested), rows: [['confirmed', n(x.confirmed)], ['completed', n(x.completed)], ...(x.no_show ? [['no_show', n(x.no_show)] as [string, string]] : [])] },
    { k: 'paid', big: money(x.paid), rows: [['paid_n', n(x.paid_n)]] },
    { k: 'refunds', big: money(x.refunded), rows: [['refund_n', n(x.refund_n)], ['cancelled', n(x.cancelled)], ...(['customer', 'expert', 'other'].filter((w) => x['cancelled_' + w]).map((w) => ['by_' + w, n(x['cancelled_' + w])] as [string, string])), ...(x.refund_due ? [['refund_due', money(x.refund_due), true] as [string, string, boolean]] : [])] },
    { k: 'sales', big: money(x.sales), rows: [['cost', money(x.cost)], ['pay', money(x.pay)], ...(x.unpaid ? [['unpaid', money(x.unpaid), true] as [string, string, boolean]] : [])] },
  ]
}
const Inside = ({ x }: { x: Tile }) => { const { t } = useApp(); return <><span className="kname">{t(`ks.${x.k}`)}</span><b className="kbig">{x.big}</b><dl>{x.rows.map(([k, v, due]) => <div key={k} className={due ? 'due' : ''}><dt>{t(`ks.${k}`)}</dt><dd>{v}</dd></div>)}</dl></> }

const LINK_OF: Record<string, string> = { bookings: 'stats?period=month', paid: 'stats?period=month&view=entries', refunds: 'stats?period=month&view=entries', sales: 'performance?period=month' }
/** 할 일 화면의 이번 달 현황. 누르면 통계가 열린다 */
export function ThisMonth() {
  const { t } = useApp(), tiles = useTiles(), q = useApi(`/admin/check/summary?${new URLSearchParams(PERIODS.month())}`)
  return <><div className="split"><h2>{t('ks.month_title')}</h2><Link className="link" to="/check/stats?period=month">{t('ks.more')}</Link></div>
    <Load q={q}>{(d) => <div className="ksum">{tiles(d.total).map((x) => <Link key={x.k} to={`/check/${LINK_OF[x.k]}`}><Inside x={{ ...x, rows: x.rows.filter(([k]) => ['confirmed', 'completed', 'paid_n', 'cancelled', 'refund_due', 'cost', 'pay'].includes(k)) }} /></Link>)}</div>}</Load>{q.data?.tests > 0 && <p className="note">{t('ks.tests', { n: q.data.tests })} <Link className="link" to="/check/stats?period=month&test=1">{t('cpo.test_only')}</Link></p>}</>
}

/** 한 축에 두 가지를 나란히 세운 막대. 막대를 가리키거나 누르면 위 줄에 그날의 값이 나온다 */
export function Bars({ title, d, series, show, name }: { title: string; d: Row; series: { k: string; c: string }[]; show: (v: number) => string; name?: (r: Row) => string }) {
  const { t, date } = useApp(), [on, setOn] = useState<number | null>(null)
  const at = (r: Row) => (name ? name(r) : d.unit === 'day' ? date(r.at) : `${r.at.slice(5)}/${r.at.slice(0, 4)}`), top = Math.max(1, ...d.rows.flatMap((r: Row) => series.map((s) => r[s.k]))), r = on == null ? d.total : d.rows[on]
  return <div className="kchart"><h3>{title}</h3><div className="kread" aria-live="polite"><b>{on == null ? t('ks.whole') : at(r)}</b>{series.map((s) => <span key={s.k}><i style={{ '--c': s.c } as React.CSSProperties} aria-hidden />{t(`ks.c_${s.k}`)} {show(r[s.k])}</span>)}</div>
    <div className="kplot" aria-hidden onPointerLeave={() => setOn(null)}>{d.rows.map((x: Row, i: number) => <div key={x.at} className={on === i ? 'on' : ''} onPointerEnter={() => setOn(i)} onClick={() => setOn(i)}>{series.map((s) => <i key={s.k} style={{ '--c': s.c, height: x[s.k] > 0 ? `max(3px, ${(x[s.k] / top) * 100}%)` : 0 } as React.CSSProperties} />)}</div>)}</div>
    <div className="kaxis" aria-hidden><span>{at(d.rows[0])}</span>{d.rows.length > 1 && <span>{at(d.rows.at(-1))}</span>}</div></div>
}
export const BLUE = '#2f5fef', ORANGE = '#d9622b', COLS = ['requested', 'confirmed', 'completed', 'cancelled'], MONEY = ['paid', 'refunded', 'cost', 'pay', 'sales'], VIEWS = ['days', 'entries', 'parts'] as const
export type Detail = (id: string, close: () => void, reload: () => void) => ReactNode
/** 입금 내역: 고객과 주고받은 돈 한 건씩 */
function Entries({ s, detail }: { s: string; detail: Detail }) {
  const { t, money, date } = useApp(), [id, setId] = useState(''), q = useApi(`/admin/check/summary/entries?${s}`)
  return <><Load q={q}>{(d) => d.rows.length ? <>{d.more && <p className="note">{t('ks.first', { n: d.rows.length })}</p>}<Table kind="ksentries"><thead><tr>{['actor.customer', 'ks.when', 'ks.kind'].map((k) => <th key={k}>{t(k)}</th>)}<th className="n">{t('ks.amount')}</th>{['c.code', 'actor.expert', 'cka.pay_account', 'cka.bank_ref'].map((k) => <th key={k}>{t(k)}</th>)}<th /></tr></thead>
    <tbody>{d.rows.map((l: Row) => <tr key={l.id}><td>{l.customer}</td><td>{date(l.at, { time: true })}</td><td>{t(`cka.l_${l.kind}`)}{l.fix && ` (${t('cka.fix')})`}</td><td className="n"><b>{money(l.amount)}</b></td><td>{l.code}</td><td>{l.expert}</td><td>{l.account || '-'}</td><td>{l.bank_ref}</td><td><button type="button" className="link" onClick={() => setId(l.booking_id)}>{t('open_detail')}</button></td></tr>)}</tbody></Table></> : <p className="state">{t('ks.no_entries')}</p>}</Load>{id && detail(id, () => setId(''), q.reload)}</>
}
/** 요약: 네 가지 숫자, 그래프, 날짜별 표 */
function Days({ s, see }: { s: string; see: () => void }) {
  const { t, money, date } = useApp(), tiles = useTiles(), q = useApi(`/admin/check/summary?${s}`), when = (d: Row, r: Row) => (d.unit === 'day' ? date(r.at) : `${r.at.slice(5)}/${r.at.slice(0, 4)}`)
  return <Load q={q}>{(d) => { const rows = d.rows.filter((r: Row) => [...COLS, ...MONEY].some((k) => r[k])).reverse(); return <>
    <Tests n={d.tests} see={see} /><div className="ksum full">{tiles(d.total).map((x) => <div key={x.k}><Inside x={x} /></div>)}</div>
    {rows.length > 0 && <div className="kcharts"><Bars title={t('ks.chart_money')} d={d} series={[{ k: 'paid', c: BLUE }, { k: 'refunded', c: ORANGE }]} show={money} /><Bars title={t('ks.chart_bookings')} d={d} series={[{ k: 'requested', c: BLUE }, { k: 'cancelled', c: ORANGE }]} show={(v) => t('ks.n', { n: v })} /></div>}
    <div className="split"><h2>{t(d.unit === 'day' ? 'ks.by_day' : 'ks.by_month')}</h2><a className="link" href={`/api/admin/check/summary.csv?${s}`} download>{t('ks.save')}</a></div>
    {rows.length ? <Table kind="ksdays"><thead><tr><th>{t('ks.when')}</th>{[...COLS, ...MONEY].map((k) => <th key={k} className="n">{t(`ks.c_${k}`)}</th>)}</tr></thead><tbody>{rows.map((r: Row) => <tr key={r.at}><th scope="row">{when(d, r)}</th>{COLS.map((k) => <td key={k} className="n">{r[k]}</td>)}{MONEY.map((k) => <td key={k} className="n">{money(r[k])}</td>)}</tr>)}</tbody></Table> : <p className="state">{t('empty.data')}</p>}
    <details className="khow"><summary>{t('ks.how_title')}</summary><p>{t('ks.how')}</p></details></> }}</Load>
}
/** 통계의 세 탭: 요약, 입금 내역, 지역·차종별 */
export function Summary({ f, put, detail, parts }: { f: Asked; put: (o: Partial<Asked>) => void; detail: Detail; parts: ReactNode }) {
  const { t } = useApp(), [sp, setSp] = useSearchParams(), view = VIEWS.find((v) => v === sp.get('view')) ?? 'days', s = new URLSearchParams(f).toString()
  return <><Subs label={t('ks.view')} now={view} go={(v) => setSp((o) => { const n = new URLSearchParams(o); n.set('view', v); return n }, { replace: true })} list={VIEWS.map((v) => [v, t(`ks.v_${v}`)] as const)} /><PeriodBar f={f} put={put} />
    {!f.from || !f.to ? null : view === 'days' ? <Days s={s} see={() => put({ test: '1' })} /> : view === 'entries' ? <><div className="split"><h2>{t('ks.v_entries')}</h2><a className="link" href={`/api/admin/check/summary/entries.csv?${s}`} download>{t('ks.save')}</a></div><Entries key={s} s={s} detail={detail} /></> : parts}</>
}
