import { ArrowRight, CalendarDays, ChevronRight, Star } from 'lucide-react'
import QR from 'qrcode'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { api, ApiError, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Form, Load, Sheet, Stars, Status, Timeline } from '../ui.tsx'
import { REVIEW_KEYWORDS } from '../../../shared/inspection.ts'
import { Breakdown } from './Book.tsx'
import { Consults } from './Consult.tsx'
import { DisputeView } from './Report.tsx'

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
const NEXT: Record<string, string> = { requested: 'accepted', accepted: 'confirmed', confirmed: 'inspecting', inspecting: 'reporting', reporting: 'completed' }
/** 차 그림. 뜻이 없는 장식이라 읽지 않는다 */
export const CarArt = () => <svg className="car-art" viewBox="0 0 640 214" aria-hidden>
  <ellipse className="shade" cx="322" cy="204" rx="290" ry="9" />
  <path className="skin" d="M46 168 C36 164 36 128 50 118 C62 110 104 106 152 102 C192 70 228 52 292 50 L372 50 C428 52 462 74 500 98 L572 108 C600 114 608 136 604 164 L544 168 A44 44 0 0 0 456 168 L194 168 A44 44 0 0 0 106 168 Z" />
  <path className="glass" d="M176 100 C206 76 236 65 290 64 L290 102 Z M304 64 L370 64 C412 66 438 80 468 102 L304 102 Z" />
  <path className="lamp" d="M50 124 C64 122 76 124 84 130 L48 136 Z M604 128 L578 124 L580 134 L605 138 Z" />
  <circle className="tyre" cx="150" cy="170" r="34" /><circle className="hub" cx="150" cy="170" r="17" /><circle className="tyre" cx="500" cy="170" r="34" /><circle className="hub" cx="500" cy="170" r="17" />
</svg>
export const CarTile = () => <span className="tile"><CarArt /></span>
/** 고객의 예약 한 건. next를 주면 다음 단계도 보여 준다 */
export function BookingCard({ b, next }: { b: Row; next?: boolean }) {
  const { t, date, money } = useApp()
  return <Link to={`/bookings/${b.id}`} className="job card"><CarTile /><span className="grow"><b className="name">{carName(b)}</b><Status s={b.status} ns="cst" />{next && NEXT[b.status] && <span className="then"><ArrowRight size={18} aria-hidden /><span>{t('ck.next_step', { v: t(`cst.${NEXT[b.status]}`) })}</span></span>}
    <span className="small muted withicon"><CalendarDays size={17} aria-hidden />{date(b.slot_start, { time: true })}</span>{!next && <span className="small muted between"><span>{b.expert_name}</span><b>{money(b.total)}</b></span>}</span><ChevronRight size={22} className="muted" aria-hidden /></Link>
}
export function Mine() {
  const { t } = useApp()
  const q = useApi<Row[]>('/check/bookings')
  usePolling(q.reload)
  return <Page title={t('ck.mine')} back={false}><div className="stack"><Load q={q} empty={<><p>{t('ck.no_bookings')}</p><Link className="btn" to="/experts">{t('ck.find')}</Link></>}>{(d) => d.map((b: Row) => <BookingCard key={b.id} b={b} />)}</Load></div></Page>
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
/** 리포트를 받은 뒤: 상담, 문제 제기, 후기 */
function After({ b, dispute, review, reload }: { b: Row; dispute: Row | null; review: Row | null; reload: () => void }) {
  const { t, date, toast } = useApp()
  const [sheet, setSheet] = useState('')
  const [stars, setStars] = useState(0)
  const canDispute = b.status === 'completed' && !dispute && Date.now() < Date.parse(b.dispute_until), send = async (path: string, v: Row, ok: string) => { await api('POST', `/check/bookings/${b.id}/${path}`, v); setSheet(''); toast(ok); reload() }
  return <>
    {b.expert_phone && <section><h2>{t('ck.consult')}</h2><p>{t('ck.consult_d', { at: date(b.call_until, { time: true }) })}</p><a className="btn line" href={`tel:${b.expert_phone}`}>{t('ck.call_expert')}</a></section>}
    {dispute && <section><h2>{t('cd.title')}</h2><DisputeView d={dispute} /></section>}
    {review ? <section><h2>{t('cv.mine')}</h2><Stars value={review.rating} /><p className="pre">{review.body}</p>{review.reply && <p className="note pre"><b>{t('cv.expert_said')}</b> {review.reply}</p>}{review.status === 'hidden' && <p className="note">{t('cv.is_hidden')} {review.hide_reason}</p>}</section>
      : b.status === 'completed' && <section><h2>{t('cv.ask')}</h2><Btn kind="line" onClick={() => setSheet('review')}>{t('cv.write')}</Btn></section>}
    {canDispute && <section><p className="small muted">{t('cd.until', { at: date(b.dispute_until, { time: true }) })}</p><button type="button" className="link" onClick={() => setSheet('dispute')}>{t('cd.open')}</button></section>}
    {sheet === 'dispute' && <Sheet title={t('cd.open')} onClose={() => setSheet('')}><p>{t('cd.how')}</p><Form submit={t('cd.send')} fields={[{ k: 'reason', label: t('cd.reason'), type: 'area', req: true }, { k: 'photos', label: t('cd.photos'), type: 'files', kind: 'check_dispute' }]} onSubmit={(v) => send('dispute', v, t('cd.sent'))} /></Sheet>}
    {sheet === 'review' && <Sheet title={t('cv.write')} onClose={() => setSheet('')}><fieldset className="starpick"><legend>{t('cv.stars')}</legend>{[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name="stars" checked={stars === n} onChange={() => setStars(n)} aria-label={t('cv.star_n', { n })} /><Star size={34} fill={n <= stars ? 'currentColor' : 'none'} aria-hidden /></label>)}</fieldset><Form submit={t('cv.send')} fields={[{ k: 'keywords', label: t('cv.keywords'), type: 'multi', opts: REVIEW_KEYWORDS.map((k) => [k, t(`cv.k_${k}`)]) }, { k: 'body', label: t('cv.body'), type: 'area' }, { k: 'share_result', label: t('cv.share'), type: 'check' }]} onSubmit={(v) => { if (!stars) throw new ApiError('stars_required'); return send('review', { ...v, rating: stars }, t('cv.sent')) }}></Form></Sheet>}
  </>
}
export function Booking() {
  const { id } = useParams()
  const { t, L, date, money, toast } = useApp()
  const q = useApi(`/check/bookings/${id}`)
  const [cancel, setCancel] = useState(false)
  usePolling(q.reload)
  return <Page title={t('ck.booking')}><Load q={q}>{({ booking: b, events, payment, money: m, retry, dispute, review, consult_open, consults }) => <>
    <section className="jobhead"><Status s={b.status} ns="cst" /><h2>{carName(b)}</h2><p className="when">{date(b.slot_start, { time: true, long: true })}</p><p className="muted">{b.code}</p></section>
    {!payment && <div className={'next' + (['requested', 'confirmed'].includes(b.status) ? '' : ' calm')}><b>{t(`ck.now_${b.status}`)}</b>{b.status === 'requested' && <span><Left until={b.accept_by} /></span>}{b.started_at && b.status === 'inspecting' && <span>{t('ck.started', { at: date(b.started_at, { time: true }) })}</span>}{b.status === 'reporting' && <span>{t('ck.report_by', { at: date(b.report_due, { time: true }) })}</span>}{b.published_at && <Link className="btn" to={`/bookings/${b.id}/report`}>{t('cr.open')}</Link>}{retry && <Link className="btn" to={`/experts?${new URLSearchParams(Object.entries(retry).map(([k, x]) => [k, String(x)]))}`}>{t('ck.find_other')}</Link>}</div>}
    {payment && <Pay b={b} p={payment} paid={m.paid - m.refunded} reload={q.reload} />}
    {b.refund_due === 0 && m.refunded > 0 && <div className="next calm"><b>{t('ck.refund_done')}</b><span>{money(m.refunded)}</span></div>}
    {(b.refund_due > 0 || (b.status === 'cancelled' && b.transfer_reported_at)) && <div className="next"><b>{b.refund_due > 0 ? t('ck.refund_waiting', { v: money(b.refund_due) }) : t('ck.refund_checking')}</b>{b.refund_account ? <span>{t('ck.refund_to', { v: b.refund_account })}</span> : <><span>{t('ck.refund_need_account')}</span><Form submit={t('save')} fields={[{ k: 'refund_account', label: t('ck.refund_account'), req: true, hint: t('ck.refund_account_hint') }]} onSubmit={async (x) => { await api('POST', `/check/bookings/${b.id}/refund-account`, x); toast(t('ok.saved')); q.reload() }} /></>}</div>}
    {b.published_at && <After b={b} dispute={dispute} review={review} reload={q.reload} />}
    {b.published_at && <Consults id={b.id} open={consult_open} list={consults} reload={q.reload} />}
    <section><h2>{t('ck.details')}</h2><dl className="info">{([['ck.expert', <Link className="link" to={`/experts/${b.expert_id}`}>{b.expert_name}</Link>], ['f.phone', b.expert_phone ? <a className="link" href={`tel:${b.expert_phone}`}>{b.expert_phone}</a> : ['requested', 'accepted'].includes(b.status) ? t('ck.phone_later') : b.published_at && t('ck.phone_closed')], ['ck.s_place', `${b.address}, ${L(b, 'region')}`], ['ck.modes', t(`ck.mode_${b.mode}`)], ['ck.seller', [b.seller_name, b.seller_phone].filter(Boolean).join(', ')], ['ck.ask', b.notes]] as [string, ReactNode][]).filter(([, x]) => x).map(([k, x]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl></section>
    <section><h2>{t('ck.amounts')}</h2><Breakdown inspection={b.price_inspection} contract={b.price_contract} travel={b.travel_fee} total={b.total} />{m.paid > 0 && <p className="note">{t('ck.paid_sum', { v: money(m.paid) })}{m.refunded > 0 && ` ${t('ck.refunded_sum', { v: money(m.refunded) })}`}</p>}</section>
    <section><h2>{t('history')}</h2><Timeline events={events} ns="cst" /></section>
    <section className="foot"><Link className="btn line" to={`/support?ref=${b.code}`}>{t('ask_support')}</Link>{['requested', 'accepted', 'confirmed'].includes(b.status) && <button type="button" className="link" onClick={() => setCancel(true)}>{t('ck.cancel')}</button>}</section>
    {cancel && <Cancel b={b} onClose={() => setCancel(false)} done={() => { setCancel(false); toast(t('ck.cancelled')); q.reload() }} />}
  </>}</Load></Page>
}
