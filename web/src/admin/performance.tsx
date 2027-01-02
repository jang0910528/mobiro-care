// 전문가 실적: 기간을 골라 전문가마다 건수, 매출, 지급, 평점을 견주고, 한 사람을 열면 날짜별 흐름과 예약별 근거가 나온다
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { carTitle } from '../../../shared/check.ts'
import { useApi, useApp, type Row } from '../lib.tsx'
import { Load, Sheet } from '../ui.tsx'
import { Bars, BLUE, ORANGE, PeriodBar, Tests, useAsked } from './summary.tsx'
import { H, Table } from './ui.tsx'

const SORTS = ['cost', 'completed', 'unpaid', 'rating'] as const
export function Performance() {
  const { t, money, date } = useApp(), [f, put] = useAsked(), [sp] = useSearchParams(), [id, setId] = useState(sp.get('expert') ?? ''), [sort, setSort] = useState<(typeof SORTS)[number]>('cost')
  const s = new URLSearchParams(f).toString(), q = useApi(f.from && f.to ? `/admin/check/summary/experts?${s}` : null), n = (v: number) => t('ks.n', { n: v.toLocaleString('vi-VN') })
  const sub = (v: number, c: number) => <>{money(v)}{c > 0 && <small className="muted"> {n(c)}</small>}</>
  return <><H title={t('kp.title')} /><PeriodBar f={f} put={put} />
    <Load q={q}>{(d) => { const rows = [...d.rows].sort((a: Row, b: Row) => (b[sort] ?? 0) - (a[sort] ?? 0)), top = Math.max(1, ...rows.map((r: Row) => r.cost)), who = d.rows.find((r: Row) => r.id === id), x = d.total; return <>
      <Tests n={d.tests} see={() => put({ test: '1' })} />
      <div className="ksum">{([['done', n(x.completed), [['requested', n(x.requested)], ['cancelled', n(x.cancelled)]]], ['cost', money(x.cost), [['jobs', n(x.jobs)]]], ['pay', money(x.pay), [['paid_out', money(x.paid_out)], ['unpaid', money(x.unpaid)]]], ['sales', money(x.sales), []]] as [string, string, [string, string][]][]).map(([k, big, more]) => <div key={k}><span className="kname">{t(`kp.t_${k}`)}</span><b className="kbig">{big}</b>{more.length > 0 && <dl>{more.map(([m, v]) => <div key={m}><dt>{t(`kp.c_${m}`)}</dt><dd>{v}</dd></div>)}</dl>}</div>)}</div>
      <div className="split"><h2>{t('kp.list', { n: rows.length })}</h2><div className="kact"><select aria-label={t('ck.sort')} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>{SORTS.map((k) => <option key={k} value={k}>{t(`kp.s_${k}`)}</option>)}</select><a className="link" href={`/api/admin/check/summary/experts.csv?${s}`} download>{t('ks.save')}</a></div></div>
      {rows.length ? <Table kind="kperf"><thead><tr><th>{t('actor.expert')}</th>{['requested', 'completed', 'cancelled', 'cost', 'pay', 'unpaid', 'sales', 'rating'].map((k) => <th key={k} className="n">{t(`kp.c_${k}`)}</th>)}<th /></tr></thead>
        <tbody>{rows.map((r: Row) => <tr key={r.id} className={r.jobs ? '' : 'idle'}><td>{r.name}{r.status !== 'approved' && <small className="muted"> {t(`ss.${r.status}`)}</small>}<i className="kline" aria-hidden><i style={{ width: `${(r.cost / top) * 100}%` }} /></i></td><td className="n">{r.requested}</td><td className="n"><b>{r.completed}</b></td><td className="n">{r.cancelled}</td><td className="n"><b>{money(r.cost)}</b></td><td className="n">{money(r.pay)}</td><td className={r.unpaid ? 'n warn-text' : 'n'}>{sub(r.unpaid, r.unpaid_n)}</td><td className="n">{money(r.sales)}</td><td className="n">{r.rating == null ? '-' : `${r.rating} (${r.reviews})`}</td><td><button type="button" className="link" onClick={() => setId(r.id)}>{t('open_detail')}</button></td></tr>)}</tbody>
        <tfoot><tr><th scope="row">{t('ckst.total')}</th>{['requested', 'completed', 'cancelled'].map((k) => <td key={k} className="n">{x[k]}</td>)}{['cost', 'pay', 'unpaid', 'sales'].map((k) => <td key={k} className="n">{money(x[k])}</td>)}<td className="n">-</td><td /></tr></tfoot></Table> : <p className="state">{t('kp.none')}</p>}
      <details className="khow"><summary>{t('ks.how_title')}</summary><p>{t('kp.how')}</p></details>
      {who && <One key={id} e={who} s={s} span={`${date(d.from)} ~ ${date(d.to)}`} close={() => setId('')} />}</> }}</Load></>
}
function One({ e, s, span, close }: { e: Row; s: string; span: string; close: () => void }) {
  const { t, money, date } = useApp(), jobs = useApi<Row[]>(`/admin/check/summary/jobs?${s}&expert=${e.id}`), days = useApi(`/admin/check/summary?${s}&expert=${e.id}`), n = (v: number) => t('ks.n', { n: v })
  const state = (j: Row) => j.state === 'paid' ? t('ks.st_paid', { at: date(j.paid_at) }) + (j.bank_ref && `, ${t('cka.bank_ref')} ${j.bank_ref}`) : j.state === 'window' ? t('ks.st_window', { at: date(j.ready_at) }) : t(`ks.st_${j.state}`)
  const facts: [string, string | null][] = [['requested', n(e.requested)], ['confirmed', n(e.confirmed)], ['completed', n(e.completed)], ['cancelled', n(e.cancelled)], ['cancelled_expert', n(e.cancelled_expert)], ['no_show', n(e.no_show)], ['rating', e.rating == null ? null : `${e.rating} (${e.reviews})`], ['disputes', n(e.disputes)], ['accept_minutes', e.accept_minutes == null ? null : t('kp.min', { n: e.accept_minutes })], ['report_hours', e.report_hours == null ? null : t('kp.hour', { n: e.report_hours })]]
  return <Sheet title={t('kp.one', { name: e.name })} onClose={close}><p className="muted">{span}</p>
    <h3>{t('kp.work')}</h3><dl className="kfacts">{facts.map(([k, v]) => <div key={k}><dt>{t(`kp.c_${k}`)}</dt><dd>{v ?? '-'}</dd></div>)}</dl>
    <h3>{t('kp.money')}</h3><table className="ledger"><tbody><tr><th>{t('ks.e_cost')}<small>{n(e.jobs)}</small></th><td>{money(e.cost)}</td></tr><tr><th>{t('ks.e_pay')}{e.travel > 0 && <small>{t('ks.travel', { v: money(e.travel) })}</small>}</th><td>-{money(e.pay)}</td></tr><tr className="sum"><th>{t('ks.sales')}</th><td>{money(e.sales)}</td></tr><tr><th>{t('ks.e_paid_out')}<small>{n(e.paid_n)}</small></th><td>{money(e.paid_out)}</td></tr><tr><th>{t('ks.e_unpaid')}<small>{n(e.unpaid_n)}</small></th><td>{money(e.unpaid)}</td></tr></tbody></table>
    <Load q={days}>{(d) => d.rows.length > 1 && d.total.requested + d.total.completed > 0 ? <Bars title={t('kp.flow')} d={d} series={[{ k: 'requested', c: BLUE }, { k: 'completed', c: ORANGE }]} show={n} /> : null}</Load>
    <h3>{t('kp.basis')}</h3><Load q={jobs}>{(d: Row[]) => d.length ? <ol className="entries kbasis">{d.map((j) => <li key={j.id}><div className="split"><b>{j.customer}</b><b>{money(j.pay)}</b></div><small>{date(j.at)}, {j.code}, {carTitle(j.vehicle)}, {t(`cst.${j.status}`)}</small><small>{t('ks.split', { cost: money(j.cost), sales: money(j.sales) })}{j.travel > 0 && `, ${t('ks.travel', { v: money(j.travel) })}`}</small><small className={j.state === 'paid' ? 'ok-text' : 'warn-text'}>{state(j)}</small></li>)}</ol> : <p className="muted">{t('ks.no_jobs')}</p>}</Load>
    <p className="klinks"><Link className="link" to={`/check/experts?id=${e.id}`}>{t('kp.go_expert')}</Link><Link className="link" to={`/check/payouts?expert=${e.id}`}>{t('ks.go_pay')}</Link></p></Sheet>
}
