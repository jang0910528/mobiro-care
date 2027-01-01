// 회원·최근 접속: 고객 앱 회원, 전문가로 가입만 하고 신청서를 내지 않은 사람. 한 사람을 누르면 접속 이력이 열린다
import { useState } from 'react'
import { Choose, More } from './filters.tsx'
import { Link, useSearchParams } from 'react-router'
import { useApi, useApp, type Row } from '../lib.tsx'
import { Load, Sheet } from '../ui.tsx'
import { H, Subs, Table } from './ui.tsx'

const TABS = ['customer', 'unfinished'] as const
type Kind = (typeof TABS)[number]
/** 며칠 전인지. 날짜는 베트남이 아니라 보는 사람의 하루로 센다 */
function useAgo() {
  const { t } = useApp(), day = (v: Date) => new Date(v.getFullYear(), v.getMonth(), v.getDate()).getTime()
  return (at: string | null) => { if (!at) return t('mb.never'); const n = Math.round((day(new Date()) - day(new Date(at))) / 864e5); return n <= 0 ? t('mb.today') : n === 1 ? t('mb.yesterday') : t('mb.days', { n }) }
}
export function Members() {
  const { t, date } = useApp(), [sp, setSp] = useSearchParams(), kind: Kind = sp.get('kind') === 'unfinished' ? 'unfinished' : 'customer', term = sp.get('q') ?? '', [text, setText] = useState(term), [id, setId] = useState('')
  const q = useApi(`/admin/check/members?${new URLSearchParams({ kind, q: term, ...(sp.get('seen') ? { seen: sp.get('seen')! } : {}), ...(kind === 'customer' && sp.get('booked') ? { booked: sp.get('booked')! } : {}) })}`), ago = useAgo(), put = (k: string, v: string) => setSp((o) => { const n = new URLSearchParams(o); if (v) n.set(k, v); else n.delete(k); return n })
  return <><H title={t('mb.title')} /><Subs label={t('mb.title')} now={kind} go={(k) => put('kind', k)} list={TABS.map((k) => [k, q.data ? t('mb.tab_n', { name: t(`mb.${k}`), n: q.data.counts[k] }) : t(`mb.${k}`)] as const)} />
    <form className="filters" onSubmit={(e) => { e.preventDefault(); put('q', text.trim()) }}><input type="search" placeholder={t('mb.search')} aria-label={t('mb.search')} value={text} onChange={(e) => setText(e.target.value)} /></form>
    <More keys={kind === 'customer' ? ['seen', 'booked'] : ['seen']}><Choose k="seen" name={t('mb.seen')} list={['d7', 'd30', 'away'].map((x) => [x, t(`af.seen_${x}`)] as const)} />{kind === 'customer' && <Choose k="booked" name={t('mb.bookings')} list={[['yes', t('af.booked_yes')], ['no', t('af.booked_no')]]} />}</More>
    <p className="note mbnote">{t(`mb.${kind}_how`)}</p>
    <Load q={q}>{(d) => d.rows.length ? <>{d.more && <p className="note mbnote">{t('mb.first', { n: d.rows.length })}</p>}<Table kind="mblist"><thead><tr>{['name', 'seen', 'opens', 'contact', 'joined'].map((k) => <th key={k}>{t(`mb.${k}`)}</th>)}{kind === 'customer' && <th className="n">{t('mb.bookings')}</th>}<th /></tr></thead>
      <tbody>{d.rows.map((m: Row) => <tr key={m.id}><td>{m.name}{m.is_test && <small className="muted"> {t('test')}</small>}{m.status === 'blocked' && <small className="bad-text"> {t('us.blocked')}</small>}</td><td><b>{ago(m.seen_at)}</b>{m.seen_at && <small className="muted vway">{date(m.seen_at, { time: true })}</small>}</td><td>{t('vs.times', { n: m.opens })}</td><td>{m.phone ? <a href={`tel:${m.phone}`}>{m.phone}</a> : '-'}<small className="muted vway">{m.zalo ? t('mb.zalo') : m.email}</small></td><td>{date(m.created_at, { time: true })}</td>{kind === 'customer' && <td className="n">{t('ks.n', { n: m.bookings })}</td>}<td><button type="button" className="link" onClick={() => setId(m.id)}>{t('mb.open')}</button></td></tr>)}</tbody></Table></> : <p className="state">{t(sp.get('seen') || sp.get('booked') ? 'af.none' : term ? 'mb.not_found' : `mb.${kind}_none`)}</p>}</Load>
    {id && <One key={id} id={id} close={() => setId('')} />}</>
}
function One({ id, close }: { id: string; close: () => void }) {
  const { t, date } = useApp(), q = useApi(`/admin/check/members/${id}`), ago = useAgo()
  return <Sheet title={q.data?.member.name ?? t('mb.title')} onClose={close}><Load q={q}>{({ member: m, access }) => { const facts: [string, React.ReactNode][] = [['seen', m.seen_at ? `${ago(m.seen_at)}, ${date(m.seen_at, { time: true })}` : ago(null)], ['phone', m.phone && <a href={`tel:${m.phone}`}>{m.phone}</a>], ['email', m.email], ['login', m.zalo && t('mb.zalo')], ['joined', date(m.created_at, { time: true })], ['state', m.unfinished ? t('mb.unfinished_state') : m.expert && `${t('actor.expert')}, ${t('ss.' + m.expert)}`]]; return <>
    <dl className="info">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="pair"><dt>{t(`mb.${k}`)}</dt><dd>{v}</dd></div>)}</dl>
    {m.bookings > 0 && m.phone && <p><Link className="link" to={`/check/bookings?q=${encodeURIComponent(m.phone)}`}>{t('mb.see_bookings', { n: m.bookings })}</Link></p>}
    <h3>{t('mb.history')}</h3>{access.length ? <ol className="entries mbhist">{access.map((a: Row) => <li key={a.id}><b>{date(a.at, { time: true })}</b><small>{a.app ? [t(`vs.a_${a.app}`), t(`vs.d_${a.device}`), t(`vs.o_${a.os}`)].join(', ') : t('mb.login_only')}</small></li>)}</ol> : <p className="muted">{t('mb.no_history')}</p>}
    <p className="muted">{t('mb.how')}</p></> }}</Load></Sheet>
}
/** 전문가 화면에서 미완료 가입자로 가는 길. 없으면 나오지 않는다 */
export function Unfinished() {
  const { t } = useApp(), q = useApi('/admin/check/members/count'), n = q.data?.unfinished ?? 0
  return n ? <p className="note mbnote">{t('mb.unfinished_n', { n })} <Link className="link" to="/check/members?kind=unfinished">{t('vs.bots_see')}</Link></p> : null
}
