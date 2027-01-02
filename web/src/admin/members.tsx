// 회원·최근 접속: 고객 앱 회원, 전문가로 가입만 하고 신청서를 내지 않은 사람. 한 사람을 누르면 접속 이력이 열린다
import { useState } from 'react'
import { ChevronDown, ChevronRight, Clock } from 'lucide-react'
import { Link } from 'react-router'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Load, Sheet } from '../ui.tsx'
import { Choose, usePut } from './filters.tsx'
import { Find, Rows } from './parts.tsx'
import { H } from './ui.tsx'

const TABS = ['customer', 'unfinished'] as const
type Kind = (typeof TABS)[number]
/** 며칠 전인지. 함께 보이는 시각이 베트남 시각이므로 날짜도 베트남의 하루로 센다 */
function useAgo() {
  const { t } = useApp(), day = (v: Date) => Date.parse(v.toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }))
  return (at: string | null) => { if (!at) return t('mb.never'); const n = Math.round((day(new Date()) - day(new Date(at))) / 864e5); return n <= 0 ? t('mb.today') : n === 1 ? t('mb.yesterday') : t('mb.days', { n }) }
}
const clock = (at: string) => new Date(at).toLocaleTimeString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })
/** 읽기 쉽게 띄운 번호. 모르는 나라의 번호는 그대로 둔다 */
const spaced = (v: string) => v.replace(/^\+84(\d{3})(\d{3})(\d{3})$/, '+84 $1 $2 $3').replace(/^\+82(\d{2})(\d{4})(\d{4})$/, '+82 $1 $2 $3')
/** 회원 카드. 이름을 누르면 이메일과 가입일이 펴지고, 접속 이력은 따로 열린다 */
function Card({ m, kind, open }: { m: Row; kind: Kind; open: () => void }) {
  const { t, date } = useApp(), ago = useAgo(), [more, setMore] = useState(false), when = ago(m.seen_at)
  return <div className="mbcard">
    <div className="mbtop"><button type="button" className="mbname" aria-expanded={more} onClick={() => setMore(!more)}><b>{m.name}</b><ChevronDown size={20} aria-hidden /></button>
      <span className="mbseen" title={m.seen_at ? date(m.seen_at, { time: true }) : undefined}><Clock size={18} role="img" aria-label={t('mb.seen')} /><i className={when === t('mb.today') ? 'now' : ''}>{m.seen_at ? `${when} ${clock(m.seen_at)}` : when}</i></span></div>
    <p>{m.phone ? <a href={`tel:${m.phone}`}>{spaced(m.phone)}</a> : m.email ?? '-'}{m.is_test && <small>{t('test')}</small>}{m.status === 'blocked' && <small className="bad-text">{t('us.blocked')}</small>}</p>
    {more && <Rows rows={[['mb.email', m.email], ['mb.login', m.zalo && t('mb.zalo')], ['mb.joined', date(m.created_at, { time: true })], ['mb.state', kind === 'customer' && (m.unfinished ? t('mb.unfinished_state') : m.expert && t('ss.' + m.expert))]]} />}
    <div className="mbfoot"><span>{t('mb.n_opens', { n: m.opens })}</span>{kind === 'customer' && <span>{t('mb.n_bookings', { n: m.bookings })}</span>}<button type="button" className="mbopen" onClick={open}>{t('mb.open')}<ChevronRight size={18} aria-hidden /></button></div>
  </div>
}
export function Members() {
  const { t } = useApp(), [sp, put] = usePut(), kind: Kind = sp.get('kind') === 'unfinished' ? 'unfinished' : 'customer', keys = kind === 'customer' ? ['seen', 'booked'] : ['seen'], [id, setId] = useState('')
  const sorts = ['seen', 'joined', 'opens', ...(kind === 'customer' ? ['bookings'] : [])], sort = sorts.find((x) => x === sp.get('sort')) ?? 'seen', on = keys.filter((k) => sp.get(k)), test = sp.get('test') === '1' ? '1' : '0'
  const q = useApi(`/admin/check/members?${new URLSearchParams({ kind, sort, test, q: sp.get('q') ?? '', ...Object.fromEntries(on.map((k) => [k, sp.get(k)!])) })}`)
  return <><H title={t('mb.title')} />
    <div className="satabs mbtabs" role="tablist" aria-label={t('mb.title')}>{TABS.map((k) => <button key={k} type="button" role="tab" aria-selected={k === kind} onClick={() => put({ kind: k === 'customer' ? '' : k })}>{t(`mb.${k}`)}{q.data && <> {q.data.counts[k]}</>}</button>)}</div>
    <Find hint={t('mb.search')} keys={keys} n={on.length}><Choose k="seen" name={t('mb.seen')} list={['d7', 'd30', 'away'].map((x) => [x, t(`af.seen_${x}`)] as const)} />{kind === 'customer' && <Choose k="booked" name={t('mb.bookings')} list={[['yes', t('af.booked_yes')], ['no', t('af.booked_no')]]} />}</Find>
    {kind === 'unfinished' && <p className="note mbnote">{t('mb.unfinished_how')}</p>}
    {q.data && (test === '1' ? <p className="note mbnote">{t('mb.tests_on')} <button type="button" className="link" onClick={() => put({ test: '' })}>{t('mb.tests_back')}</button></p> : q.data.counts.tests > 0 && <p className="note mbnote">{t('mb.tests', { n: q.data.counts.tests })} <button type="button" className="link" onClick={() => put({ test: '1' })}>{t('mb.tests_see')}</button></p>)}
    <div className="mbbar"><b>{q.data && t('mb.total', { n: q.data.total })}</b><label><select aria-label={t('mb.sort')} value={sort} onChange={(e) => put({ sort: e.target.value === 'seen' ? '' : e.target.value })}>{sorts.map((x) => <option key={x} value={x}>{t(`mb.by_${x}`)}</option>)}</select><ChevronDown size={18} aria-hidden /></label></div>
    <Load q={q}>{(d) => d.rows.length ? <>{d.more && <p className="note mbnote">{t('mb.first', { n: d.rows.length })}</p>}<div className="xlist mblist">{d.rows.map((m: Row) => <Card key={m.id} m={m} kind={kind} open={() => setId(m.id)} />)}</div></> : <p className="state">{t(on.length ? 'af.none' : sp.get('q') ? 'mb.not_found' : `mb.${kind}_none`)}</p>}</Load>
    {id && <One key={id} id={id} close={() => setId('')} done={q.reload} />}</>
}
/** 테스트 회원으로 정하거나 되돌린다. 데모 계정은 늘 빠지므로 버튼이 없다 */
export function TestMark({ id, test, marked, done }: { id: string; test: boolean; marked: boolean; done: () => void }) {
  const { t, toast } = useApp(), { busy, run } = useAction()
  if (test && !marked) return null
  return <div className="mbtest"><p className="muted">{t(marked ? 'mb.test_is' : 'mb.test_how')}</p><button type="button" className="btn line" disabled={busy} onClick={() => run(async () => { await api('PUT', `/admin/check/members/${id}/test`, { test: !marked }); toast(t(marked ? 'mb.test_undone' : 'mb.test_done')); done() })}>{t(marked ? 'mb.test_undo' : 'mb.test_do')}</button></div>
}
const One = ({ id, close, done }: { id: string; close: () => void; done: () => void }) => { const { t } = useApp(); return <Sheet title={t('mb.detail')} onClose={close}><MemberInfo id={id} done={done} /></Sheet> }
/** 회원 한 사람의 연락처와 접속 이력. 전문가 관리의 미제출 상세도 쓴다 */
export function MemberInfo({ id, done }: { id: string; done?: () => void }) {
  const { t, date } = useApp(), q = useApi(`/admin/check/members/${id}`), ago = useAgo()
  return <Load q={q}>{({ member: m, access }) => { const facts: [string, React.ReactNode][] = [['seen', m.seen_at ? `${ago(m.seen_at)}, ${date(m.seen_at, { time: true })}` : ago(null)], ['phone', m.phone && <a href={`tel:${m.phone}`}>{spaced(m.phone)}</a>], ['email', m.email], ['login', m.zalo && t('mb.zalo')], ['joined', date(m.created_at, { time: true })], ['state', m.unfinished ? t('mb.unfinished_state') : m.expert && `${t('actor.expert')}, ${t('ss.' + m.expert)}`]]; return <>
    <h3>{m.name}{m.is_test && <small className="muted"> {t('test')}</small>}</h3><dl className="info">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="pair"><dt>{t(`mb.${k}`)}</dt><dd>{v}</dd></div>)}</dl>
    {m.bookings > 0 && m.phone && <p><Link className="link" to={`/check/bookings?q=${encodeURIComponent(m.phone)}`}>{t('mb.see_bookings', { n: m.bookings })}</Link></p>}
    <h3>{t('mb.history')}</h3>{access.length ? <ol className="entries mbhist">{access.map((a: Row) => <li key={a.id}><b>{date(a.at, { time: true })}</b><small>{a.app ? [t(`vs.a_${a.app}`), t(`vs.d_${a.device}`), t(`vs.o_${a.os}`)].join(', ') : t('mb.login_only')}</small></li>)}</ol> : <p className="muted">{t('mb.no_history')}</p>}
    <p className="muted">{t('mb.how')}</p><TestMark id={m.id} test={m.is_test} marked={m.marked} done={() => { q.reload(); done?.() }} /></> }}</Load>
}
