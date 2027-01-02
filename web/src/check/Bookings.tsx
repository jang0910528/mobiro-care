import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronRight, ClipboardCheck, ClipboardList, Clock, FileCheck, History, MapPin, MessageCircleMore, MessageSquareText, Phone, Star, Store, UserRound, Wallet, type LucideIcon } from 'lucide-react'
import { ReviewPics } from './ReviewPics.tsx'
import QR from 'qrcode'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, ApiError, isoDay, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { MakeLogo } from './Brand.tsx'
import { Face } from './Experts.tsx'
import { Btn, Form, Load, Sheet, Stars } from '../ui.tsx'
import { REVIEW_KEYWORDS, REVIEW_PHOTOS } from '../../../shared/inspection.ts'
import { Breakdown } from './Book.tsx'
import { Cost } from './Home.tsx'
import { Consults } from './Consult.tsx'
import { Seg } from './parts.tsx'
import { DisputeView } from './Report.tsx'
import { carTitle, CONFIRM_DAYS } from '../../../shared/check.ts'
import { dropTrip, saveTrip, tripQuery } from './trip.ts'

export const carName = (b: Row) => [carTitle(b.vehicle), b.seen_year ?? b.vehicle.year].filter(Boolean).join(' ')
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
/** 고객이 보는 예약 상태. 색은 상태마다 하나로 정해져 있다(check.css의 cs-) */
const State = ({ s }: { s: string }) => { const { t } = useApp(); return <span className={`status cs-${s}`}>{t(`csm.${s}`)}</span> }
/** 입금 상태. 예약 상태와 따로, 돈이 어디까지 확인됐는지만 말한다 */
const PayChip = ({ s }: { s: string }) => { const { t } = useApp(); return <span className={`paychip pc-${s}`}>{s === 'done' && <Check size={15} strokeWidth={2.6} aria-hidden />}{t(`ck.ps_${s}`)}</span> }
/** 예약 상세의 입금 상태. 관리자가 입금을 등록하면 확인 완료로 바뀐다 */
function PayStatus({ b, s, m }: { b: Row; s: string; m: Row }) {
  const { t, date, money } = useApp()
  const how = s === 'checking' ? t(b.status === 'accepted' ? 'ck.pay_checking_d' : 'ck.refund_checking') : ['later', 'before', 'none'].includes(s) ? t(`ck.psd_${s}`) : ''
  const rows = [[t('ck.ps_told'), s === 'checking' && date(b.transfer_reported_at, { time: true })], [t('ck.ps_amount'), m.paid > 0 && money(m.paid)], [t('ck.ps_at'), m.paid > 0 && b.confirmed_at && date(b.confirmed_at, { time: true })], [t('ck.ps_left'), s === 'part' && money(b.total - m.paid + m.refunded)], [t('ck.ps_back'), m.refunded > 0 && money(m.refunded)]].filter(([, v]) => v)
  return <section className="paystat"><div className="pshead"><Head icon={Wallet}>{t('ck.ps')}</Head><PayChip s={s} /></div>{how && <p>{how}</p>}{rows.length > 0 && <dl>{rows.map(([k, v]) => <div key={k as string}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}</section>
}
/** 고객이 직접 할 일이 있는 예약과 누르면 갈 곳. 입금을 알린 뒤에는 두 번 보내지 않게 안내만 다시 보여 준다 */
const actionOf = (b: Row) => b.status === 'accepted' ? [b.transfer_reported_at ? 'paid' : 'pay', '#pay']
  : b.dispute_step === 'customer' ? ['answer', '#dispute'] : b.status === 'completed' && b.published_at ? ['report', '/showroom'] : null
/** 할 일이 없는 예약이 지금 무엇을 기다리는지 */
function Hint({ b }: { b: Row }) {
  const { t } = useApp()
  const text = b.dispute_step ? t(`ck.now_disputed_${b.dispute_step}`) : b.status === 'accepted' && b.transfer_reported_at ? t('ck.pay_checking') : NEXT[b.status] && t('ck.next_step', { v: t(`csm.${NEXT[b.status]}`) })
  return text ? <span className="mnext"><ArrowRight size={16} aria-hidden /><span>{text}</span></span> : null
}
/** 홈에 보이는 진행 중인 예약. 차와 상태, 일시, 다음 단계를 세 줄로 보여 준다 */
export function BookingCard({ b }: { b: Row }) {
  const { date } = useApp()
  return <Link to={`/bookings/${b.id}`} className="job card now"><span className="mpic"><MakeLogo make={b.vehicle.make} /></span><span className="grow"><span className="ntop"><b className="name">{carName(b)}</b><State s={b.status} /></span>
    <span className="small muted withicon"><CalendarDays size={16} aria-hidden />{date(b.slot_start, { time: true })}</span><Hint b={b} /></span><ChevronRight size={22} className="muted" aria-hidden /></Link>
}
const OVER = ['completed', 'cancelled', 'no_show']
/** 끝난 예약을 다시 신청한다. 차, 지역, 주소, 검수 방식은 다시 묻지 않는다. 같은 전문가에게 다시 신청할 때는 날짜가 바뀌므로 판매자 동의만 새로 받는다 */
function Again({ b, r, className }: { b: Row; r: Row; className: string }) {
  const { t } = useApp()
  const keep = () => { dropTrip(); saveTrip({ model: String(r.model), region: String(r.region), date: r.date, listing_url: b.listing_url ?? '', address: b.address, seller_agreed: !r.same, mode: b.mode, contract: b.contract, notes: b.notes ?? '' }) }
  return <Link className={className} to={r.same ? `/book/${b.expert_id}` : `/experts?${tripQuery({ ...r, date: r.date < isoDay() ? '' : r.date })}`} onClick={keep}>{t(r.same || className !== 'btn' ? 'ck.again' : 'ck.find_other')}</Link>
}
/** 꼭 볼 것만 보인다: 로고, 차, 상태, 일시와 지역, 입금 상태, 금액. 예약번호와 전문가, 다음 단계는 상세에 있다. 카드 어디를 눌러도 상세로 가고 단추만 따로 눌린다 */
function MineCard({ b }: { b: Row }) {
  const { t, L, date, money } = useApp()
  const act = actionOf(b), at = `/bookings/${b.id}`
  return <article className="mcard">
    <div className="mcar"><span className="mpic"><MakeLogo make={b.vehicle.make} /></span><div><div className="mtop"><h3><Link to={at}>{carName(b)}</Link></h3><ChevronRight size={20} aria-hidden /></div>
      <p className="mrow"><CalendarDays size={16} aria-hidden /><span><span>{date(b.slot_start, { time: true })}</span> · <span>{L(b, 'region')}</span></span></p><p className="mpay"><State s={b.status} />{b.pay && <PayChip s={b.pay} />}<b>{money(b.total)}</b></p></div></div>
    {(act || b.published_at || b.retry) && <div className="mbtns">{act && <Link className={`mact ${act[0]}`} to={at + act[1]}>{t(act[0] === 'report' ? 'sr.open' : `ck.act_${act[0]}`)}</Link>}{b.retry && <Again b={b} r={b.retry} className="mact again" />}
      {b.published_at && <>{act?.[0] !== 'report' && <Link className="mact more" to={at + '/showroom'}>{t('sr.open')}</Link>}<Link className="mact more" to={at + '/report'}>{t('sr.report_s')}</Link>{b.status === 'completed' && !b.reviewed && <Link className="mact more" to={at + '#review'}>{t('cv.write')}</Link>}</>}</div>}</article>
}
export function SignedOut({ of }: { of: 'mine' | 'reports' }) {
  const { t } = useApp()
  return <Page title={t('ck.' + of)} back={of === 'reports'}><div className="howto"><div className="state"><i className="mempty" aria-hidden><CalendarDays size={36} strokeWidth={1.8} /></i><p><b>{t(of === 'mine' ? 'ck.signed_out' : 'ck.rep_out')}</b></p><p>{t('ck.signed_out_d')}</p><Link className="btn" to={of === 'mine' ? '/bookings?login' : '/reports?login'}>{t('login')}</Link><p><Link className="link" to="/experts">{t('ck.find')}</Link></p></div></div></Page>
}
const SHOW = { all: () => true, on: (b: Row) => !OVER.includes(b.status), done: (b: Row) => b.status === 'completed', off: (b: Row) => ['cancelled', 'no_show'].includes(b.status) } as const
export function Mine() {
  const { t } = useApp()
  const q = useApi<Row[]>('/check/bookings'), [sp, setSp] = useSearchParams(), show = (Object.keys(SHOW) as (keyof typeof SHOW)[]).find((k) => k === sp.get('show')) ?? 'all'
  usePolling(q.reload)
  return <Page title={t('ck.mine')} back={false}><div className="howto"><Load q={q} empty={<><i className="mempty" aria-hidden><CalendarDays size={36} strokeWidth={1.8} /></i><p>{t('ck.no_bookings')}</p><Link className="btn" to="/experts">{t('ck.find')}</Link></>}>{(all) => { const d = all.filter(SHOW[show]); return <>
    {all.length > 1 && <Seg label={t('f.status')} on={show} flip={(k) => setSp(k === 'all' ? {} : { show: k }, { replace: true })} list={(Object.keys(SHOW) as (keyof typeof SHOW)[]).map((k) => [k, t(k === 'all' ? 'all' : `ck.show_${k}`), all.filter(SHOW[k]).length] as const)} />}
    {!d.length && <p className="state">{t('ck.show_none')}</p>}
    {([['ck.ongoing', Clock, d.filter((b: Row) => !OVER.includes(b.status))], ['ck.past', History, d.filter((b: Row) => OVER.includes(b.status))]] as [string, LucideIcon, Row[]][]).filter(([, , list]) => list.length).map(([k, I, list]) => <div className={'mgroup' + (k === 'ck.past' ? ' past' : '')} key={k}><Head icon={I}>{t(k)} <span>({list.length})</span></Head>{list.map((b) => <MineCard key={b.id} b={b} />)}</div>)}</> }}</Load></div></Page>
}
/** 받은 검수 리포트만 모아 본다. 새로 발행된 것이 위로 온다 */
export function Reports() {
  const { t, date } = useApp()
  const q = useApi<Row[]>('/check/bookings')
  usePolling(q.reload)
  const list = q.data && q.data.filter((b) => b.published_at).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
  return <Page title={t('ck.reports')}><div className="howto"><Load q={{ ...q, data: list }} empty={<><i className="mempty" aria-hidden><FileCheck size={36} strokeWidth={1.8} /></i><p><b>{t('ck.rep_none')}</b></p><p>{t('ck.rep_none_d')}</p><Link className="btn" to="/bookings">{t('ck.mine')}</Link></>}>{(d) => <div className="replist">{d.map((b: Row) => <Link key={b.id} to={`/bookings/${b.id}/report`} className="job card"><span className="mpic"><MakeLogo make={b.vehicle.make} /></span><span className="grow"><b className="name">{carName(b)}</b>
    <span className="small muted withicon"><FileCheck size={17} aria-hidden />{t('ck.rep_at', { at: date(b.published_at) })}</span><span className="small muted withicon"><UserRound size={17} aria-hidden />{b.expert_name}</span></span><ChevronRight size={22} className="muted" aria-hidden /></Link>)}</div>}</Load></div></Page>
}
export const Head = ({ icon: I, children }: { icon: LucideIcon; children: ReactNode }) => <h2 className="ih"><I size={24} strokeWidth={1.9} aria-hidden />{children}</h2>
function Copy({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  const { t, toast } = useApp()
  return <div className="copyrow"><small>{label}</small><b>{children ?? value}</b><Btn kind="line small" aria-label={`${label} ${t('ck.copy')}`} onClick={() => navigator.clipboard.writeText(value).then(() => toast(t('ck.copied')), () => toast(t('ck.copy_failed'), true))}>{t('ck.copy')}</Btn></div>
}
function Pay({ b, p, paid, reload }: { b: Row; p: Row; paid: number; reload: () => void }) {
  const { t, money } = useApp()
  const [img, setImg] = useState('')
  const { busy, run } = useAction()
  useEffect(() => { QR.toDataURL(p.qr, { margin: 2, width: 440 }).then(setImg, () => setImg('')) }, [p.qr])
  return <div className="payslip" id="pay"><div><h2>{t(b.transfer_reported_at ? 'ck.pay_again' : 'ck.pay_title')}</h2>{!b.transfer_reported_at && <p className="muted"><Left until={p.pay_by} /></p>}{paid > 0 && <p className="note warn">{t('ck.pay_short', { v: money(paid), left: money(p.amount) })}</p>}</div>
    <Copy label={t('ck.pay_amount')} value={String(p.amount)}><span className="amount">{!paid && b.price_regular ? <Cost price={p.amount} regular={p.amount + b.price_regular - b.price_inspection} /> : money(p.amount)}</span></Copy><Copy label={p.bank} value={p.account} /><div className="copyrow"><small>{t('ck.pay_name')}</small><b>{p.name}</b></div><Copy label={t('ck.pay_memo')} value={p.memo} />
    {img && <figure><img src={img} alt={t('ck.pay_qr')} /><figcaption className="small muted">{t('ck.pay_qr')}</figcaption></figure>}
    {!b.transfer_reported_at && <Btn busy={busy} onClick={() => run(async () => { await api('POST', `/check/bookings/${b.id}/transfer-reported`); reload() })}>{t('ck.paid')}</Btn>}<Link className="link" to="/legal?for=booking">{t('ck.agreed_docs')}</Link></div>
}
function Cancel({ b, account, onClose, done }: { b: Row; account: string; onClose: () => void; done: () => void }) {
  const { t, money } = useApp()
  const q = useApi(`/check/bookings/${b.id}/cancel-preview`)
  return <Sheet title={t('ck.cancel')} onClose={onClose}><Load q={q}>{(v) => <>
    {b.confirmed_at ? <><p className="when">{t('ck.cancel_refund', { v: money(v.refund) })}</p>{v.fee > 0 && <p className="note warn">{t('ck.cancel_fee', { v: money(v.fee) })}</p>}</> : <p>{t(v.refund ? 'ck.cancel_partial' : 'ck.cancel_free', { v: money(v.refund) })}</p>}
    <Form submit={t('ck.cancel_do')} init={{ refund_account: account }} fields={[...(v.refund > 0 ? [{ k: 'refund_account', label: t('ck.refund_account'), req: true, hint: t('ck.refund_account_hint') }] : []), { k: 'reason', label: t('ck.reason') }]} onSubmit={async (x) => {
      try { await api('POST', `/check/bookings/${b.id}/cancel`, { ...x, expected_refund: v.refund }); done() } catch (e) { if (e instanceof ApiError && e.code === 'refund_changed') q.reload(); throw e }
    }} /></>}</Load></Sheet>
}
/** 리포트를 받은 뒤: 상담, 문제 제기, 후기 */
function After({ b, dispute, review, reload }: { b: Row; dispute: Row | null; review: Row | null; reload: () => void }) {
  const { t, date, toast } = useApp()
  const [sheet, setSheet] = useState('')
  const [stars, setStars] = useState(0)
  const { busy, run } = useAction()
  const canDispute = b.status === 'completed' && !dispute && Date.now() < Date.parse(b.dispute_until), send = async (path: string, v: Row, ok: string, how = 'POST') => { await api(how, `/check/bookings/${b.id}/${path}`, v); setSheet(''); toast(ok); reload() }
  return <>
    {b.expert_phone && <section><Head icon={Phone}>{t('ck.consult')}</Head><p>{t('ck.consult_d', { at: date(b.call_until, { time: true }) })}</p><a className="btn line" href={`tel:${b.expert_phone}`}>{t('ck.call_expert')}</a></section>}
    {dispute && <section id="dispute"><Head icon={MessageSquareText}>{t('cd.title')}</Head><DisputeView d={dispute} />
      {b.status === 'disputed' && <>{b.dispute_answered && !dispute.unsolved_at && <p className="note"><b>{t('cd.solved_q')}</b> {t('cd.solved_how', { n: CONFIRM_DAYS })}</p>}
        <div className="two">{b.dispute_answered && !dispute.unsolved_at && <Btn kind="line" onClick={() => setSheet('unsolved')}>{t('cd.unsolved')}</Btn>}<Btn kind={b.dispute_answered && !dispute.unsolved_at ? '' : 'line'} onClick={() => setSheet('solved')}>{t('cd.solved')}</Btn></div></>}</section>}
    {sheet === 'solved' && <Sheet title={t('cd.solved')} onClose={() => setSheet('')}><p>{t('cd.solved_ask')}</p><Btn className="wide" busy={busy} onClick={() => run(() => send('dispute-result', { solved: true }, t('cd.solved_ok')))}>{t('cd.solved_do')}</Btn></Sheet>}
    {sheet === 'unsolved' && <Sheet title={t('cd.unsolved')} onClose={() => setSheet('')}><p>{t('cd.unsolved_how')}</p><Form submit={t('send')} fields={[{ k: 'note', label: t('cd.unsolved_note'), type: 'area' }]} onSubmit={(v) => send('dispute-result', { solved: false, note: v.note ?? '' }, t('cd.unsolved_ok'))} /></Sheet>}
    {review ? <section><Head icon={Star}>{t('cv.mine')}</Head><Stars value={review.rating} /><p className="pre">{review.body}</p><ReviewPics ids={review.photos} />{review.edited_at && <p className="small muted">{t('cv.edited')}</p>}{review.reply && <p className="note pre"><b>{t('cv.expert_said')}</b> {review.reply}</p>}{review.status === 'hidden' && <p className="note">{t('cv.is_hidden')} {review.hide_reason}</p>}{review.status !== 'hidden' && <Btn kind="line" onClick={() => { setStars(review.rating); setSheet('review') }}>{t('cv.edit')}</Btn>}</section>
      : b.status === 'completed' && <section id="review"><Head icon={Star}>{t('cv.ask')}</Head><Btn kind="line" onClick={() => setSheet('review')}>{t('cv.write')}</Btn></section>}
    {canDispute && <section><p className="small muted">{t('cd.until', { at: date(b.dispute_until, { time: true }) })}</p><button type="button" className="link" onClick={() => setSheet('dispute')}>{t('cd.open')}</button></section>}
    {sheet === 'dispute' && <Sheet title={t('cd.open')} onClose={() => setSheet('')}><p>{t('cd.how')}</p><Form submit={t('cd.send')} fields={[{ k: 'reason', label: t('cd.reason'), type: 'area', req: true }, { k: 'photos', label: t('cd.photos'), type: 'files', kind: 'check_dispute' }]} onSubmit={(v) => send('dispute', v, t('cd.sent'))} /></Sheet>}
    {sheet === 'review' && <Sheet title={t(review ? 'cv.edit' : 'cv.write')} onClose={() => setSheet('')}><fieldset className="starpick"><legend>{t('cv.stars')}</legend>{[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name="stars" checked={stars === n} onChange={() => setStars(n)} aria-label={t('cv.star_n', { n })} /><Star size={34} fill={n <= stars ? 'currentColor' : 'none'} aria-hidden /></label>)}</fieldset><Form submit={t(review ? 'cv.edit_do' : 'cv.send')} init={review ?? {}} fields={[{ k: 'keywords', label: t('cv.keywords'), type: 'multi', opts: REVIEW_KEYWORDS.map((k) => [k, t(`cv.k_${k}`)]) }, { k: 'body', label: t('cv.body'), type: 'area' }, { k: 'photos', label: t('cv.photos'), type: 'files', kind: 'check_review', max: REVIEW_PHOTOS, hint: t('cv.photos_d', { n: REVIEW_PHOTOS }) }, { k: 'share_result', label: t('cv.share'), type: 'check' }]} onSubmit={(v) => { if (!stars) throw new ApiError('stars_required'); return send('review', { ...v, rating: stars }, t(review ? 'cv.edit_ok' : 'cv.sent'), review ? 'PUT' : 'POST') }}></Form></Sheet>}
  </>
}
/** 예약이 지나온 단계. 최신이 맨 위다. 취소와 불참은 회색 점이고, 저절로 취소됐으면 이유를, 사람이 취소했으면 누가 했는지 보인다 */
function Steps({ events }: { events: Row[] }) {
  const { t, date } = useApp()
  return <ol className="bsteps">{[...events].reverse().map((e, i) => {
    const over = ['cancelled', 'no_show'].includes(e.to_status), auto = e.actor_role === 'system' && e.to_status === 'cancelled'
    const why = ['accept_timeout', 'pay_timeout', 'slot_passed'].includes(e.note) ? t(`ck.why_${e.note}`) : [over && !auto && t(`actor.${e.actor_role}`), e.note].filter(Boolean).join(' · ')
    return <li key={i} className={over ? 'over' : ''}><b>{t(auto ? 'ck.auto_cancelled' : `csm.${e.to_status}`)}</b><time>{date(e.at, { time: true })}</time>{why && <span>{why}</span>}</li>
  })}</ol>
}
export function Booking() {
  const { id } = useParams()
  const { t, L, date, money, toast } = useApp()
  const q = useApi(`/check/bookings/${id}`)
  const [cancel, setCancel] = useState(false)
  usePolling(q.reload)
  // 목록의 단추로 왔으면 입금 안내나 전문가의 답이 있는 곳을 바로 보여 준다
  const ready = !!q.data
  useEffect(() => { if (ready && location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView() }, [ready])
  return <Page title={t('ck.booking')}><Load q={q}>{({ booking: b, events, payment, money: m, pay, retry, dispute, review, consult_open, consults, last_account }) => <><div className="bmain">
    <section className="btop"><p className="mhead"><State s={b.status} /><span className="small muted">{t('f.code')} {b.code}</span></p><div className="rcar"><MakeLogo make={b.vehicle.make} /><h2>{carName(b)}</h2></div><p className="mrow when"><CalendarDays size={22} aria-hidden />{date(b.slot_start, { time: true, long: true })}</p></section>
    {!payment && <div className={'next' + (['requested', 'confirmed'].includes(b.status) ? '' : ' calm')}><b>{t(b.dispute_step ? `ck.now_disputed_${b.dispute_step}` : `ck.now_${b.status}`)}</b>{b.status === 'requested' && <span><Left until={b.accept_by} /></span>}{b.started_at && b.status === 'inspecting' && <span>{t('ck.started', { at: date(b.started_at, { time: true }) })}</span>}{b.status === 'reporting' && <span>{t('ck.report_by', { at: date(b.report_due, { time: true }) })}</span>}{b.published_at && <><Link className="btn" to={`/bookings/${b.id}/showroom`}>{t('sr.open')}</Link><Link className="btn line" to={`/bookings/${b.id}/report`}>{t('cr.open')}</Link></>}{retry && <Again b={b} r={retry} className="btn" />}</div>}
    <PayStatus b={b} s={pay} m={m} />
    {payment && <Pay b={b} p={payment} paid={m.paid - m.refunded} reload={q.reload} />}
    {b.refund_due > 0 && <div className="next"><b>{t('ck.refund_waiting', { v: money(b.refund_due) })}</b>{b.refund_account ? <span>{t('ck.refund_to', { v: b.refund_account })}</span> : <><span>{t('ck.refund_need_account')}</span><Form submit={t('save')} init={{ refund_account: last_account }} fields={[{ k: 'refund_account', label: t('ck.refund_account'), req: true, hint: t('ck.refund_account_hint') }]} onSubmit={async (x) => { await api('POST', `/check/bookings/${b.id}/refund-account`, x); toast(t('ok.saved')); q.reload() }} /></>}</div>}
    {b.published_at && <After b={b} dispute={dispute} review={review} reload={q.reload} />}
    {b.published_at && <Consults id={b.id} open={consult_open} list={consults} reload={q.reload} />}
    <section><Head icon={ClipboardList}>{t('ck.details')}</Head><dl className="brows">{([['ck.expert', UserRound, <Link className="link withface" to={`/experts/${b.expert_id}`}><Face e={{ photo: b.expert_photo }} />{b.expert_name}</Link>], ['f.phone', Phone, b.expert_phone ? <a className="link" href={`tel:${b.expert_phone}`}>{b.expert_phone}</a> : ['requested', 'accepted'].includes(b.status) ? t('ck.phone_later') : b.published_at && t('ck.phone_closed')], ['ck.s_place', MapPin, `${b.address}, ${L(b, 'region')}`], ['ck.modes', ClipboardCheck, t(`ck.mode_${b.mode}`)], ['ck.seller', Store, [b.seller_name, b.seller_phone].filter(Boolean).join(', ')], ['ck.ask', MessageSquareText, b.notes]] as [string, LucideIcon, ReactNode][]).filter(([, , x]) => x).map(([k, I, x]) => <div key={k}><dt><I size={22} strokeWidth={1.8} aria-hidden />{t(k)}</dt><dd>{x}</dd></div>)}</dl></section>
    </div><div className="bside">
    <section><Head icon={Wallet}>{t('ck.amounts')}</Head><Breakdown inspection={b.price_inspection} regular={b.price_regular} contract={b.price_contract} travel={b.travel_fee} total={b.total} /></section>
    <details className="fold"><summary><History size={24} aria-hidden /><b>{t('ck.history')}</b><ChevronDown className="go" size={24} aria-hidden /></summary><Steps events={events} /></details>
    <section className="foot bfoot"><Link className="ask" to={`/support?ref=${b.code}`}><MessageCircleMore size={24} strokeWidth={1.9} aria-hidden />{t('ask_support')}</Link>{['requested', 'accepted', 'confirmed'].includes(b.status) && <button type="button" className="link" onClick={() => setCancel(true)}>{t('ck.cancel')}</button>}</section>
    </div>
    {cancel && <Cancel b={b} account={last_account} onClose={() => setCancel(false)} done={() => { setCancel(false); toast(t('ck.cancelled')); q.reload() }} />}
  </>}</Load></Page>
}
