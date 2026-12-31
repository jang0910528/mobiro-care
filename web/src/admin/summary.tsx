// CHECK 현황: 기간의 예약, 수납, 환불·취소, 매출을 숫자와 막대그래프, 날짜별 표로 보인다
import { useState } from 'react'
import { Link } from 'react-router'
import { isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { Load } from '../ui.tsx'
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
    { k: 'sales', big: money(x.sales), rows: [['mobiro_share', money(x.mobiro_share)], ['expert_share', money(x.expert_share)]] },
  ]
}
const Inside = ({ x }: { x: Tile }) => { const { t } = useApp(); return <><span className="kname">{t(`ks.${x.k}`)}</span><b className="kbig">{x.big}</b><dl>{x.rows.map(([k, v, due]) => <div key={k} className={due ? 'due' : ''}><dt>{t(`ks.${k}`)}</dt><dd>{v}</dd></div>)}</dl></> }

/** 할 일 화면의 이번 달 현황. 누르면 통계가 열린다 */
export function ThisMonth() {
  const { t } = useApp(), tiles = useTiles(), q = useApi(`/admin/check/summary?${new URLSearchParams(PERIODS.month())}`)
  return <><div className="split"><h2>{t('ks.month_title')}</h2><Link className="link" to="/check/stats?period=month">{t('ks.more')}</Link></div>
    <Load q={q}>{(d) => <div className="ksum">{tiles(d.total).map((x) => <Link key={x.k} to="/check/stats?period=month"><Inside x={{ ...x, rows: x.rows.filter(([k]) => ['confirmed', 'completed', 'paid_n', 'cancelled', 'refund_due', 'mobiro_share'].includes(k)) }} /></Link>)}</div>}</Load></>
}

/** 한 축에 두 가지를 나란히 세운 막대. 막대를 가리키거나 누르면 위 줄에 그날의 값이 나온다 */
function Bars({ title, d, series, show }: { title: string; d: Row; series: { k: string; c: string }[]; show: (v: number) => string }) {
  const { t, date } = useApp(), [on, setOn] = useState<number | null>(null)
  const at = (r: Row) => (d.unit === 'day' ? date(r.at) : `${r.at.slice(5)}/${r.at.slice(0, 4)}`), top = Math.max(1, ...d.rows.flatMap((r: Row) => series.map((s) => r[s.k]))), r = on == null ? d.total : d.rows[on]
  return <div className="kchart"><h3>{title}</h3><div className="kread" aria-live="polite"><b>{on == null ? t('ks.whole') : at(r)}</b>{series.map((s) => <span key={s.k}><i style={{ '--c': s.c } as React.CSSProperties} aria-hidden />{t(`ks.c_${s.k}`)} {show(r[s.k])}</span>)}</div>
    <div className="kplot" aria-hidden onPointerLeave={() => setOn(null)}>{d.rows.map((x: Row, i: number) => <div key={x.at} className={on === i ? 'on' : ''} onPointerEnter={() => setOn(i)} onClick={() => setOn(i)}>{series.map((s) => <i key={s.k} style={{ '--c': s.c, height: x[s.k] > 0 ? `max(3px, ${(x[s.k] / top) * 100}%)` : 0 } as React.CSSProperties} />)}</div>)}</div>
    <div className="kaxis" aria-hidden><span>{at(d.rows[0])}</span>{d.rows.length > 1 && <span>{at(d.rows.at(-1))}</span>}</div></div>
}
const BLUE = '#2f5fef', ORANGE = '#d9622b', COLS = ['requested', 'confirmed', 'completed', 'cancelled'], MONEY = ['paid', 'refunded', 'sales']
export function Summary({ from, to, test }: Period & { test: string }) {
  const { t, money, date } = useApp(), tiles = useTiles(), s = new URLSearchParams({ from, to, test }).toString()
  const q = useApi(from && to ? `/admin/check/summary?${s}` : null)
  return <Load q={q}>{(d) => { const rows = d.rows.filter((r: Row) => [...COLS, ...MONEY].some((k) => r[k])).reverse(); return <>
    <div className="ksum full">{tiles(d.total).map((x) => <div key={x.k}><Inside x={x} /></div>)}</div><p className="note">{t('ks.how')}</p>
    {rows.length > 0 && <><div className="kcharts"><Bars title={t('ks.chart_money')} d={d} series={[{ k: 'paid', c: BLUE }, { k: 'refunded', c: ORANGE }]} show={money} /><Bars title={t('ks.chart_bookings')} d={d} series={[{ k: 'requested', c: BLUE }, { k: 'cancelled', c: ORANGE }]} show={(v) => t('ks.n', { n: v })} /></div>
      <div className="split"><h2>{t(d.unit === 'day' ? 'ks.by_day' : 'ks.by_month')}</h2><a className="link" href={`/api/admin/check/summary.csv?${s}`} download>{t('ks.save')}</a></div>
      <Table kind="ksdays"><thead><tr><th>{t('ks.when')}</th>{[...COLS, ...MONEY].map((k) => <th key={k} className="n">{t(`ks.c_${k}`)}</th>)}</tr></thead><tbody>{rows.map((r: Row) => <tr key={r.at}><th scope="row">{d.unit === 'day' ? date(r.at) : `${r.at.slice(5)}/${r.at.slice(0, 4)}`}</th>{COLS.map((k) => <td key={k} className="n">{r[k]}</td>)}{MONEY.map((k) => <td key={k} className="n">{money(r[k])}</td>)}</tr>)}</tbody></Table></>}</> }}</Load>
}
