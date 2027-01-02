// 전문가 관리: 상태마다 몇 명인지, 사람마다 카드 하나, 누르면 같은 주소에 id가 붙은 상세 화면. 알림의 주소(?id=)로도 바로 열린다
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ArrowLeft, ChevronRight, Phone, Search, SlidersHorizontal, UserRound } from 'lucide-react'
import { api, fileUrl, useApi, useApp, type Row } from '../lib.tsx'
import { Files, Form, Load, Sheet, Status } from '../ui.tsx'
import { useSeen } from '../inbox.tsx'
import { WorkHours } from '../check/WorkHours.tsx'
import { ALL_BRANDS } from '../../../shared/check.ts'
import { BANKS } from '../../../shared/banks.ts'
import { Choose, ChooseRegion, usePut } from './filters.tsx'
import { MemberInfo } from './members.tsx'
import { H } from './ui.tsx'
import './experts.css'

const WAITING = 'applied,reviewing', TABS = [['all', ''], ['waiting', WAITING], ['approved', 'approved'], ['unfinished', 'unfinished']] as const
const FILTERS = ['status', 'region', 'ev'], REASON = ['needs_info', 'rejected', 'suspended']
const Face = ({ id }: { id?: string | null }) => <span className="xface">{id ? <img src={fileUrl(id)} alt="" loading="lazy" decoding="async" /> : <UserRound size={30} strokeWidth={1.6} aria-hidden />}</span>

export function Experts() {
  const [sp] = useSearchParams(), id = sp.get('id'), member = sp.get('member'), list = new URLSearchParams(sp), at = useRef(0), open = id ?? member
  list.delete('id'); list.delete('member')
  const q = useApi<Row[]>(`/admin/check/experts?all=1&${list}`), n = useApi('/admin/check/experts/counts'), go = useNavigate(), from = useLocation().state?.list
  // 상세는 맨 위에서, 목록은 보던 자리에서 시작한다
  useLayoutEffect(() => { scrollTo(0, open ? 0 : at.current) }, [open])
  const back = () => from ? go(-1) : go({ search: list.toString() }, { replace: true })
  if (id) return <Expert key={id} id={id} back={back} reload={() => { q.reload(); n.reload() }} />
  if (member) return <Unfinished key={member} id={member} back={back} />
  return <List q={q} counts={n.data} list={list} leave={() => { at.current = scrollY }} />
}
function List({ q, counts, list, leave }: { q: { data?: Row[]; error?: any; reload: () => void }; counts?: Row; list: URLSearchParams; leave: () => void }) {
  const { t } = useApp(), [sp, put] = usePut(), now = sp.get('status') ?? '', term = sp.get('q') ?? '', [text, setText] = useState(term), [more, setMore] = useState(false), n = FILTERS.filter((k) => sp.get(k)).length
  useEffect(() => { const x = text.trim(); if (x === term) return; const id = setTimeout(() => put({ q: x }), 350); return () => clearTimeout(id) }, [text, term])
  return <><H title={t('cx.title')} />
    <div className="xcount" role="group" aria-label={t('f.status')}>{TABS.map(([k, v]) => <button key={k} type="button" className={k} aria-pressed={now === v} onClick={() => put({ status: v })}><span>{t(`cx.n_${k}`)}</span><b>{counts?.[k] ?? '-'}</b></button>)}</div>
    <div className="xfind" role="search"><label><Search size={20} aria-hidden /><input type="search" placeholder={t('cx.search')} aria-label={t('cx.search')} value={text} onChange={(e) => setText(e.target.value)} /></label><button type="button" className="btn" aria-expanded={more} onClick={() => setMore(!more)}><SlidersHorizontal size={19} aria-hidden />{t('cx.filter')}{n > 0 && <i>{n}</i>}</button></div>
    {more && <div className="afbox xfilter"><Choose k="status" name={t('f.status')} list={[[WAITING, t('cx.n_waiting')], ...['applied', 'reviewing', 'approved', 'needs_info', 'rejected', 'suspended'].map((x) => [x, t('ss.' + x)] as const), ['unfinished', t('cx.n_unfinished')]]} /><ChooseRegion /><Choose k="ev" name={t('ck.ev_cars')} list={[['1', t('af.ev_yes')], ['0', t('af.ev_no')]]} />{n > 0 && <button type="button" className="link" onClick={() => put(Object.fromEntries(FILTERS.map((k) => [k, ''])))}>{t('af.reset')}</button>}</div>}
    <Load q={q} empty={<p>{t(n || term ? 'af.none' : 'empty.data')}</p>}>{(d: Row[]) => <div className="xlist">{d.map((e) => <Card key={e.id} e={e} list={list} leave={leave} />)}</div>}</Load></>
}
function Card({ e, list, leave }: { e: Row; list: URLSearchParams; leave: () => void }) {
  const { t, date } = useApp(), to = new URLSearchParams(list), areas: string[] = e.regions ?? [], left = e.status === 'unfinished'
  to.set(left ? 'member' : 'id', e.id)
  return <Link className="xpcard" to={{ search: to.toString() }} state={{ list: true }} onClick={leave}><Face id={e.photo} /><span className="xbody">
    <span className="xname"><b>{e.name}</b><Badge s={e.status} /></span>
    <span>{e.phone ?? t('cx.no_phone')}</span>
    <span>{left ? t('mb.unfinished_state') : `${t('cx.years', { n: e.career_years })} · ${!areas.length ? t('cx.no_region') : areas.length > 2 ? t('cx.more_regions', { list: areas.slice(0, 2).join(', '), n: areas.length - 2 }) : areas.join(', ')}`}</span>
    <small>{t(left ? 'cx.joined' : 'cx.registered', { at: date(e.created_at) })}{e.is_test && ` · ${t('test')}`}</small></span><ChevronRight size={22} aria-hidden /></Link>
}
/** 신청과 검토 중은 모두 심사를 기다리는 것이라 목록에서는 한 이름으로 부른다 */
const Badge = ({ s }: { s: string }) => { const { t } = useApp(); return s === 'unfinished' || WAITING.includes(s) ? <span className={'status ' + (s === 'unfinished' ? 'off' : 'warn')}>{t(s === 'unfinished' ? 'cx.n_unfinished' : 'cx.n_waiting')}</span> : <Status s={s} ns="ss" /> }

const Top = ({ title, back }: { title: string; back: () => void }) => { const { t } = useApp(); return <><button type="button" className="xback" onClick={back}><ArrowLeft size={20} aria-hidden />{t('cx.back')}</button><H title={title} /></> }
const Box = ({ title, children }: { title: string; children: ReactNode }) => <div className="xbox"><h2>{title}</h2>{children}</div>
const Rows = ({ rows }: { rows: [string, ReactNode][] }) => { const { t } = useApp(); return <dl className="xrows">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl> }
const tags = (list: string[]) => list.length > 0 && <span className="xtags">{list.map((x) => <i key={x}>{x}</i>)}</span>

function Unfinished({ id, back }: { id: string; back: () => void }) {
  const { t } = useApp()
  return <><Top title={t('cx.detail')} back={back} /><div className="xbox xone"><MemberInfo id={id} /></div></>
}
function Expert({ id, back, reload }: { id: string; back: () => void; reload: () => void }) {
  const { t, L, money, date } = useApp(), q = useApi(`/admin/check/experts/${id}`)
  useSeen('admin', `/check/experts?id=${id}`)
  return <><Top title={t('cx.detail')} back={back} /><Load q={q}>{({ expert: e, stats, regions, certs, docs, photos, history }) => {
    const bank = !e.bank_account ? '' : e.bank_confirmed_at ? 'ok' : e.bank_note ? 'rejected' : 'waiting', review = <Review key="review" e={e} done={() => { q.reload(); reload() }} />, wait = WAITING.includes(e.status)
    return <>
      <div className="xbox xhero"><a className="xpic" href={photos.length ? fileUrl(photos.at(-1).id) : undefined} target="_blank" rel="noopener" aria-label={t('cp.photo')}><Face id={photos.at(-1)?.id} /></a>
        <div><p className="xname"><b>{e.name}</b><Status s={e.status} ns="ss" />{e.is_test && <small>{t('test')}</small>}</p><p>{e.phone ?? t('cx.no_phone')}</p><p className="xdates"><small>{t('cx.registered', { at: date(e.created_at) })}</small>{e.approved_at && <small>{t('cx.approved_at', { at: date(e.approved_at) })}</small>}</p></div>
        <ul>{[[t('cp.years'), t('cx.n_years', { n: e.career_years })], [t('cx.done'), t('cx.n_done', { n: stats.completed })], [t('cx.rating'), stats.rating ? `★ ${stats.rating} (${stats.reviews})` : '-'], [t('cx.areas'), t('cx.n_areas', { n: regions.length })]].map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}</ul>
        <div className="xlinks">{e.phone && <a className="btn line" href={`tel:${e.phone}`}><Phone size={18} aria-hidden />{t('cx.call')}</a>}<Link className="btn line" to={`/check/performance?expert=${e.id}${e.is_test ? '&test=1' : ''}`}>{t('kp.see')}</Link></div></div>
      <div className="xcols">
        <Box title={t('cx.docs')}><h3>{t('cp.cert_file')}</h3>{certs.length ? <Files list={certs} /> : <p className="muted">{t('none')}</p>}<h3>{t('cp.docs')}</h3>{docs.length ? <Files list={docs} /> : <p className="muted">{t('none')}</p>}</Box>
        {wait && review}
        <Box title={t('cx.career')}><Rows rows={[['cp.career', <span className="pre">{e.career}</span>], ['cp.certs', e.certificates && <span className="pre">{e.certificates}</span>], ['cp.intro', <span className="pre">{e.intro}</span>], ['cp.notice', e.notice && <span className="pre">{e.notice}</span>]]} /></Box>
        <Box title={t('cx.can')}><Rows rows={[['ck.brands', tags(e.brands.map((b: string) => b === ALL_BRANDS ? t('ck.all_brands') : b))], ['ck.equipment', tags(e.equipment.map((x: string) => t(`eq.${x}`)))], ['cp.ev', t(e.ev ? 'af.ev_yes' : 'af.ev_no')]]} /></Box>
        <Box title={t('ck.travel')}>{regions.length ? <ul className="xfees">{regions.map((r: Row) => <li key={r.region_id}><span>{L(r, 'name')}</span><b>{money(r.travel_fee)}</b></li>)}</ul> : <p className="muted">{t('cx.no_region')}</p>}</Box>
        <Box title={t('ck.hours')}>{Object.keys(e.hours).length ? <WorkHours hours={e.hours} /> : <p className="muted">{t('cx.no_hours')}</p>}</Box>
        <Box title={t('cp.bank')}>{bank ? <p className="xbank"><span>{BANKS[e.bank_bin]} ****{e.bank_account.slice(-4)}</span><span className={'status ' + (bank === 'ok' ? 'ok' : bank === 'waiting' ? 'warn' : 'bad')}>{t(`cp.acct_${bank}`)}</span><Link className="link" to={`/check/payouts?expert=${e.id}`}>{t('cpo.see_account')}</Link></p> : <p className={e.bank_info ? 'pre' : 'muted'}>{e.bank_info || t('none')}</p>}</Box>
        {!wait && review}
        <Box title={t('history')}>{history.length ? <ol className="xhist">{history.map((h: Row, i: number) => <li key={i}><b>{typeof h.detail.after === 'string' ? t('ss.' + h.detail.after) : t('cka.edited')}</b><small>{date(h.at, { time: true })} {h.actor}</small>{h.detail.note && <p className="pre">{h.detail.note}</p>}</li>)}</ol> : <p className="muted">{t('none')}</p>}</Box>
      </div></> }}</Load></>
}
/** 심사: 결과를 누르면 무엇이 달라지는지 알리고, 사유가 필요한 것은 사유를 받는다 */
function Review({ e, done }: { e: Row; done: () => void }) {
  const { t, toast } = useApp(), [to, setTo] = useState('')
  return <Box title={t('cx.review')}>{e.review_note && <blockquote>{e.review_note}</blockquote>}<p className="muted">{t(`cx.now_${e.status}`)}</p>
    <div className="xacts">{['approved', 'needs_info', 'reviewing', 'rejected', 'suspended'].filter((x) => x !== e.status).map((x) => <button key={x} type="button" className={'btn ' + (x === 'approved' ? 'main' : 'line') + (['rejected', 'suspended'].includes(x) ? ' no' : '')} onClick={() => setTo(x)}>{t(`cx.do_${x}`)}</button>)}</div>
    {to && <Sheet title={t(`cx.do_${to}`)} onClose={() => setTo('')}><p>{t(`cx.how_${to}`, { name: e.name })}</p><Form submit={t(`cx.do_${to}`)} fields={[{ k: 'note', label: t(REASON.includes(to) ? 'cx.reason' : 'cx.note'), type: 'area', req: REASON.includes(to) }]} onSubmit={async (v) => { await api('POST', `/admin/check/experts/${e.id}`, { status: to, note: v.note ?? '' }); toast(t('ok.saved')); setTo(''); done() }} /></Sheet>}</Box>
}
