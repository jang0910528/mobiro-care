import { Check, MapPin, Phone } from 'lucide-react'
import QR from 'qrcode'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { TRACK } from '../../../shared/status.ts'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, CarTile, Files, Form, Load, Plate, Sheet, Stars, Status, Timeline } from '../ui.tsx'
import { Page } from '../shell.tsx'

export function Activity() {
  const { t, L, date, money, cat } = useApp()
  const [sp, setSp] = useSearchParams()
  const tab = sp.get('tab') ?? 'bookings'
  const b = useApi<Row[]>('/bookings')
  const r = useApi<Row[]>('/quote-requests')
  const waiting = r.data?.filter((x) => ['receiving', 'closed_waiting'].includes(x.phase) && x.bids > 0).length
  return <Page title={t('nav.activity')} back={false}>
    <div className="seg" role="tablist">{['bookings', 'quotes'].map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setSp({ tab: k }, { replace: true })}>{t('tab.' + k)}{k === 'quotes' && waiting ? <i>{waiting}</i> : null}</button>)}</div>
    <div className="rows">{tab === 'bookings'
      ? <Load q={b} empty={<><p>{t('empty.bookings')}</p><Link className="btn" to="/gara">{t('find_shop')}</Link></>}>{(d) => d.map((x: Row) => <Link key={x.id} to={`/bookings/${x.id}`} className="job"><CarTile /><span className="grow"><b>{L(x, 'title')}</b><span className="muted">{x.shop_name}</span><span className="meta"><Plate>{x.plate}</Plate><span>{date(x.slot_start, { time: true, tz: x.timezone })}</span></span></span><span className="end"><Status s={x.status} /><b>{money(x.price_final ?? x.price_approved, x.currency)}</b></span></Link>)}</Load>
      : <Load q={r} empty={<><p>{t('empty.quotes')}</p><Link className="btn" to="/quotes/new">{t('home.quote_btn')}</Link></>}>{(d) => d.map((x: Row) => <Link key={x.id} to={`/quotes/${x.id}`} className="job"><CarTile /><span className="grow"><b>{x.items}</b><span className="muted">{L(cat(x.category_id), 'name')}</span><span className="meta"><Plate>{x.plate}</Plate><span>{date(x.created_at)}</span></span></span><span className="end"><Status s={x.phase} ns="qs" /><b>{t('bid_count', { n: x.bids })}</b>{x.lowest != null && <small>{t('from_price', { price: money(x.lowest) })}</small>}</span></Link>)}</Load>}</div>
  </Page>
}

const Pass = ({ code, booking }: { code: string; booking: string }) => {
  const { t } = useApp()
  const [src, setSrc] = useState('')
  useEffect(() => { QR.toDataURL(`CARE:${booking}:${code}`, { margin: 1, width: 240, color: { dark: '#161b26' } }).then(setSrc) }, [code, booking])
  return <section className="pass">{src && <img src={src} width={120} height={120} alt="QR" />}<div><small>{t('pass.title')}</small><strong>{code.slice(0, 3)} {code.slice(3)}</strong><p className="muted">{t('pass.how')}</p></div></section>
}
const KEYS = ['overall', 'price', 'quality', 'kindness', 'punctual', 'clean']
export function Booking() {
  const { id } = useParams()
  const { t, L, date, money, toast } = useApp()
  const q = useApi(`/bookings/${id}`)
  const { busy, run } = useAction()
  const [sheet, setSheet] = useState('')
  const [stars, setStars] = useState<Row>({})
  const act = (path: string, body: Row, done: string) => run(() => api('POST', `/bookings/${id}/${path}`, body), done).then(() => { setSheet(''); q.reload() })
  // 정비가 진행되는 동안 업체가 바꾼 상태를 따라간다
  const live = q.data && !['closed', 'cancelled', 'no_show'].includes(q.data.booking.status)
  useEffect(() => { if (!live) return; const i = setInterval(() => document.visibilityState === 'visible' && q.reload(), 20_000); return () => clearInterval(i) }, [live, q.reload])
  return <Page title={q.data?.booking.code ?? t('nav.activity')}><Load q={q}>{({ booking: b, events, extras, receipts, review }) => {
    const m = (v: number) => money(v, b.currency)
    const reached = new Set(events.map((e: Row) => e.to_status))
    const last = Math.max(...TRACK.map((s, i) => (reached.has(s) ? i : -1)))
    const pending = extras.find((e: Row) => e.status === 'pending')
    const off = ['cancelled', 'no_show', 'disputed'].includes(b.status)
    return <>
      <section className="jobhead"><Status s={b.status} /><h2>{L(b, 'title')}</h2><p className="when">{date(b.slot_start, { time: true, long: true, tz: b.timezone })}</p><p className="meta"><Plate>{b.plate}</Plate><span>{b.vehicle.make} {b.vehicle.model}</span></p>
        <div className="links"><a href={`https://www.google.com/maps/search/?api=1&query=${b.lat},${b.lng}`} target="_blank" rel="noopener"><MapPin size={18} aria-hidden /><span><b>{b.shop_name}</b> {b.address}</span></a><a href={`tel:${b.shop_phone}`}><Phone size={18} aria-hidden />{b.shop_phone}</a></div>
        {b.cancel_reason && <p className="note">{t('f.reason')}: {b.cancel_reason}</p>}</section>
      {pending && <section className="approve" role="alert"><h2>{t('extra.title')}</h2><p>{pending.description}</p><Files list={pending.files} /><table className="ledger"><tbody><tr><th>{t('f.parts')}</th><td>{m(pending.parts)}</td></tr><tr><th>{t('f.labor')}</th><td>{m(pending.labor)}</td></tr><tr><th>{t('price.approved')}</th><td>{m(b.price_approved)}</td></tr><tr className="sum"><th>{t('extra.after')}</th><td>{m(b.price_approved + pending.parts + pending.labor)}</td></tr></tbody></table><p className="muted">{t('extra.note')}</p><div className="two"><Btn kind="line" busy={busy} onClick={() => act(`extras/${pending.id}`, { approve: false }, t('ok.rejected'))}>{t('extra.reject')}</Btn><Btn busy={busy} onClick={() => act(`extras/${pending.id}`, { approve: true }, t('ok.approved'))}>{t('extra.approve')}</Btn></div></section>}
      {b.status === 'confirmed' && <Pass code={b.checkin_code} booking={b.code} />}
      {b.status === 'requested' && <p className="note pad">{t('book.waiting')}</p>}
      {!off && <section><h2>{t('progress')}</h2><ol className="track">{TRACK.map((s, i) => <li key={s} className={i < last || b.status === 'closed' ? 'done' : i === last ? 'now' : ''} aria-current={i === last ? 'step' : undefined}><i>{(i < last || b.status === 'closed') && <Check size={13} strokeWidth={3} />}</i><span>{t('st.' + s)}</span>{reached.has(s) && <time>{date(events.findLast((e: Row) => e.to_status === s).at, { time: true, tz: b.timezone })}</time>}</li>)}</ol></section>}
      <section><h2>{t('price.title')}</h2><table className="ledger"><tbody>
        <tr><th>{t(b.price_type === 'fixed' ? 'price.fixed' : 'price.initial')}</th><td>{m(b.price_initial)}</td></tr>
        {b.options.map((o: Row, i: number) => <tr key={i} className="sub"><th>{L(o, 'name')}</th><td>{t('included')} {m(o.price)}</td></tr>)}
        {extras.filter((e: Row) => e.status !== 'pending').map((e: Row) => <tr key={e.id} className={e.status === 'rejected' ? 'struck' : ''}><th>{e.description}<small>{t('extra.' + e.status)}</small></th><td>+{m(e.parts + e.labor)}</td></tr>)}
        <tr className={b.price_final == null ? 'sum' : ''}><th>{t('price.approved')}</th><td>{m(b.price_approved)}</td></tr>
        {b.discount > 0 && <tr><th>{t('f.discount')}</th><td>-{m(b.discount)}</td></tr>}
        {b.price_final != null && <tr className="sum"><th>{t('price.final')}<small>{t('pay.' + b.payment_method)}</small></th><td>{m(b.price_final)}</td></tr>}</tbody></table><Files list={receipts} /></section>
      {b.status === 'paid' && <section className="approve"><h2>{t('paid.title', { price: m(b.price_final) })}</h2><p>{t('paid.note')}</p><div className="two"><Btn kind="line" onClick={() => setSheet('dispute')}>{t('paid.wrong')}</Btn><Btn busy={busy} onClick={() => act('confirm-payment', {}, t('ok.closed'))}>{t('paid.confirm')}</Btn></div></section>}
      {b.status === 'closed' && !review && <section className="approve"><h2>{t('review.ask')}</h2><Btn onClick={() => setSheet('review')}>{t('review.write')}</Btn></section>}
      {review && <section><h2>{t('review.mine')}</h2><Stars value={review.overall} /><p>{review.body}</p>{review.reply && <blockquote>{review.reply}</blockquote>}</section>}
      <section><h2>{t('history')}</h2><Timeline events={events} tz={b.timezone} /></section>
      <section className="foot">{['requested', 'confirmed'].includes(b.status) && <Btn kind="line" onClick={() => setSheet('cancel')}>{t('book.cancel')}</Btn>}{b.status === 'cancelled' && b.kind === 'quote' && <Link className="btn" to={`/quotes/new?again=${b.request_id}`}>{t('quote.again')}</Link>}{!['requested', 'confirmed', 'cancelled', 'disputed', 'paid'].includes(b.status) && <button type="button" className="link" onClick={() => setSheet('dispute')}>{t('dispute')}</button>}<Link className="link" to={`/support?ref=${b.code}`}>{t('ask_support')}</Link></section>
    </>
  }}</Load>
    {sheet === 'cancel' && <Sheet title={t('book.cancel')} onClose={() => setSheet('')}><Form submit={t('book.cancel')} fields={[{ k: 'reason', label: t('f.reason'), type: 'area' }]} onSubmit={async (v) => { await api('POST', `/bookings/${id}/cancel`, v); setSheet(''); toast(t('ok.cancelled')); q.reload() }} /></Sheet>}
    {sheet === 'dispute' && <Sheet title={t('dispute')} onClose={() => setSheet('')}><p>{t('dispute.how')}</p><Form submit={t('dispute.send')} fields={[{ k: 'reason', label: t('dispute.what'), type: 'area', req: true }]} onSubmit={async (v) => { await api('POST', `/bookings/${id}/dispute`, v); setSheet(''); toast(t('ok.disputed')); q.reload() }} /></Sheet>}
    {sheet === 'review' && <Sheet title={t('review.write')} onClose={() => setSheet('')}><Form submit={t('review.send')} fields={[{ k: 'body', label: t('review.body'), type: 'area' }, { k: 'files', label: t('review.photos'), type: 'files', kind: 'review' }]} onSubmit={async (v) => { if (KEYS.some((k) => !stars[k])) return toast(t('review.need_stars'), true); await api('POST', `/bookings/${id}/review`, { ...v, ...stars }); setSheet(''); toast(t('ok.review')); q.reload() }}>
      {() => <div className="rate">{KEYS.map((k) => <fieldset key={k}><legend>{t('rv.' + k)}</legend>{[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name={k} checked={stars[k] === n} onChange={() => setStars({ ...stars, [k]: n })} /><span className={stars[k] >= n ? 'on' : ''} aria-hidden>★</span><span className="sr">{n}</span></label>)}</fieldset>)}</div>}</Form></Sheet>}
  </Page>
}
