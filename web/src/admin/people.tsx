// 할 일 화면의 회원 현황: 지금 일반 회원과 전문가의 수, 일별·월별·연도별 가입
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useApi, useApp, type Row } from '../lib.tsx'
import { Load } from '../ui.tsx'
import { Bars, BLUE, ORANGE } from './summary.tsx'

const UNITS = ['day', 'month', 'year'] as const
type Unit = (typeof UNITS)[number]
const WHO = [['customers', '/check/members'], ['experts', '/check/experts?status=approved']] as const
export function People() {
  const { t, date } = useApp(), [unit, setUnit] = useState<Unit>('month'), [at, setAt] = useState(''), q = useApi(`/admin/check/people?${new URLSearchParams({ unit, ...(at ? { at } : {}) })}`), n = (v: number) => t('pp.n', { n: v.toLocaleString('vi-VN') })
  // 기준을 바꾸는 동안 앞의 숫자를 그대로 두어 화면이 접혔다 펴지지 않게 한다
  const last = useRef<Row>(undefined); if (q.data) last.current = q.data
  const label = (k: string) => (k.length === 4 ? t('pp.y', { y: k }) : k.length === 7 ? t('pp.ym', { m: Number(k.slice(5)), y: k.slice(0, 4) }) : date(k))
  return <><div className="split"><h2>{t('pp.title')}</h2><Link className="link" to="/check/members">{t('pp.more')}</Link></div>
    <Load q={{ ...q, data: q.data ?? last.current }}>{(d) => { const rows = d.rows.filter((r: Row) => r.customers || r.experts).reverse(); return <>
      <div className="ksum pnow">{WHO.map(([k, to]) => <Link key={k} to={to}><span className="kname">{t(`pp.${k}`)}</span><b className="kbig">{n(d.now[k])}</b><dl>{(['today', 'month', 'year'] as const).map((p) => <div key={p}><dt>{t(`pp.${p}`)}</dt><dd>{n(d.now[p][k])}</dd></div>)}<div><dt>{t(k === 'customers' ? 'pp.both' : 'pp.waiting')}</dt><dd>{n(k === 'customers' ? d.now.both : d.now.waiting)}</dd></div></dl></Link>)}</div>
      <div className="pbar"><div className="kpick" role="group" aria-label={t('pp.unit')}>{UNITS.map((u) => <button key={u} type="button" className="chip" aria-pressed={u === unit} onClick={() => { setUnit(u); setAt('') }}>{t(`pp.u_${u}`)}</button>)}</div>
        {unit !== 'year' && <select aria-label={t('kp.period')} value={at} onChange={(e) => setAt(e.target.value)}><option value="">{t(`pp.last_${unit}`)}</option>{d.choices.map((c: string) => <option key={c} value={c}>{label(c)}</option>)}</select>}</div>
      <div className="pgrow"><Bars key={unit + at} title={t('pp.chart')} d={d} series={[{ k: 'customers', c: BLUE }, { k: 'experts', c: ORANGE }]} show={n} name={(r) => label(r.at)} />
        <div className="kchart">{rows.length ? <table className="ptab"><thead><tr><th>{t('ks.when')}</th>{WHO.map(([k]) => <th key={k}>{t(`pp.${k}`)}</th>)}</tr></thead><tbody>{rows.map((r: Row) => <tr key={r.at}><th scope="row">{label(r.at)}</th>{WHO.map(([k]) => <td key={k}><b>{r[k] ? `+${r[k]}` : '0'}</b><small>{t('pp.all', { n: r[`${k}_all`] })}</small></td>)}</tr>)}</tbody></table> : <p className="muted">{t('pp.none')}</p>}</div></div>
      {d.now.tests > 0 && <p className="note ptests">{t('mb.tests', { n: d.now.tests })}</p>}
      <details className="khow"><summary>{t('ks.how_title')}</summary><p className="pre">{t('pp.how')}</p></details></> }}</Load></>
}
