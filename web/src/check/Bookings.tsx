import QR from 'qrcode'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { api, ApiError, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Form, Load, Sheet, Status, Timeline } from '../ui.tsx'
import { Breakdown } from './Book.tsx'

export const carName = (b: Row) => `${b.vehicle.make} ${b.vehicle.model} ${b.vehicle.year}`
/** 화면을 열어 둔 동안 상대의 응답이나 입금 확인을 반영한다 */
export function usePolling(reload: () => void) {
  useEffect(() => { const id = setInterval(() => document.visibilityState === 'visible' && reload(), 30_000); return () => clearInterval(id) }, [reload])
}
export function Left({ until }: { until: string }) {
  const { t, date } = useApp()
  const m = Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 60_000))
  return <>{m ? t('ck.time_left', { h: Math.floor(m / 60), m: m % 60, at: date(until, { time: true }) }) : t('ck.time_over')}</>
}
export function Mine() {
  const { t, date, money } = useApp()
  const q = useApi<Row[]>('/check/bookings')
  usePolling(q.reload)
  return <Page title={t('ck.mine')} back={false}><div className="rows"><Load q={q} empty={<><p>{t('ck.no_bookings')}</p><Link className="btn" to="/experts">{t('ck.find')}</Link></>}>{(d) => d.map((b: Row) => <Link key={b.id} to={`/bookings/${b.id}`} className="job"><span className="grow"><b>{carName(b)}</b><span>{date(b.slot_start, { time: true })}</span><span className="small muted">{b.expert_name}</span></span><span className="end"><Status s={b.status} ns="cst" /><span>{money(b.total)}</span></span></Link>)}</Load></div></Page>
}
function Copy({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  const { t, toast } = useApp()
  return <div className="copyrow"><small>{label}</small><b>{children ?? value}</b><Btn kind="line small" aria-label={`${label} ${t('ck.copy')}`} onClick={() => navigator.clipboard.writeText(value).then(() => toast(t('ck.copied')), () => toast(t('ck.copy_failed'), true))}>{t('ck.copy')}</Btn></div>
}
function Pay({ b, p, paid, reload }: { b: Row; p: Row; paid: number; reload: () => void }) {
  const { t, money } = useApp()
  const [img, setImg] = useState('')
  const { busy, run } = useAction()
  useEffect(() => { QR.toDataURL(p.qr, { margin: 2, width: 440 }).then(setImg, () => setImg('')) }, [p.qr])
  return <div className="payslip"><div><h2>{t(b.transfer_reported_at ? 'ck.pay_checking' : 'ck.pay_title')}</h2><p className="muted">{b.transfer_reported_at ? t('ck.pay_checking_d') : <Left until={p.pay_by} />}</p>{paid > 0 && <p className="note warn">{t('ck.pay_short', { v: money(paid), left: money(p.amount) })}</p>}</div>
    <Copy label={t('ck.pay_amount')} value={String(p.amount)}><span className="amount">{money(p.amount)}</span></Copy><Copy label={p.bank} value={p.account} /><div className="copyrow"><small>{t('ck.pay_name')}</small><b>{p.name}</b></div><Copy label={t('ck.pay_memo')} value={p.memo} />
    {img && <figure><img src={img} alt={t('ck.pay_qr')} /><figcaption className="small muted">{t('ck.pay_qr')}</figcaption></figure>}
    {!b.transfer_reported_at && <Btn busy={busy} onClick={() => run(async () => { await api('POST', `/check/bookings/${b.id}/transfer-reported`); reload() })}>{t('ck.paid')}</Btn>}</div>
}
function Cancel({ b, onClose, done }: { b: Row; onClose: () => void; done: () => void }) {
  const { t, money } = useApp()
  const q = useApi(`/check/bookings/${b.id}/cancel-preview`)
  return <Sheet title={t('ck.cancel')} onClose={onClose}><Load q={q}>{(v) => <>
    {b.confirmed_at ? <><p className="when">{t('ck.cancel_refund', { v: money(v.refund) })}</p>{v.fee > 0 && <p className="note warn">{t('ck.cancel_fee', { v: money(v.fee) })}</p>}</> : <p>{t(v.refund ? 'ck.cancel_partial' : 'ck.cancel_free', { v: money(v.refund) })}</p>}
    <Form submit={t('ck.cancel_do')} fields={[...(v.refund > 0 ? [{ k: 'refund_account', label: t('ck.refund_account'), req: true, hint: t('ck.refund_account_hint') }] : []), { k: 'reason', label: t('ck.reason') }]} onSubmit={async (x) => {
      try { await api('POST', `/check/bookings/${b.id}/cancel`, { ...x, expected_refund: v.refund }); done() } catch (e) { if (e instanceof ApiError && e.code === 'refund_changed') q.reload(); throw e }
    }} /></>}</Load></Sheet>
}
export function Booking() {
  const { id } = useParams()
  const { t, L, date, money, toast } = useApp()
  const q = useApi(`/check/bookings/${id}`)
  const [cancel, setCancel] = useState(false)
  usePolling(q.reload)
  return <Page title={t('ck.booking')}><Load q={q}>{({ booking: b, events, payment, money: m, retry }) => <>
    <section className="jobhead"><Status s={b.status} ns="cst" /><h2>{carName(b)}</h2><p className="when">{date(b.slot_start, { time: true, long: true })}</p><p className="muted">{b.code}</p></section>
    {!payment && <div className={'next' + (['requested', 'confirmed'].includes(b.status) ? '' : ' calm')}><b>{t(`ck.now_${b.status}`)}</b>{b.status === 'requested' && <span><Left until={b.accept_by} /></span>}{retry && <Link className="btn" to={`/experts?${new URLSearchParams(Object.entries(retry).map(([k, x]) => [k, String(x)]))}`}>{t('ck.find_other')}</Link>}</div>}
    {payment && <Pay b={b} p={payment} paid={m.paid - m.refunded} reload={q.reload} />}
    {b.refund_due === 0 && m.refunded > 0 && <div className="next calm"><b>{t('ck.refund_done')}</b><span>{money(m.refunded)}</span></div>}
    {(b.refund_due > 0 || (b.status === 'cancelled' && b.transfer_reported_at)) && <div className="next"><b>{b.refund_due > 0 ? t('ck.refund_waiting', { v: money(b.refund_due) }) : t('ck.refund_checking')}</b>{b.refund_account ? <span>{t('ck.refund_to', { v: b.refund_account })}</span> : <><span>{t('ck.refund_need_account')}</span><Form submit={t('save')} fields={[{ k: 'refund_account', label: t('ck.refund_account'), req: true, hint: t('ck.refund_account_hint') }]} onSubmit={async (x) => { await api('POST', `/check/bookings/${b.id}/refund-account`, x); toast(t('ok.saved')); q.reload() }} /></>}</div>}
    <section><h2>{t('ck.details')}</h2><dl className="info">{([['ck.expert', <Link className="link" to={`/experts/${b.expert_id}`}>{b.expert_name}</Link>], ['f.phone', b.expert_phone ? <a className="link" href={`tel:${b.expert_phone}`}>{b.expert_phone}</a> : ['requested', 'accepted'].includes(b.status) && t('ck.phone_later')], ['ck.s_place', `${b.address}, ${L(b, 'region')}`], ['ck.modes', t(`ck.mode_${b.mode}`)], ['ck.seller', [b.seller_name, b.seller_phone].filter(Boolean).join(', ')], ['ck.ask', b.notes]] as [string, ReactNode][]).filter(([, x]) => x).map(([k, x]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl></section>
    <section><h2>{t('ck.amounts')}</h2><Breakdown inspection={b.price_inspection} contract={b.price_contract} travel={b.travel_fee} total={b.total} />{m.paid > 0 && <p className="note">{t('ck.paid_sum', { v: money(m.paid) })}{m.refunded > 0 && ` ${t('ck.refunded_sum', { v: money(m.refunded) })}`}</p>}</section>
    <section><h2>{t('history')}</h2><Timeline events={events} ns="cst" /></section>
    <section className="foot"><Link className="btn line" to={`/support?ref=${b.code}`}>{t('ask_support')}</Link>{['requested', 'accepted', 'confirmed'].includes(b.status) && <button type="button" className="link" onClick={() => setCancel(true)}>{t('ck.cancel')}</button>}</section>
    {cancel && <Cancel b={b} onClose={() => setCancel(false)} done={() => { setCancel(false); toast(t('ck.cancelled')); q.reload() }} />}
  </>}</Load></Page>
}
