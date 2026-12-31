// CHECK 현황: 기간의 예약, 수납, 환불·취소, 매출을 숫자와 막대그래프, 날짜별 표로 보인다
import { useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { carTitle } from '../../../shared/check.ts'
import { Load, Sheet } from '../ui.tsx'
import { Table } from './ui.tsx'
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

const VIEW_OF: Record<string, string> = { bookings: 'days', paid: 'entries', refunds: 'entries', sales: 'experts' }
/** 할 일 화면의 이번 달 현황. 누르면 통계가 열린다 */
export function ThisMonth() {
  const { t } = useApp(), tiles = useTiles(), q = useApi(`/admin/check/summary?${new URLSearchParams(PERIODS.month())}`)
  return <><div className="split"><h2>{t('ks.month_title')}</h2><Link className="link" to="/check/stats?period=month">{t('ks.more')}</Link></div>
    <Load q={q}>{(d) => <div className="ksum">{tiles(d.total).map((x) => <Link key={x.k} to={`/check/stats?period=month&view=${VIEW_OF[x.k]}`}><Inside x={{ ...x, rows: x.rows.filter(([k]) => ['confirmed', 'completed', 'paid_n', 'cancelled', 'refund_due', 'cost', 'pay'].includes(k)) }} /></Link>)}</div>}</Load>{q.data?.tests > 0 && <p className="note">{t('ks.tests', { n: q.data.tests })} <Link className="link" to="/check/stats?period=month&test=1">{t('cpo.test_only')}</Link></p>}</>
}

/** 한 축에 두 가지를 나란히 세운 막대. 막대를 가리키거나 누르면 위 줄에 그날의 값이 나온다 */
function Bars({ title, d, series, show }: { title: string; d: Row; series: { k: string; c: string }[]; show: (v: number) => string }) {
  const { t, date } = useApp(), [on, setOn] = useState<number | null>(null)
  const at = (r: Row) => (d.unit === 'day' ? date(r.at) : `${r.at.slice(5)}/${r.at.slice(0, 4)}`), top = Math.max(1, ...d.rows.flatMap((r: Row) => series.map((s) => r[s.k]))), r = on == null ? d.total : d.rows[on]
  return <div className="kchart"><h3>{title}</h3><div className="kread" aria-live="polite"><b>{on == null ? t('ks.whole') : at(r)}</b>{series.map((s) => <span key={s.k}><i style={{ '--c': s.c } as React.CSSProperties} aria-hidden />{t(`ks.c_${s.k}`)} {show(r[s.k])}</span>)}</div>
    <div className="kplot" aria-hidden onPointerLeave={() => setOn(null)}>{d.rows.map((x: Row, i: number) => <div key={x.at} className={on === i ? 'on' : ''} onPointerEnter={() => setOn(i)} onClick={() => setOn(i)}>{series.map((s) => <i key={s.k} style={{ '--c': s.c, height: x[s.k] > 0 ? `max(3px, ${(x[s.k] / top) * 100}%)` : 0 } as React.CSSProperties} />)}</div>)}</div>
    <div className="kaxis" aria-hidden><span>{at(d.rows[0])}</span>{d.rows.length > 1 && <span>{at(d.rows.at(-1))}</span>}</div></div>
}
const BLUE = '#2f5fef', ORANGE = '#d9622b', COLS = ['requested', 'confirmed', 'completed', 'cancelled'], MONEY = ['paid', 'refunded', 'cost', 'pay', 'sales'], VIEWS = ['days', 'entries', 'experts'] as const
type Detail = (id: string, close: () => void, reload: () => void) => ReactNode
/** 입금 내역: 고객과 주고받은 돈 한 건씩 */
function Entries({ s, detail }: { s: string; detail: Detail }) {
  const { t, money, date } = useApp(), [id, setId] = useState(''), q = useApi(`/admin/check/summary/entries?${s}`)
  return <><Load q={q}>{(d) => d.rows.length ? <>{d.more && <p className="note">{t('ks.first', { n: d.rows.length })}</p>}<Table kind="ksentries"><thead><tr>{['actor.customer', 'ks.when', 'ks.kind'].map((k) => <th key={k}>{t(k)}</th>)}<th className="n">{t('ks.amount')}</th>{['c.code', 'actor.expert', 'cka.pay_account', 'cka.bank_ref'].map((k) => <th key={k}>{t(k)}</th>)}<th /></tr></thead>
    <tbody>{d.rows.map((l: Row) => <tr key={l.id}><td>{l.customer}</td><td>{date(l.at, { time: true })}</td><td>{t(`cka.l_${l.kind}`)}{l.fix && ` (${t('cka.fix')})`}</td><td className="n"><b>{money(l.amount)}</b></td><td>{l.code}</td><td>{l.expert}</td><td>{l.account || '-'}</td><td>{l.bank_ref}</td><td><button type="button" className="link" onClick={() => setId(l.booking_id)}>{t('open_detail')}</button></td></tr>)}</tbody></Table></> : <p className="state">{t('ks.no_entries')}</p>}</Load>{id && detail(id, () => setId(''), q.reload)}</>
}
/** 전문가별 매출과 지급. 줄을 누르면 근거가 되는 예약과 고객이 나온다 */
function Experts({ rows, s }: { rows: Row[]; s: string }) {
  const { t, money } = useApp(), [e, setE] = useState<Row | null>(null), n = (v: number, c: number) => <>{money(v)}{c > 0 && <small className="muted"> {t('ks.n', { n: c })}</small>}</>
  return rows.length ? <><Table kind="ksexperts"><thead><tr><th>{t('actor.expert')}</th>{['jobs', 'cost', 'pay', 'paid_out', 'unpaid', 'sales'].map((k) => <th key={k} className="n">{t(`ks.e_${k}`)}</th>)}<th /></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.id}><td>{r.name}</td><td className="n">{t('ks.n', { n: r.jobs })}</td><td className="n">{money(r.cost)}</td><td className="n">{money(r.pay)}</td><td className="n">{n(r.paid_out, r.paid_n)}</td><td className={r.unpaid ? 'n warn-text' : 'n'}>{n(r.unpaid, r.unpaid_n)}</td><td className="n"><b>{money(r.sales)}</b></td><td><button type="button" className="link" onClick={() => setE(r)}>{t('ks.basis')}</button></td></tr>)}</tbody></Table>{e && <Basis e={e} s={s} close={() => setE(null)} />}</> : <p className="state">{t('ks.no_jobs')}</p>
}
function Basis({ e, s, close }: { e: Row; s: string; close: () => void }) {
  const { t, money, date } = useApp(), q = useApi<Row[]>(`/admin/check/summary/jobs?${s}&expert=${e.id}`)
  const state = (j: Row) => j.state === 'paid' ? t('ks.st_paid', { at: date(j.paid_at) }) + (j.bank_ref && `, ${t('cka.bank_ref')} ${j.bank_ref}`) : j.state === 'window' ? t('ks.st_window', { at: date(j.ready_at) }) : t(`ks.st_${j.state}`)
  return <Sheet title={t('ks.basis_title', { name: e.name })} onClose={close}>
    <table className="ledger"><tbody><tr><th>{t('ks.e_cost')}<small>{t('ks.n', { n: e.jobs })}</small></th><td>{money(e.cost)}</td></tr><tr><th>{t('ks.e_pay')}{e.travel > 0 && <small>{t('ks.travel', { v: money(e.travel) })}</small>}</th><td>-{money(e.pay)}</td></tr><tr className="sum"><th>{t('ks.sales')}</th><td>{money(e.sales)}</td></tr><tr><th>{t('ks.e_paid_out')}<small>{t('ks.n', { n: e.paid_n })}</small></th><td>{money(e.paid_out)}</td></tr><tr><th>{t('ks.e_unpaid')}<small>{t('ks.n', { n: e.unpaid_n })}</small></th><td>{money(e.unpaid)}</td></tr></tbody></table>
    <h3>{t('ks.basis')}</h3><Load q={q}>{(d: Row[]) => <ol className="entries kbasis">{d.map((j) => <li key={j.id}><div className="split"><b>{j.customer}</b><b>{money(j.pay)}</b></div><small>{date(j.at)}, {j.code}, {carTitle(j.vehicle)}, {t(`cst.${j.status}`)}</small><small>{t('ks.split', { cost: money(j.cost), sales: money(j.sales) })}{j.travel > 0 && `, ${t('ks.travel', { v: money(j.travel) })}`}</small><small className={j.state === 'paid' ? 'ok-text' : 'warn-text'}>{state(j)}</small></li>)}</ol>}</Load>
    <Link className="link" to={`/check/payouts?expert=${e.id}`}>{t('ks.go_pay')}</Link></Sheet>
}
export function Summary({ from, to, test, detail, tests }: Period & { test: string; detail: Detail; tests: () => void }) {
  const { t, money, date } = useApp(), tiles = useTiles(), ask = useSearchParams()[0].get('view'), [view, setView] = useState<(typeof VIEWS)[number]>(VIEWS.find((v) => v === ask) ?? 'days'), s = new URLSearchParams({ from, to, test }).toString()
  const q = useApi(from && to ? `/admin/check/summary?${s}` : null), when = (d: Row, r: Row) => (d.unit === 'day' ? date(r.at) : `${r.at.slice(5)}/${r.at.slice(0, 4)}`)
  return <Load q={q}>{(d) => { const rows = d.rows.filter((r: Row) => [...COLS, ...MONEY].some((k) => r[k])).reverse(); return <>
    <div className="ksum full">{tiles(d.total).map((x) => <div key={x.k}><Inside x={x} /></div>)}</div>{d.tests > 0 && <p className="note warn">{t('ks.tests', { n: d.tests })} <button type="button" className="link" onClick={tests}>{t('cpo.test_only')}</button></p>}<p className="note">{t('ks.how')}</p>
    {rows.length > 0 && <div className="kcharts"><Bars title={t('ks.chart_money')} d={d} series={[{ k: 'paid', c: BLUE }, { k: 'refunded', c: ORANGE }]} show={money} /><Bars title={t('ks.chart_bookings')} d={d} series={[{ k: 'requested', c: BLUE }, { k: 'cancelled', c: ORANGE }]} show={(v) => t('ks.n', { n: v })} /></div>}
    <div className="kpick" role="group" aria-label={t('ks.view')}>{VIEWS.map((k) => <button key={k} type="button" className="chip" aria-pressed={view === k} onClick={() => setView(k)}>{t(k === 'days' ? (d.unit === 'day' ? 'ks.by_day' : 'ks.by_month') : `ks.v_${k}`)}</button>)}<a className="link" href={`/api/admin/check/summary${{ days: '', entries: '/entries', experts: '/jobs' }[view]}.csv?${s}`} download>{t('ks.save')}</a></div>
    {view === 'entries' ? <Entries key={s} s={s} detail={detail} /> : view === 'experts' ? <Experts rows={d.experts} s={s} /> : rows.length ? <Table kind="ksdays"><thead><tr><th>{t('ks.when')}</th>{[...COLS, ...MONEY].map((k) => <th key={k} className="n">{t(`ks.c_${k}`)}</th>)}</tr></thead><tbody>{rows.map((r: Row) => <tr key={r.at}><th scope="row">{when(d, r)}</th>{COLS.map((k) => <td key={k} className="n">{r[k]}</td>)}{MONEY.map((k) => <td key={k} className="n">{money(r[k])}</td>)}</tr>)}</tbody></Table> : <p className="state">{t('empty.data')}</p>}</> }}</Load>
}
