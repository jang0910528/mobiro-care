import { BadgeCheck } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, isoDay, newKey, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Files, Form, Load, Plate, Sheet, Stars, Status } from '../ui.tsx'
import { SlotPick, VehiclePick } from './Book.tsx'
import { useRegion } from './Home.tsx'
import { Page } from '../shell.tsx'

export function QuoteNew() {
  const { t, L, boot } = useApp()
  const [sp] = useSearchParams()
  const again = sp.get('again')
  const cars = useApi<Row[]>('/vehicles')
  const prev = useApi(again ? `/quote-requests/${again}` : null)
  const [region] = useRegion()
  const [car, setCar] = useState<string>()
  const key = useRef(newKey())
  const nav = useNavigate()
  const p = prev.data?.request
  const quoteCats = boot.categories.filter((c: Row) => c.mode === 'quote')
  const wanted = Number(sp.get('category'))
  const cats = quoteCats.some((c: Row) => c.id === wanted) ? quoteCats : [...quoteCats, ...boot.categories.filter((c: Row) => c.id === wanted)]
  if (again && !prev.data) return <Page title={t('quote.new')}><Load q={prev}>{() => null}</Load></Page>
  return <Page title={t('quote.new')}><div className="pad"><p className="lead">{t('quote.how')}</p><Load q={cars}>{(cs: Row[]) => {
    const id = car ?? p?.vehicle_id ?? cs[0]?.id
    const v = cs.find((x) => x.id === id)
    return <><h2>{t('choose_vehicle')}</h2><VehiclePick cars={cs} value={id} onChange={setCar} reload={cars.reload} />{v && <Form key={id} submit={t('quote.send')} init={{ mileage: v.mileage, region_id: p?.region_id ?? region, category_id: p?.category_id ?? (wanted || quoteCats[0]?.id), items: p?.items, symptom: p?.symptom, since: p?.since, mobile: p?.mobile, notes: p?.notes }} fields={[
      { k: 'category_id', label: t('f.category'), type: 'select', req: true, opts: cats.map((c: Row) => [c.id, L(c, 'name')]) },
      { k: 'items', label: t('quote.items'), req: true, hint: t('quote.items_hint') },
      { k: 'symptom', label: t('quote.symptom'), type: 'area' }, { k: 'since', label: t('quote.since') },
      { k: 'files', label: t('quote.files'), type: 'files', kind: 'quote', accept: 'image/*,video/*', hint: t('quote.files_hint') },
      { k: 'mileage', label: t('f.mileage'), type: 'int', half: true }, { k: 'desired_date', label: t('quote.desired'), type: 'date', min: isoDay(), half: true },
      { k: 'region_id', label: t('f.region'), type: 'select', req: true, opts: boot.regions.map((r: Row) => [r.id, L(r, 'name')]) },
      { k: 'mobile', label: t('quote.mobile'), type: 'check', hint: t('quote.mobile_hint') }, { k: 'notes', label: t('f.notes'), type: 'area' },
    ]} foot={<p className="note">{t('quote.privacy')}</p>} onSubmit={async (f) => { const r = await api('POST', '/quote-requests', { ...f, mileage: f.mileage ?? undefined, vehicle_id: id, parent_id: again, key: key.current }); nav(`/quotes/${r.id}`, { replace: true }) }} />}</>
  }}</Load></div></Page>
}

const Left = ({ until }: { until: string }) => {
  const { t } = useApp()
  const [now, tick] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => tick(Date.now()), 1000); return () => clearInterval(i) }, [])
  const s = Math.max(0, Math.floor((Date.parse(until) - now) / 1000))
  const p = (n: number) => String(n).padStart(2, '0')
  return <p className="left"><small>{t('quote.left')}</small><b>{p(Math.floor(s / 3600))}:{p(Math.floor(s / 60) % 60)}:{p(s % 60)}</b></p>
}
export function QuoteDetail() {
  const { id } = useParams()
  const { t, L, money, date, cat } = useApp()
  const q = useApi(`/quote-requests/${id}`)
  const [sort, setSort] = useState('total')
  const [pick, setPick] = useState<Row | null>(null)
  const [when, setWhen] = useState({ date: isoDay(), time: '' })
  const { busy, run } = useAction()
  const nav = useNavigate()
  const open = q.data?.request.status === 'open'
  useEffect(() => { if (!open) return; const i = setInterval(() => document.visibilityState === 'visible' && q.reload(), 15_000); return () => clearInterval(i) }, [open, q.reload])
  const choose = (b: Row) => { setPick(b); setWhen({ date: b.available_from > isoDay() ? b.available_from : isoDay(), time: '' }) }
  return <Page title={q.data?.request.code ?? t('tab.quotes')}><Load q={q}>{({ request: r, files, bids, notified, booking }) => {
    const m = (v: number) => money(v, r.currency)
    const list = [...bids].sort((a: Row, b: Row) => sort === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) : a[sort] - b[sort])
    return <>
      <section className="jobhead"><Status s={r.phase} ns="qs" /><h2>{r.items}</h2><p className="meta"><Plate>{r.plate}</Plate><span>{r.vehicle.make} {r.vehicle.model}</span><span>{L(cat(r.category_id), 'name')}</span></p>{r.symptom && <p>{r.symptom}</p>}<Files list={files} />
        {r.status === 'open' && Date.parse(r.closes_at) > Date.now() && <Left until={r.closes_at} />}
        {r.status === 'open' && <p className="muted">{t(notified ? 'quote.notified' : 'quote.none_near', { n: notified })}</p>}</section>
      {booking && <section className="approve"><h2>{t('quote.booked')}</h2><Link className="btn" to={`/bookings/${booking.id}`}>{t('quote.view_booking')}</Link></section>}
      <section><div className="split"><h2>{t('bid_count', { n: bids.length })}</h2>{bids.length > 1 && <select aria-label={t('sort')} value={sort} onChange={(e) => setSort(e.target.value)}>{['total', 'km', 'rating', 'duration_hours'].map((s) => <option key={s} value={s}>{t('bidsort.' + s)}</option>)}</select>}</div>
        {!bids.length && <p className="state">{t(r.status === 'open' ? 'quote.wait' : 'quote.no_bids')}</p>}
        {list.map((b: Row) => <article key={b.id} className={'bid' + (b.status === 'selected' ? ' on' : '')}>
          <header><div><Link to={`/gara/${b.shop_id}`}><b>{b.shop_name}</b>{b.verified && <BadgeCheck size={17} className="teal" aria-label={t('verified')} />}</Link><span className="meta"><Stars value={b.rating} count={b.reviews} /><span>{b.km} km</span></span></div><div className="end"><strong>{m(b.total)}</strong><small>{t('total_estimate')}</small></div></header>
          <p>{b.items}</p>
          <dl className="info"><dt>{t('f.parts')}</dt><dd>{m(b.parts)}, {t('part.' + b.part_type)}{b.part_maker && ` (${b.part_maker})`}</dd><dt>{t('f.labor')}</dt><dd>{m(b.labor)}</dd>{b.extra > 0 && <><dt>{t('f.extra')}</dt><dd>{m(b.extra)}</dd></>}<dt>{t('f.duration')}</dt><dd>{t('hours', { n: b.duration_hours })}</dd><dt>{t('f.available_from')}</dt><dd>{date(b.available_from)}</dd><dt>{t('f.warranty')}</dt><dd>{b.warranty || t('none')}</dd><dt>{t('f.valid_until')}</dt><dd>{date(b.valid_until)}</dd></dl>
          {b.comment && <blockquote>{b.comment}</blockquote>}{b.may_change && <p className="note">{t('bid.may_change')}</p>}
          {r.status === 'open' && <Btn className="wide" onClick={() => choose(b)}>{t('bid.choose')}</Btn>}</article>)}</section>
      <section className="foot">{r.status === 'open' && <Btn kind="line" busy={busy} onClick={() => confirm(t('quote.cancel_ask')) && run(() => api('POST', `/quote-requests/${id}/cancel`), t('ok.cancelled')).then(q.reload)}>{t('quote.cancel')}</Btn>}{['expired', 'cancelled'].includes(r.status) && <Link className="btn" to={`/quotes/new?again=${r.id}`}>{t('quote.again')}</Link>}<Link className="link" to={`/support?ref=${r.code}`}>{t('ask_support')}</Link></section>
      {pick && <Sheet title={pick.shop_name} onClose={() => setPick(null)}><p>{t('bid.pick_time')}</p><SlotPick shop={pick.shop_id} from={pick.available_from} {...when} onChange={(d, time) => setWhen({ date: d, time })} /><p className="note">{t('bid.share')}</p>
        <div className="dock in"><div className="sum"><small>{t('total_estimate')}</small><b>{m(pick.total)}</b></div><Btn busy={busy} disabled={!when.time} onClick={() => run(async () => { const x = await api('POST', `/quote-requests/${id}/select`, { bid_id: pick.id, ...when, expected_total: pick.total }); nav(`/bookings/${x.id}`) }).then((ok) => { if (!ok) q.reload() })}>{t('bid.confirm')}</Btn></div></Sheet>}
    </>
  }}</Load></Page>
}
