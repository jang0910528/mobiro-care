// 예약: 상태마다 몇 건인지, 예약마다 카드 하나, 누르면 같은 주소에 id가 붙은 상세 화면. 알림의 주소(?id=)로도 바로 열린다
import { useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ChevronRight, Phone, UserRound, Wrench } from 'lucide-react'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Load, Sheet, Status, Timeline } from '../ui.tsx'
import { useSeen } from '../inbox.tsx'
import { ModeTag } from '../check/Mode.tsx'
import { MakeLogo } from '../check/Brand.tsx'
import { carTitle, PAY_STATES, payState } from '../../../shared/check.ts'
import { Choose, ChooseExpert, ChoosePeriod, ChooseRegion, Field, usePut } from './filters.tsx'
import { Box, Counts, Find, Rows, Top } from './parts.tsx'
import { PayBox } from './payouts.tsx'
import { Quality } from './quality.tsx'
import { H, secure } from './ui.tsx'

const OVER = ['cancelled', 'no_show'], STATES = ['requested', 'accepted', 'confirmed', 'inspecting', 'reporting', 'disputed', 'completed', 'cancelled', 'no_show']
const TABS = [['all', ''], ['new', 'requested,accepted'], ['work', 'confirmed,inspecting,reporting,disputed'], ['done', 'completed'], ['off', 'cancelled,no_show']] as const
const FILTERS = ['status', 'from', 'to', 'by', 'pay', 'mode', 'region', 'expert', 'real']
const carOf = (b: Row) => [carTitle(b.vehicle), b.seen_year ?? b.vehicle.year].filter(Boolean).join(' ')

export function Bookings() {
  const [sp] = useSearchParams(), id = sp.get('id'), list = new URLSearchParams(sp), at = useRef(0); list.delete('id')
  const q = useApi<Row[]>(`/admin/check/bookings?${list}`), n = useApi('/admin/check/bookings/counts'), go = useNavigate(), from = useLocation().state?.list
  // 상세는 맨 위에서, 목록은 보던 자리에서 시작한다
  useLayoutEffect(() => { scrollTo(0, id ? 0 : at.current) }, [id])
  if (id) return <Page key={id} id={id} back={() => from ? go(-1) : go({ search: list.toString() }, { replace: true })} reload={() => { q.reload(); n.reload() }} />
  return <List q={q} counts={n.data} list={list} leave={() => { at.current = scrollY }} />
}
function List({ q, counts, list, leave }: { q: { data?: Row[]; error?: any; reload: () => void }; counts?: Row; list: URLSearchParams; leave: () => void }) {
  const { t } = useApp(), [sp, put] = usePut(), todo = sp.get('todo'), n = ['status', 'pay', 'mode', 'region', 'expert', 'real'].filter((k) => sp.get(k)).length + (sp.get('from') || sp.get('to') ? 1 : 0), some = n > 0 || !!todo || !!sp.get('q')
  return <><H title={t('cka.bookings')} /><Counts tabs={TABS} ns="bk" counts={counts} />
    <Find hint={t('bk.search')} keys={FILTERS} n={n}><Choose k="status" name={t('f.status')} list={[...TABS.slice(1).filter(([, v]) => v.includes(',')).map(([k, v]) => [v, t(`bk.n_${k}`)] as const), ...STATES.map((x) => [x, t('cst.' + x)] as const)]} />
      <ChoosePeriod><select aria-label={t('af.by')} value={sp.get('by') ?? ''} onChange={(e) => put({ by: e.target.value })}><option value="">{t('af.by_created')}</option><option value="slot">{t('af.by_slot')}</option></select></ChoosePeriod>
      <Choose k="pay" name={t('ck.ps')} list={PAY_STATES.map((x) => [x, t(`ck.ps_${x}`)] as const)} /><Choose k="mode" name={t('ck.modes')} list={['accompany', 'proxy'].map((x) => [x, t(`ck.mode_${x}`)] as const)} /><ChooseRegion /><ChooseExpert />
      <Field name={t('test')}><select name="real" value={sp.get('real') ?? ''} onChange={(e) => put({ real: e.target.value })}><option value="">{t('af.test_in')}</option><option value="1">{t('af.test_out')}</option></select></Field></Find>
    {todo && <button type="button" className="chip xtodo" aria-pressed="true" onClick={() => put({ todo: '' })}>{t(`cka.t_${todo}`)} ×</button>}
    <Load q={q} empty={<p>{t(some ? 'af.none' : 'empty.data')}</p>}>{(d: Row[]) => <>{(some || d.length >= 300) && <p className="afcount" aria-live="polite">{t(d.length < 300 ? 'af.count' : 'mb.first', { n: d.length })}</p>}<BookingCards rows={d} list={list} leave={leave} /></>}</Load></>
}
/** 예약 카드. 할 일의 최근 예약과 예약 목록이 함께 쓴다 */
export function BookingCards({ rows, list, leave }: { rows: Row[]; list?: URLSearchParams; leave?: () => void }) {
  const { t, L, money, date } = useApp()
  return <div className="xlist">{rows.map((b) => {
    const to = new URLSearchParams(list), told = b.transfer_reported_at && !(b.is_test && OVER.includes(b.status)); to.set('id', b.id)
    return <Link key={b.id} className="xpcard xbcard" to={{ pathname: '/check/bookings', search: to.toString() }} state={{ list: true }} onClick={leave}><span className="xface xlogo"><MakeLogo make={b.vehicle.make} /></span><span className="xbody">
      <span className="xname"><b>{carOf(b)}</b><Status s={b.status} ns="cst" /></span>
      <span>{date(b.slot_start, { time: true })} · {L(b, 'region')}</span>
      <span className="xpair"><span><UserRound size={15} role="img" aria-label={t('actor.customer')} /><i>{b.customer}</i></span><span><Wrench size={15} role="img" aria-label={t('actor.expert')} /><i>{b.expert}</i></span></span>
      <span><strong>{money(b.refund_due || b.total)}</strong> · {b.refund_due ? <em className="warn">{t('cka.refund_due')}</em> : told ? <em className="warn">{t('cka.reported')}</em> : <em className={b.pay === 'done' ? 'ok' : ''}>{t(`ck.ps_${b.pay}`)}</em>}</span>
      <small className="xmode"><ModeTag m={b.mode} />{b.code}{b.is_test && ` · ${t('test')}`}{b.expert_status === 'suspended' && <em className="bad"> · {t('bk.stopped')}</em>}</small></span><ChevronRight size={22} aria-hidden /></Link>
  })}</div>
}

function Page({ id, back, reload }: { id: string; back: () => void; reload: () => void }) {
  const { t } = useApp()
  return <><Top title={t('ck.booking')} back={back} /><Booking id={id} reload={reload} /></>
}
/** 매출과 통계의 내역에서 여는 옆 창 */
export function BookingSheet({ id, close, reload }: { id: string; close: () => void; reload: () => void }) {
  const { t } = useApp()
  return <Sheet title={t('ck.booking')} onClose={close}><Booking id={id} reload={reload} /></Sheet>
}
function Booking({ id, reload }: { id: string; reload: () => void }) {
  const { t, L, money, date, toast } = useApp()
  const q = useApi(`/admin/check/bookings/${id}`), { busy, run } = useAction()
  useSeen('admin', `/check/bookings?id=${id}`)
  const [act, setAct] = useState(''), [rev, setRev] = useState<Row | null>(null), [shut, setShut] = useState<Row | null>(null)
  const done = async (p: Promise<unknown>) => { await p; toast(t('ok.saved')); setAct(''); setRev(null); q.reload(); reload() }
  const at = `/admin/check/bookings/${id}`
  return <Load q={q}>{({ booking: b, events, money: m, ledger, dispute, review, pay, shares, bank, agreed }) => {
    const net = m.paid - m.refunded, over = OVER.includes(b.status)
    const can: string[] = [...(b.transfer_reported_at ? ['not_arrived'] : []), ...(b.status !== 'requested' ? ['payment'] : []), ...(b.refund_due > 0 ? ['refund'] : []), ...(b.status === 'confirmed' ? ['no_show'] : []), ...(['requested', 'accepted', 'confirmed'].includes(b.status) ? ['cancel'] : over && net > 0 ? ['adjust'] : []), ...(over && b.refund_due > 0 ? ['no_refund'] : [])]
    // 기다리는 일이 있으면 그 양식을 맨 위에 펴 두고, 없으면 처리 상자를 아래에 둔다
    const wait = over && b.transfer_reported_at ? 'over' : b.status === 'accepted' || b.transfer_reported_at ? 'payment' : b.refund_due > 0 ? 'refund' : '', now = act || wait
    const ref = { k: 'bank_ref', label: t('cka.bank_ref'), req: true, hint: t('cka.bank_ref_hint') }, note = { k: 'note', label: t('f.notes') }
    const why = { k: 'reason', label: t('f.reason'), type: 'area' as const, req: true }, refund = { k: 'refund', label: t('cka.will_refund'), type: 'money' as const, req: true, hint: t('cka.will_refund_hint', { v: money(net) }) }
    const others = can.filter((x) => x !== now && !(now === 'over' && ['not_arrived', 'payment'].includes(x)))
    const work = (now || others.length > 0) && <Box key="work" title={t(now ? `cka.a_${now}` : 'bk.work')} kind="xnow">
      {now && <div key={now + b.refund_due + net}><p className="muted">{t(now === 'payment' && over ? 'cka.a_payment_over' : `cka.a_${now}_how`)}</p>
        {now === 'over' && <div className="row over"><Btn busy={busy} onClick={() => run(() => done(api('POST', `${at}/not-arrived`)))}>{t('cka.over_none')}</Btn><Btn kind="line" onClick={() => setAct('payment')}>{t('cka.over_in')}</Btn></div>}
        {now === 'no_refund' && <Form submit={t('cka.a_no_refund')} fields={[why]} onSubmit={(v) => done(secure('POST', `${at}/cancel`, { ...v, refund: 0 }))} />}
        {now === 'payment' && <Form submit={t('cka.pay_do')} init={{ amount: Math.max(0, b.total - net) || '', account: bank }} fields={[{ k: 'amount', label: t('cka.pay_amount'), type: 'money', req: true }, { k: 'account', label: t('cka.pay_account'), req: true, hint: t('cka.pay_account_hint') }, ref, note]} onSubmit={(v) => done(api('POST', `${at}/payment`, v))} />}
        {now === 'refund' && <Form submit={t('cka.refund_do')} init={{ amount: b.refund_due }} fields={[{ k: 'amount', label: t('cka.refund_amount'), type: 'money', req: true }, ref, note]} onSubmit={(v) => done(secure('POST', `${at}/refund`, v))} />}
        {now === 'not_arrived' && <Form submit={t('cka.a_not_arrived')} fields={[]} onSubmit={() => done(api('POST', `${at}/not-arrived`))} />}
        {now === 'no_show' && <Form submit={t('cka.a_no_show')} fields={[{ k: 'note', label: t('f.reason'), type: 'area', req: true }]} onSubmit={(v) => done(api('POST', `${at}/no-show`, v))} />}
        {(now === 'cancel' || now === 'adjust') && <Form submit={t(`cka.a_${now}`)} init={{ refund: now === 'adjust' ? b.refund_due : net }} fields={[refund, why]} onSubmit={(v) => done(secure('POST', `${at}/cancel`, v))} />}</div>}
      {(others.length > 0 || act) && <div className="xmore">{now && <h3>{t('bk.other')}</h3>}{others.map((x) => <button key={x} type="button" className={'btn line' + (['cancel', 'no_show'].includes(x) ? ' no' : '')} onClick={() => setAct(x)}>{t(`cka.a_${x}`)}</button>)}{act && !others.includes(wait) && <button type="button" className="link" onClick={() => setAct('')}>{t('close')}</button>}</div>}</Box>
    const who = (name: string, phone: string | null, bad = false) => <span className="xwho"><span><b>{name}</b>{bad && <em className="bad"> {t('ss.suspended')}</em>}<small>{phone ?? t('cx.no_phone')}</small></span>{phone && <a className="btn line" href={`tel:${phone}`} aria-label={`${t('cx.call')} ${name}`}><Phone size={17} aria-hidden />{t('cx.call')}</a>}</span>
    return <>
      <div className="xbox xhero xbhero"><span className="xface xlogo"><MakeLogo make={b.vehicle.make} /></span>
        <div><p className="xname"><b>{carOf(b)}</b><Status s={b.status} ns="cst" />{b.is_test && <small>{t('test')}</small>}</p><p className="xmode"><ModeTag m={b.mode} /><span>{t('bk.code')} <b>{b.code}</b></span></p></div>
        <ul>{[[t('cka.when'), date(b.slot_start, { time: true })], [t('f.region'), L(b, 'region')], [t('ck.ps'), t(`ck.ps_${payState(b, m)}`)], [t('ck.total'), money(b.total)]].map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}</ul></div>
      <div className="xsplit"><div>
        {wait && work}
        {b.status === 'disputed' && <Quality b={b} dispute={dispute} review={review} net={net} done={done} />}
        <Box title={t('bk.people')}><Rows rows={[['actor.customer', who(b.user_name, b.user_phone)], ['actor.expert', who(b.expert_name, b.expert_phone, b.expert_status === 'suspended')], ['ck.seller', [b.seller_name, b.seller_phone].filter(Boolean).join(' ')]]} /></Box>
        <Box title={t('bk.info')}><Rows rows={[['cka.when', date(b.slot_start, { time: true, long: true })], ['ck.where', `${b.address}, ${L(b, 'region')}`], ['ck.modes', `${t(`ck.mode_${b.mode}`)}${b.contract ? ` · ${t('ck.contract')}` : ''}`], ['ck.ask', b.notes], ['cka.agreed', agreed.n ? t('cka.agreed_v', { n: agreed.n, at: date(agreed.at, { time: true }) }) : t('cka.agreed_none')], ['f.reason', b.cancel_reason]]} /></Box>
        {b.status !== 'disputed' && <Quality b={b} dispute={dispute} review={review} net={net} done={done} />}
        {!wait && work}
      </div><div>
        <Box title={t('bk.money')}><table className="ledger"><tbody><tr><th>{t('cka.to_receive')}</th><td>{money(b.total)}</td></tr><tr><th>{t('cka.received')}</th><td>{money(m.paid)}</td></tr>{m.refunded > 0 && <tr><th>{t('cka.refunded')}</th><td>-{money(m.refunded)}</td></tr>}<tr className="sum"><th>{t(b.refund_due > 0 ? 'cka.refund_due' : b.status === 'accepted' ? 'cka.left' : 'cka.kept')}</th><td>{money(b.refund_due > 0 ? b.refund_due : b.status === 'accepted' ? Math.max(0, b.total - net) : net)}</td></tr><tr><th>{t('cka.share')}<small>{t('cp.fee')} {b.commission_rate}%</small></th><td>{money(b.share)}</td></tr></tbody></table>
          <Rows rows={[['cka.reported', b.transfer_reported_at && date(b.transfer_reported_at, { time: true })], ['ck.refund_account', b.refund_account]]} />{b.refund_due > 0 && !b.refund_account && <p className="note warn">{t('cka.no_account')}</p>}</Box>
        {pay && <Box title={t('cpo.box')}><PayBox b={b} pay={pay} done={done} /></Box>}
        <Box title={t('cka.ledger')}>{ledger.length ? <ol className="entries">{ledger.map((l: Row) => { const of = ledger.findIndex((x: Row) => x.id === l.reverses_id); return <li key={l.id} className={l.reversed ? 'struck' : ''}><div className="split"><b>{t(l.reverses_id ? 'cka.l_reverse' : `cka.l_${l.kind}`, { n: of + 1 })}</b><b>{money(l.amount)}</b></div><small>{date(l.at, { time: true })}, {l.bank_ref}{l.account && `, ${l.account}`}{l.actor && `, ${l.actor}`}{l.note && `, ${l.note}`}</small>{!l.reversed && !l.reverses_id && l.kind !== 'payout' && <button type="button" className="link" onClick={() => setRev(rev?.id === l.id ? null : l)}>{t('cka.fix')}</button>}{rev?.id === l.id && <Form submit={t('cka.fix')} init={{ bank_ref: l.bank_ref, account: l.account }} fields={[{ k: 'amount', label: t('cka.fix_amount'), type: 'money', hint: t('cka.fix_amount_hint') }, { k: 'bank_ref', label: t('cka.bank_ref'), req: true, show: (v) => !!v.amount }, ...(l.kind === 'payment' ? [{ k: 'account', label: t('cka.pay_account'), show: (v: Row) => !!v.amount }] : []), { k: 'note', label: t('f.reason'), req: true, hint: t('cka.fix_hint') }]} onSubmit={(v) => done(secure('POST', `${at}/reverse`, { ...v, ledger_id: l.id }))} />}</li> })}</ol> : <p className="muted">{t('none')}</p>}</Box>
        <Box title={t('csh.title')}>{['completed', 'disputed'].includes(b.status) && <p><Link className="link" to={`/check/showrooms?q=${b.code}`}>{t('sa.of_booking')}</Link></p>}{shares.length ? <ol className="entries">{shares.map((s: Row) => <li key={s.id} className={s.state === 'open' ? '' : 'struck'}><div className="split"><b>{t(`csh.${s.state}`)}</b><span>{t('sh.seen_n', { n: s.views })}</span></div><small>{date(s.created_at, { time: true })}, {t('sh.until', { at: date(s.expires_at, { time: true }) })}, {t('sh.photo_n', { n: s.photos })}</small>{s.state === 'open' && <button type="button" className="link" onClick={() => setShut(s)}>{t('csh.close')}</button>}</li>)}</ol> : <p className="muted">{t('csh.none')}</p>}</Box>
        <Box title={t('history')}><Timeline events={events} ns="cst" /></Box>
      </div></div>
      {shut && <Sheet title={t('csh.close')} onClose={() => setShut(null)}><p>{t('csh.close_how')}</p><Form submit={t('csh.close')} fields={[{ k: 'reason', label: t('f.reason'), type: 'area', req: true }]} onSubmit={async (v) => { await done(api('DELETE', `${at}/shares/${shut.id}`, v)); setShut(null) }} /></Sheet>}</>
  }}</Load>
}
