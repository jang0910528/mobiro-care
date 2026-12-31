// CHECK 입금·매출: 기다리는 입금, 기간의 수납과 매출, 입금 내역과 날짜별 합계
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { isoDay, useApi, useApp, type Row } from '../lib.tsx'
import { Load } from '../ui.tsx'
import { H, Table } from './ui.tsx'

const PRESETS = ['today', 'month', 'last', 'year'] as const
const rangeOf = (k: (typeof PRESETS)[number]) => {
  const now = isoDay(), first = now.slice(0, 7) + '-01'
  if (k === 'last') { const end = new Date(Date.parse(first) - 864e5).toISOString().slice(0, 10); return { from: end.slice(0, 7) + '-01', to: end } }
  return { from: k === 'today' ? now : k === 'month' ? first : now.slice(0, 4) + '-01-01', to: now }
}
export function Sales({ detail }: { detail: (id: string, close: () => void, reload: () => void) => ReactNode }) {
  const { t, money, date } = useApp()
  const [f, set] = useState(() => rangeOf('month')), [test, setTest] = useState(false), [view, setView] = useState<'entries' | 'days'>('entries'), [id, setId] = useState('')
  const arg = new URLSearchParams({ ...f, test: test ? '1' : '0' }).toString(), q = useApi(f.from && f.to && f.from <= f.to ? `/admin/check/sales?${arg}` : null)
  const Lines = ({ rows }: { rows: [string, number, boolean?][] }) => <table className="ledger"><tbody>{rows.map(([k, v, sum]) => <tr key={k} className={sum ? 'sum' : ''}><th>{t(`cks.${k}`)}</th><td>{money(v || 0)}</td></tr>)}</tbody></table>
  return <><H title={t('cks.title')}><a className="btn line" href={`/api/admin/check/sales.csv?${arg}&view=${view}`} download>{t('csv')}</a></H>
    <div className="chips tabs3" role="group" aria-label={t('cks.period')}>{PRESETS.map((k) => { const r = rangeOf(k); return <button key={k} type="button" className="chip" aria-pressed={r.from === f.from && r.to === f.to} onClick={() => set(r)}>{t(`cks.p_${k}`)}</button> })}</div>
    <div className="filters range"><input type="date" aria-label={t('ckst.from')} value={f.from} max={f.to} onChange={(e) => set({ ...f, from: e.target.value })} /><span aria-hidden>~</span><input type="date" aria-label={t('ckst.to')} value={f.to} min={f.from} onChange={(e) => set({ ...f, to: e.target.value })} /><label className="chip"><input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />{t('cpo.test_only')}</label></div>
    <Load q={q}>{(d) => <>
      <div className="todo two">{([['reported', 'todo=payments'], ['waiting', 'status=accepted']] as const).map(([k, to]) => <Link key={k} to={`/check/bookings?${to}`} className={d.wait[k] ? 'has' : ''}><b>{d.wait[k]}</b><span>{t(`cks.w_${k}`)}{d.wait[k] > 0 && <small className="muted"> {money(d.wait[`${k}_due`])}</small>}</span></Link>)}</div>
      <div className="moneys"><section><h2>{t('cks.h_in')}</h2><Lines rows={[['received', d.sum.received], ['refunded', -d.sum.refunded], ['net', d.sum.received - d.sum.refunded, true]]} /></section>
        <section><h2>{t('cks.h_sales', { n: d.sum.jobs })}</h2><Lines rows={[['sales', d.sum.sales], ['expert', -d.sum.expert], ['mobiro', d.sum.mobiro, true]]} /></section></div>
      <p className="note">{t('cks.how')}</p>
      <div className="chips tabs3" role="group" aria-label={t('cks.title')}>{(['entries', 'days'] as const).map((k) => <button key={k} type="button" className="chip" aria-pressed={view === k} onClick={() => setView(k)}>{t(k === 'days' && d.unit === 'month' ? 'cks.v_months' : `cks.v_${k}`)}</button>)}</div>
      {view === 'entries' ? d.entries.length ? <>{d.more && <p className="note">{t('cks.more', { n: d.entries.length })}</p>}<Table key="entries"><thead><tr>{['c.code', 'cks.at', 'cks.kind', 'actor.customer'].map((k) => <th key={k}>{t(k)}</th>)}<th className="n">{t('cpo.amount')}</th><th>{t('cka.to_account')}</th><th>{t('cka.bank_ref')}</th><th /></tr></thead><tbody>{d.entries.map((l: Row) => <tr key={l.id}><td>{l.code}</td><td>{date(l.at, { time: true })}</td><td>{t(`cka.l_${l.kind}`)}{l.fix && ` (${t('cka.fix')})`}</td><td>{l.customer}</td><td className="n"><b>{money(l.amount)}</b></td><td>{l.to_account || '-'}</td><td>{l.bank_ref}</td><td><button type="button" className="link" onClick={() => setId(l.booking_id)}>{t('open_detail')}</button></td></tr>)}</tbody></Table></> : <p className="state">{t('cks.none')}</p>
        : d.rows.length ? <Table key="days"><thead><tr><th>{t(d.unit === 'month' ? 'f.month' : 'cks.date')}</th>{['received', 'refunded', 'jobs', 'sales', 'expert', 'mobiro'].map((k) => <th key={k} className="n">{t(`cks.${k}`)}</th>)}</tr></thead><tbody>{d.rows.map((r: Row) => <tr key={r.date}><td>{r.date}</td>{['received', 'refunded'].map((k) => <td key={k} className="n">{r[k] ? money(k === 'refunded' ? -r[k] : r[k]) : '-'}</td>)}<td className="n">{r.jobs || '-'}</td><td className="n">{r.jobs ? money(r.sales) : '-'}</td><td className="n">{r.expert ? money(-r.expert) : '-'}</td><td className="n">{r.jobs ? <b>{money(r.mobiro)}</b> : '-'}</td></tr>)}</tbody></Table> : <p className="state">{t('cks.none')}</p>}
    </>}</Load>
    {id && detail(id, () => setId(''), q.reload)}</>
}
