import { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useSearchParams } from 'react-router'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Files, Form, Load, Sheet, Status, Timeline } from '../ui.tsx'
import { useSeen } from '../inbox.tsx'
import { H, secure, Table } from './ui.tsx'
import { AiPanel, ConsultAdmin, Stats } from './more.tsx'
import { Checklists, Quality, Reviews, Storage } from './quality.tsx'
import { PayBox, Payouts } from './payouts.tsx'
import { ALL_BRANDS, carTitle, CLASS_MARK, PAY_STATES } from '../../../shared/check.ts'
import { BODIES } from '../../../shared/showroom.ts'
import { Showrooms } from './showrooms.tsx'
import { Choose, ChooseExpert, ChoosePeriod, ChooseRegion, Field, More, usePut } from './filters.tsx'
import { Members, Unfinished } from './members.tsx'
import { Performance } from './performance.tsx'
import { Visits } from './visits.tsx'
import { ThisMonth } from './summary.tsx'
import { Terms } from './terms.tsx'
import { ModelEdit } from './model3d.tsx'

/** 열어 둔 상세. 알림과 메일의 주소에 있는 id로도 열리고, 닫으면 주소에서도 지운다 */
function useOpened() {
  const [sp, setSp] = useSearchParams(), at = sp.get('id') ?? '', [id, setId] = useState(at), list = new URLSearchParams(sp)
  useEffect(() => { if (at) setId(at) }, [at])
  list.delete('id')
  return { id, setId, list: list.toString(), close: () => { setId(''); if (at) setSp(list, { replace: true }) } }
}
const carOf = (b: Row) => [carTitle(b.vehicle), b.seen_year ?? b.vehicle.year].filter(Boolean).join(' ')
const Info = ({ rows }: { rows: [string, React.ReactNode][] }) => { const { t } = useApp(); return <dl className="info">{rows.filter(([, v]) => v || v === 0).map(([k, v]) => <div key={k} className="pair"><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl> }

function Todo() {
  const { t } = useApp()
  const q = useApi('/admin/check/todo'), s = useApi('/admin/settings'), p = useApi('/admin/check/prices')
  const links = { experts: '/check/experts?status=applied,reviewing', payments: '/check/bookings?todo=payments', refunds: '/check/bookings?todo=refunds', overdue: '/check/bookings?todo=overdue', report_late: '/check/bookings?todo=report_late', disputes: '/check/bookings?todo=disputes', reviews: '/check/reviews?status=reported', payouts: '/check/payouts', accounts: '/check/payouts', suspended_with_bookings: '/check/bookings?todo=suspended_with_bookings', consults: '/check/consults?status=todo', consults_withdrawn: '/check/consults?status=withdrawn', translations: '/check/settings', ai_limit: '/check/settings' }
  const recent = useApi<Row[]>('/admin/check/bookings'), [id, setId] = useState(''), again = () => { q.reload(); recent.reload() }
  return <><H title={t('cka.todo')} /><Load q={q}>{(d) => { const has = Object.entries(links).filter(([k]) => d[k]), none = Object.entries(links).filter(([k]) => !d[k]), one = ([k, to]: [string, string]) => <Link key={k} to={to} className={d[k] ? 'has' : ''}><b>{d[k]}</b><span>{t(`cka.t_${k}`)}</span></Link>
    return <><h2>{t('an.todo_now')}</h2>{has.length ? <div className="todo">{has.map(one)}</div> : <p className="todo none">{t('an.todo_none')}</p>}{none.length > 0 && <details className="todos"><summary>{t('an.todo_rest', { n: none.length })}</summary><div className="todo">{none.map(one)}</div></details>}</> }}</Load>
    {s.data && p.data && !s.data.check_open && <div className="note warn"><b>{t('cka.closed')}</b><ul className="plain">{!s.data.check_bank && <li>{t('cka.need_bank')} <Link className="link" to="/check/settings">{t('cka.settings')}</Link></li>}{!p.data.classes.some((c: Row) => c.price) && <li>{t('cka.need_price')} <Link className="link" to="/check/prices">{t('cka.prices')}</Link></li>}<li>{t('cka.need_open')} <Link className="link" to="/check/settings">{t('cka.settings')}</Link></li></ul></div>}
    <ThisMonth />
    <div className="split"><h2>{t('cka.recent')}</h2><Link className="link" to="/check/bookings">{t('ck.see_all')}</Link></div><Load q={recent} empty={<p>{t('empty.data')}</p>}>{(d: Row[]) => <BookingTable rows={d.slice(0, 8)} open={setId} />}</Load>{id && <Booking id={id} close={() => setId('')} reload={again} />}</>
}
function Filters({ ns, statuses }: { ns: string; statuses: string[] }) {
  const { t } = useApp()
  const [sp, setSp] = useSearchParams()
  const [term, setTerm] = useState(sp.get('q') ?? '')
  const st = sp.get('status') ?? '', todo = sp.get('todo')
  const put = (k: string, v: string) => setSp((o) => { const n = new URLSearchParams(o); v ? n.set(k, v) : n.delete(k); if (k === 'status') n.delete('todo'); return n })
  return <form className="filters" onSubmit={(e) => { e.preventDefault(); put('q', term) }}><input type="search" placeholder={t('search')} aria-label={t('search')} value={term} onChange={(e) => setTerm(e.target.value)} /><select aria-label={t('f.status')} value={st} onChange={(e) => put('status', e.target.value)}><option value="">{t('all')}</option>{st.includes(',') && <option value={st}>{st.split(',').map((x) => t(`${ns}.${x}`)).join(' + ')}</option>}{statuses.map((x) => <option key={x} value={x}>{t(`${ns}.${x}`)}</option>)}</select>{todo && <button type="button" className="chip" aria-pressed="true" onClick={() => put('todo', '')}>{t(`cka.t_${todo}`)} ×</button>}<Btn type="submit" kind="line">{t('search')}</Btn></form>
}
function Experts() {
  const { t, date } = useApp()
  const { id, setId, list, close } = useOpened()
  const q = useApi<Row[]>(`/admin/check/experts?${list}`)
  return <><H title={t('cka.experts')} /><Filters ns="ss" statuses={['applied', 'reviewing', 'needs_info', 'approved', 'rejected', 'suspended']} /><More keys={['region', 'ev']}><ChooseRegion /><Choose k="ev" name={t('ck.ev_cars')} list={[['1', t('af.ev_yes')], ['0', t('af.ev_no')]]} /></More><Unfinished />
    <Load q={q} empty={<p>{t('empty.data')}</p>}>{(d: Row[]) => <Table><thead><tr>{['c.name', 'f.phone', 'f.status', 'cp.years', 'f.region', 'c.created_at'].map((k) => <th key={k}>{t(k)}</th>)}<th /></tr></thead><tbody>{d.map((e) => <tr key={e.id}><td>{e.name}{e.is_test && <small className="muted"> {t('test')}</small>}</td><td>{e.phone}</td><td><Status s={e.status} ns="ss" /></td><td className="n">{e.career_years}</td><td><span className="cut">{e.regions ?? '-'}</span></td><td>{date(e.created_at)}</td><td><button type="button" className="link" onClick={() => setId(e.id)}>{t('open_detail')}</button></td></tr>)}</tbody></Table>}</Load>
    {id && <Expert key={id} id={id} close={close} reload={q.reload} />}</>
}
function Expert({ id, close, reload }: { id: string; close: () => void; reload: () => void }) {
  const { t, L, money, date, toast } = useApp()
  const q = useApi(`/admin/check/experts/${id}`)
  useSeen('admin', `/check/experts?id=${id}`)
  return <Sheet title={t('cka.expert')} onClose={close}><Load q={q}>{({ expert: e, regions, certs, docs, photos, history }) => <>
    <h3>{e.name}</h3><Status s={e.status} ns="ss" />{e.status === 'approved' && <p><Link className="link" to={`/check/performance?expert=${e.id}${e.is_test ? '&test=1' : ''}`}>{t('kp.see')}</Link></p>}{e.review_note && <blockquote>{e.review_note}</blockquote>}
    <Info rows={[['f.phone', e.phone && <a href={`tel:${e.phone}`}>{e.phone}</a>], ['cp.years', e.career_years], ['cp.career', <span className="pre">{e.career}</span>], ['cp.certs', e.certificates && <span className="pre">{e.certificates}</span>], ['cp.intro', <span className="pre">{e.intro}</span>], ['cp.notice', e.notice], ['ck.brands', e.brands.map((b: string) => b === ALL_BRANDS ? t('ck.all_brands') : b).join(', ')], ['ck.equipment', e.equipment.map((x: string) => t(`eq.${x}`)).join(', ')], ['cp.ev', t(e.ev ? 'yes' : 'no')], ['cp.bank', e.bank_account ? <Link className="link" to={`/check/payouts?expert=${e.id}`}>{t('cpo.see_account')}</Link> : e.bank_info], ['ck.travel', regions.map((r: Row) => `${L(r, 'name')} ${money(r.travel_fee)}`).join(', ')]]} />
    <h3>{t('cp.cert_file')}</h3>{certs.length ? <Files list={certs} /> : <p className="muted">{t('none')}</p>}<h3>{t('cp.docs')}</h3>{docs.length ? <Files list={docs} /> : <p className="muted">{t('none')}</p>}{photos.length > 0 && <><h3>{t('cp.photo')}</h3><Files list={photos} /></>}
    <h3>{t('shop.review')}</h3><Form submit={t('save')} init={{ status: e.status === 'approved' ? '' : 'approved' }} fields={[{ k: 'status', label: t('f.status'), type: 'select', req: true, opts: ['reviewing', 'approved', 'needs_info', 'rejected', 'suspended'].filter((x) => x !== e.status).map((x) => [x, t('ss.' + x)]) }, { k: 'note', label: t('shop.note'), type: 'area', hint: t('shop.note_hint') }]} onSubmit={async (v) => { await api('POST', `/admin/check/experts/${id}`, v); toast(t('ok.saved')); close(); reload() }} />
    <h3>{t('history')}</h3><ul className="plain">{history.map((h: Row, i: number) => <li key={i}>{date(h.at, { time: true })} {h.actor} {typeof h.detail.after === 'string' ? t('ss.' + h.detail.after) : t('cka.edited')} {h.detail.note}</li>)}</ul></>}</Load></Sheet>
}
function BookingTable({ rows, open }: { rows: Row[]; open: (id: string) => void }) {
  const { t, money, date } = useApp()
  return <Table><thead><tr>{['c.code', 'f.status', 'cka.when', 'actor.customer', 'actor.expert', 'f.vehicle'].map((k) => <th key={k}>{t(k)}</th>)}<th className="n">{t('ck.total')}</th><th className="n">{t('cka.refund_due')}</th><th /></tr></thead><tbody>{rows.map((b) => <tr key={b.id}><td>{b.code}{b.is_test && <small className="muted"> {t('test')}</small>}</td><td><Status s={b.status} ns="cst" />{b.transfer_reported_at && !(b.is_test && ['cancelled', 'no_show'].includes(b.status)) && <small className="warn-text"> {t('cka.reported')}</small>}{b.pay !== 'later' && b.pay !== 'checking' && <small className="muted"> {t(`ck.ps_${b.pay}`)}</small>}</td><td>{date(b.slot_start, { time: true })}</td><td>{b.customer}</td><td>{b.expert}{b.expert_status === 'suspended' && <small className="bad-text"> {t('ss.suspended')}</small>}</td><td>{carOf(b)}</td><td className="n">{money(b.total)}</td><td className="n">{b.refund_due ? money(b.refund_due) : '-'}</td><td><button type="button" className="link" onClick={() => open(b.id)}>{t('open_detail')}</button></td></tr>)}</tbody></Table>
}
function Bookings() {
  const { t } = useApp(), [sp, put] = usePut()
  const { id, setId, list, close } = useOpened()
  const q = useApi<Row[]>(`/admin/check/bookings?${list}`)
  return <><H title={t('cka.bookings')} /><Filters ns="cst" statuses={['requested', 'accepted', 'confirmed', 'inspecting', 'reporting', 'completed', 'disputed', 'cancelled', 'no_show']} />
    <More keys={['pay', 'region', 'expert', 'real']}><ChoosePeriod><select aria-label={t('af.by')} value={sp.get('by') ?? ''} onChange={(e) => put({ by: e.target.value })}><option value="">{t('af.by_created')}</option><option value="slot">{t('af.by_slot')}</option></select></ChoosePeriod>
      <Choose k="pay" name={t('ck.ps')} list={PAY_STATES.map((x) => [x, t(`ck.ps_${x}`)] as const)} /><ChooseRegion /><ChooseExpert />
      <Field name={t('test')}><select name="real" value={sp.get('real') ?? ''} onChange={(e) => put({ real: e.target.value })}><option value="">{t('af.test_in')}</option><option value="1">{t('af.test_out')}</option></select></Field></More>
    <Load q={q} empty={<p>{t(sp.size ? 'af.none' : 'empty.data')}</p>}>{(d: Row[]) => <><p className="afcount" aria-live="polite">{t(d.length < 300 ? 'af.count' : 'mb.first', { n: d.length })}</p><BookingTable rows={d} open={setId} /></>}</Load>
    {id && <Booking key={id} id={id} close={close} reload={q.reload} />}</>
}
function Booking({ id, close, reload }: { id: string; close: () => void; reload: () => void }) {
  const { t, L, money, date, toast } = useApp()
  const q = useApi(`/admin/check/bookings/${id}`), { busy, run } = useAction()
  useSeen('admin', `/check/bookings?id=${id}`)
  const [act, setAct] = useState('')
  const [rev, setRev] = useState<Row | null>(null), [shut, setShut] = useState<Row | null>(null)
  const done = async (p: Promise<unknown>) => { await p; toast(t('ok.saved')); setAct(''); setRev(null); q.reload(); reload() }
  const at = `/admin/check/bookings/${id}`
  return <Sheet title={t('ck.booking')} onClose={close}><Load q={q}>{({ booking: b, events, money: m, ledger, dispute, review, pay, shares, bank, agreed }) => {
    const net = m.paid - m.refunded, over = ['cancelled', 'no_show'].includes(b.status)
    const can: string[] = [...(b.transfer_reported_at ? ['not_arrived'] : []), ...(b.status !== 'requested' ? ['payment'] : []), ...(b.refund_due > 0 ? ['refund'] : []), ...(b.status === 'confirmed' ? ['no_show'] : []), ...(['requested', 'accepted', 'confirmed'].includes(b.status) ? ['cancel'] : over && net > 0 ? ['adjust'] : []), ...(over && b.refund_due > 0 ? ['no_refund'] : [])]
    const now = act || (over && b.transfer_reported_at ? 'over' : b.status === 'accepted' || b.transfer_reported_at ? 'payment' : b.refund_due > 0 ? 'refund' : '')
    const ref = { k: 'bank_ref', label: t('cka.bank_ref'), req: true, hint: t('cka.bank_ref_hint') }, note = { k: 'note', label: t('f.notes') }
    const why = { k: 'reason', label: t('f.reason'), type: 'area' as const, req: true }, back = { k: 'refund', label: t('cka.will_refund'), type: 'money' as const, req: true, hint: t('cka.will_refund_hint', { v: money(net) }) }
    return <>
      <div className="split"><h3>{b.code}</h3><Status s={b.status} ns="cst" /></div>
      <Info rows={[['cka.when', date(b.slot_start, { time: true, long: true })], ['f.vehicle', carOf(b)], ['actor.customer', <>{b.user_name} {b.user_phone && <a href={`tel:${b.user_phone}`}>{b.user_phone}</a>}</>], ['actor.expert', <>{b.expert_name} {b.expert_phone && <a href={`tel:${b.expert_phone}`}>{b.expert_phone}</a>}</>], ['ck.where', `${b.address}, ${L(b, 'region')}`], ['ck.seller', [b.seller_name, b.seller_phone].filter(Boolean).join(' ')], ['ck.modes', t(`ck.mode_${b.mode}`)], ['ck.ask', b.notes], ['cka.agreed', agreed.n ? t('cka.agreed_v', { n: agreed.n, at: date(agreed.at, { time: true }) }) : t('cka.agreed_none')], ['cka.reported', b.transfer_reported_at && date(b.transfer_reported_at, { time: true })], ['f.reason', b.cancel_reason], ['ck.refund_account', b.refund_account]]} />
      <table className="ledger"><tbody><tr><th>{t('cka.to_receive')}</th><td>{money(b.total)}</td></tr><tr><th>{t('cka.received')}</th><td>{money(m.paid)}</td></tr>{m.refunded > 0 && <tr><th>{t('cka.refunded')}</th><td>-{money(m.refunded)}</td></tr>}<tr className="sum"><th>{t(b.refund_due > 0 ? 'cka.refund_due' : b.status === 'accepted' ? 'cka.left' : 'cka.kept')}</th><td>{money(b.refund_due > 0 ? b.refund_due : b.status === 'accepted' ? Math.max(0, b.total - net) : net)}</td></tr><tr><th>{t('cka.share')}<small>{t('cp.fee')} {b.commission_rate}%</small></th><td>{money(b.share)}</td></tr></tbody></table>
      {pay && <PayBox b={b} pay={pay} done={done} />}
      {b.refund_due > 0 && !b.refund_account && <p className="note warn">{t('cka.no_account')}</p>}
      <Quality b={b} dispute={dispute} review={review} net={net} done={done} />
      {now && <div className="next calm" key={now + b.refund_due + net}><h3>{t(`cka.a_${now}`)}</h3><p className="muted">{t(now === 'payment' && over ? 'cka.a_payment_over' : `cka.a_${now}_how`)}</p>
        {now === 'over' && <div className="row over"><Btn busy={busy} onClick={() => run(() => done(api('POST', `${at}/not-arrived`)))}>{t('cka.over_none')}</Btn><Btn kind="line" onClick={() => setAct('payment')}>{t('cka.over_in')}</Btn></div>}
        {now === 'no_refund' && <Form submit={t('cka.a_no_refund')} fields={[why]} onSubmit={(v) => done(secure('POST', `${at}/cancel`, { ...v, refund: 0 }))} />}
        {now === 'payment' && <Form submit={t('cka.pay_do')} init={{ amount: Math.max(0, b.total - net) || '', account: bank }} fields={[{ k: 'amount', label: t('cka.pay_amount'), type: 'money', req: true }, { k: 'account', label: t('cka.pay_account'), req: true, hint: t('cka.pay_account_hint') }, ref, note]} onSubmit={(v) => done(api('POST', `${at}/payment`, v))} />}
        {now === 'refund' && <Form submit={t('cka.refund_do')} init={{ amount: b.refund_due }} fields={[{ k: 'amount', label: t('cka.refund_amount'), type: 'money', req: true }, ref, note]} onSubmit={(v) => done(secure('POST', `${at}/refund`, v))} />}
        {now === 'not_arrived' && <Form submit={t('cka.a_not_arrived')} fields={[]} onSubmit={() => done(api('POST', `${at}/not-arrived`))} />}
        {now === 'no_show' && <Form submit={t('cka.a_no_show')} fields={[{ k: 'note', label: t('f.reason'), type: 'area', req: true }]} onSubmit={(v) => done(api('POST', `${at}/no-show`, v))} />}
        {(now === 'cancel' || now === 'adjust') && <Form submit={t(`cka.a_${now}`)} init={{ refund: now === 'adjust' ? b.refund_due : net }} fields={[back, why]} onSubmit={(v) => done(secure('POST', `${at}/cancel`, v))} />}</div>}
      <div className="actions">{can.filter((x) => x !== now && !(now === 'over' && ['not_arrived', 'payment'].includes(x))).map((x) => <button key={x} type="button" className="link" onClick={() => setAct(x)}>{t(`cka.a_${x}`)}</button>)}</div>
      <h3>{t('cka.ledger')}</h3>{ledger.length ? <ol className="entries">{ledger.map((l: Row, i: number) => { const of = ledger.findIndex((x: Row) => x.id === l.reverses_id); return <li key={l.id} className={l.reversed ? 'struck' : ''}><div className="split"><b>{t(l.reverses_id ? 'cka.l_reverse' : `cka.l_${l.kind}`, { n: of + 1 })}</b><b>{money(l.amount)}</b></div><small>{date(l.at, { time: true })}, {l.bank_ref}{l.account && `, ${l.account}`}{l.actor && `, ${l.actor}`}{l.note && `, ${l.note}`}</small>{!l.reversed && !l.reverses_id && l.kind !== 'payout' && <button type="button" className="link" onClick={() => setRev(rev?.id === l.id ? null : l)}>{t('cka.fix')}</button>}{rev?.id === l.id && <Form submit={t('cka.fix')} init={{ bank_ref: l.bank_ref, account: l.account }} fields={[{ k: 'amount', label: t('cka.fix_amount'), type: 'money', hint: t('cka.fix_amount_hint') }, { k: 'bank_ref', label: t('cka.bank_ref'), req: true, show: (v) => !!v.amount }, ...(l.kind === 'payment' ? [{ k: 'account', label: t('cka.pay_account'), show: (v: Row) => !!v.amount }] : []), { k: 'note', label: t('f.reason'), req: true, hint: t('cka.fix_hint') }]} onSubmit={(v) => done(secure('POST', `${at}/reverse`, { ...v, ledger_id: l.id }))} />}</li> })}</ol> : <p className="muted">{t('none')}</p>}
      {['completed', 'disputed'].includes(b.status) && <Link className="link" to={`/check/showrooms?q=${b.code}`}>{t('sa.of_booking')}</Link>}<h3>{t('csh.title')}</h3>{shares.length ? <ol className="entries">{shares.map((s: Row) => <li key={s.id} className={s.state === 'open' ? '' : 'struck'}><div className="split"><b>{t(`csh.${s.state}`)}</b><span>{t('sh.seen_n', { n: s.views })}</span></div><small>{date(s.created_at, { time: true })}, {t('sh.until', { at: date(s.expires_at, { time: true }) })}, {t('sh.photo_n', { n: s.photos })}</small>{s.state === 'open' && <button type="button" className="link" onClick={() => setShut(s)}>{t('csh.close')}</button>}</li>)}</ol> : <p className="muted">{t('csh.none')}</p>}
      {shut && <Sheet title={t('csh.close')} onClose={() => setShut(null)}><p>{t('csh.close_how')}</p><Form submit={t('csh.close')} fields={[{ k: 'reason', label: t('f.reason'), type: 'area', req: true }]} onSubmit={async (v) => { await done(api('DELETE', `${at}/shares/${shut.id}`, v)); setShut(null) }} /></Sheet>}
      <h3>{t('history')}</h3><Timeline events={events} ns="cst" /></>
  }}</Load></Sheet>
}
function Prices() {
  const { t, L, money, date, toast } = useApp()
  const q = useApi('/admin/check/prices')
  const [all, setAll] = useState(false), [cls, setCls] = useState<Row | null>(null), [m, setM] = useState<Row | null>(null), [term, setTerm] = useState('')
  const saved = () => { setCls(null); setM(null); toast(t('ok.saved')); q.reload() }
  return <><H title={t('cka.prices')} /><Load q={q}>{(d) => <>
    <div className="panel promo"><div className="split"><h2>{t('cka.promo')}</h2><span className={'status ' + (d.promo.live ? 'ok' : 'off')}>{t(d.promo.live ? 'cka.promo_live' : 'cka.promo_off')}</span></div><p className="muted">{t(d.promo.live ? 'cka.promo_live_d' : 'cka.promo_off_d')}{d.promo.live && d.promo.until && ` ${t('ck.promo_until', { date: date(d.promo.until) })}`}</p>
      <Form key={`${d.promo.on}${d.promo.until}`} submit={t('save')} init={d.promo} fields={[{ k: 'on', label: t('cka.promo_on'), type: 'check', hint: t('cka.promo_on_hint') }, { k: 'until', label: t('cka.promo_until'), type: 'date', hint: t('cka.promo_until_hint') }]} onSubmit={async (v) => { await secure('PUT', '/admin/check/promo', { on: v.on, until: v.until || null }); saved() }} /></div>
    <h2>{t('ck.class_prices')}</h2><p className="lead">{t('cka.prices_how')}</p><Table kind="slim"><thead><tr><th>{t('cka.class')}</th><th className="n">{t('ck.regular')}</th><th className="n">{t('ck.deal')}</th><th /></tr></thead><tbody>{d.classes.map((c: Row) => <tr key={c.code}><td>{CLASS_MARK[c.code]} {L(c, 'name')}</td>{c.price ? <><td className="n">{d.promo.live ? <del className="muted">{money(c.regular_price ?? c.price)}</del> : <b>{money(c.regular_price ?? c.price)}</b>}</td><td className="n">{d.promo.live ? <b>{money(c.price)}</b> : <span className="muted">{money(c.price)}</span>}</td></> : <><td className="n"><span className="warn-text">{t('cka.no_price')}</span></td><td className="n">-</td></>}<td><button type="button" className="link" onClick={() => setCls(c)}>{t('edit')}</button></td></tr>)}</tbody></Table>
    <div className="split"><h2>{t('cka.models')}</h2><Btn kind="line" onClick={() => setM({ class: 'mid', ev: false, active: true })}>{t('add')}</Btn></div><div className="filters"><input type="search" aria-label={t('search')} placeholder={t('search')} value={term} onChange={(e) => setTerm(e.target.value)} /></div>
    <Table kind="short models"><thead><tr><th>{t('f.make')}</th><th>{t('f.model')}</th><th>{t('cka.class')}</th><th>{t('cka.ev')}</th><th>{t('f.active')}</th><th /></tr></thead><tbody>{d.models.filter((x: Row) => `${x.make} ${x.model}`.toLowerCase().includes(term.toLowerCase())).slice(0, all || term ? 999 : 40).map((x: Row) => <tr key={x.id} className={x.active ? '' : 'ended'}><td>{x.make}</td><td>{x.model}</td><td>{L(d.classes.find((c: Row) => c.code === x.class), 'name')}</td><td>{x.ev ? t('yes') : ''}</td><td>{t(x.active ? 'yes' : 'no')}</td><td><button type="button" className="link" onClick={() => setM(x)}>{t('edit')}</button></td></tr>)}</tbody></Table>{!all && !term && d.models.length > 40 && <Btn kind="line" onClick={() => setAll(true)}>{t('ck.see_all')} ({d.models.length})</Btn>}
    {cls && <Sheet title={L(cls, 'name')} onClose={() => setCls(null)}><Form submit={t('save')} init={cls} fields={[{ k: 'regular_price', label: t('ck.regular'), type: 'money', hint: t('cka.regular_hint') }, { k: 'price', label: t('ck.deal'), type: 'money', hint: t('cka.price_hint') }]} onSubmit={async (v) => { await secure('PUT', `/admin/check/classes/${cls.code}`, v); saved() }} /></Sheet>}
    {m && <Sheet title={t(m.id ? 'edit' : 'add')} onClose={() => setM(null)}><Form submit={t('save')} init={m} fields={[{ k: 'make', label: t('f.make'), req: true, half: true }, { k: 'model', label: t('f.model'), req: true, half: true }, { k: 'class', label: t('cka.class'), type: 'select', req: true, opts: d.classes.map((c: Row) => [c.code, L(c, 'name')]) }, { k: 'body', label: t('sa.body'), type: 'select', hint: t('sa.body_hint'), opts: BODIES.map((x) => [x, t(`sa.b_${x}`)]) }, { k: 'ev', label: t('cka.ev'), type: 'check' }, { k: 'active', label: t('f.active'), type: 'check' }]} onSubmit={async (v) => { await api(m.id ? 'PUT' : 'POST', '/admin/check/models' + (m.id ? `/${m.id}` : ''), v); saved() }} /></Sheet>}
  </>}</Load></>
}
function CheckSettings() {
  const part = (k: string) => ({ k: 'h_' + k, label: '', view: () => <h2 className="fpart">{t(`an.${k}`)}</h2> })
  const { t, me, toast } = useApp()
  const q = useApi('/admin/settings')
  return <><H title={t('cka.settings')} /><Load q={q}>{(d) => <div className="panel"><Form submit={t('save')} init={{ ...d, ...d.check_bank }} fields={[
    part('s_open'), { k: 'check_open', label: t('cka.open'), type: 'check', hint: t('cka.open_hint') },
    part('s_fee'), { k: 'check_commission_rate', label: t('cp.fee') + ' (%)', type: 'num', min: 0, max: 100, req: true, hint: t('cka.rate_hint') }, { k: 'check_contract_price', label: t('cka.contract_price'), type: 'money', hint: t('cka.contract_hint') }, { k: 'check_cancel_fee', label: t('cka.cancel_fee'), type: 'money', req: true, hint: t('cka.cancel_fee_hint') }, { k: 'check_travel_max', label: t('cka.travel_max'), type: 'money', req: true, hint: t('cka.travel_max_hint') },
    part('s_bank'), { k: 'bin', label: t('cka.bin'), hint: t('cka.bin_hint') }, { k: 'bank', label: t('cka.bank') }, { k: 'account', label: t('cka.account'), half: true }, { k: 'name', label: t('cka.holder'), half: true },
    part('s_pay'), { k: 'check_payout_weekday', label: t('cpo.weekday'), type: 'select', req: true, hint: t('cpo.weekday_hint'), opts: [0,1,2,3,4,5,6].map((x) => [x, t(`wd.${x}`)]) },
    part('s_report'), { k: 'check_report_hours', label: t('ckq.hours'), type: 'int', req: true, min: 1, max: 240, hint: t('ckq.hours_hint') }, { k: 'check_dispute_days', label: t('ckq.dispute_days'), type: 'int', req: true, min: 1, max: 60, half: true }, { k: 'check_call_days', label: t('ckq.call_days'), type: 'int', req: true, min: 1, max: 60, half: true },
    part('s_share'), { k: 'check_share_open', label: t('csh.on'), type: 'check', hint: t('csh.on_hint') }, { k: 'check_share_days', label: t('csh.days'), type: 'select', req: true, hint: t('csh.days_hint'), opts: [1, 7, 30].map((n) => [n, t('sh.day_n', { n })]) },
    part('s_ai'), { k: 'check_consult_open', label: t('csa.open'), type: 'check', hint: t('csa.open_hint') }, { k: 'check_ai_open', label: t('cai.open'), type: 'check', hint: t('cai.open_hint') }, { k: 'check_ai_monthly', label: t('cai.monthly'), type: 'int', req: true, min: 0, max: 100000, hint: t('cai.monthly_hint') },
  ]} onSubmit={async ({ bin, bank, account, name, ...v }) => { await secure('PUT', '/admin/settings', { ...v, check_bank: bin || bank || account || name ? { bin, bank, account, name } : null }); toast(t('ok.saved')); q.reload() }} />{me!.role !== 'super_admin' && <p className="note">{t('set.super_only')}</p>}</div>}</Load><AiPanel /><Storage /></>
}
export function CheckAdmin() {
  return <Routes><Route path="/" element={<Todo />} /><Route path="/bookings" element={<Bookings />} /><Route path="/experts" element={<Experts />} /><Route path="/payouts" element={<Payouts />} /><Route path="/reviews" element={<Reviews />} /><Route path="/checklist" element={<Checklists />} /><Route path="/prices" element={<Prices />} /><Route path="/consults" element={<ConsultAdmin />} /><Route path="/stats" element={<Stats detail={(id, close, reload) => <Booking key={id} id={id} close={close} reload={reload} />} />} /><Route path="/performance" element={<Performance />} /><Route path="/members" element={<Members />} /><Route path="/visits" element={<Visits />} /><Route path="/showrooms" element={<Showrooms />} /><Route path="/showrooms/model/:id" element={<ModelEdit />} /><Route path="/terms" element={<Terms />} /><Route path="/settings" element={<CheckSettings />} /><Route path="*" element={<Navigate to="/check" replace />} /></Routes>
}
