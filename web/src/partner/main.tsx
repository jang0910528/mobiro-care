import { CalendarDays, Gavel, House, LogOut, Package, Settings, Star, Users, Wallet, Bell } from 'lucide-react'
import { lazy, StrictMode, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router'
import { api, AppProvider, isoDay, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Files, Form, Lang, Load, Login, Notifications, Photo, Plate, Sheet, Stars, Status, Timeline, type F } from '../ui.tsx'
import '../style.css'
const MapView = lazy(() => import('../Map.tsx'))

const H = ({ title, children }: { title: string; children?: React.ReactNode }) => { useEffect(() => { document.title = `${title} | MOBIRO Care Partner` }, [title]); return <div className="split head"><h1>{title}</h1>{children}</div> }

function useProfileFields(applying: boolean): F[] {
  const { t, L, boot } = useApp()
  return [
    { k: 'name', label: t('f.shop_name'), req: true }, { k: 'kind', label: t('f.kind'), type: 'select', req: true, half: true, opts: [['independent', t('kind.independent')], ['official', t('kind.official')]] }, { k: 'biz_no', label: t('f.biz_no'), req: true, half: true },
    { k: 'representative', label: t('f.representative'), req: true, half: true }, { k: 'contact_name', label: t('f.contact_name'), req: true, half: true }, { k: 'phone', label: t('f.shop_phone'), type: 'tel', req: true, half: true }, { k: 'email', label: t('f.email'), type: 'email', half: true },
    { k: 'region_id', label: t('f.region'), type: 'select', req: true, half: true, opts: boot.regions.map((r: Row) => [r.id, L(r, 'name')]) }, { k: 'mechanics', label: t('f.mechanics'), type: 'int', req: true, min: 1, half: true }, { k: 'address', label: t('f.address'), req: true },
    { k: 'category_ids', label: t('f.specialties'), type: 'multi', opts: boot.categories.map((c: Row) => [c.id, L(c, 'name')]), hint: t('shop.specialties_hint') }, { k: 'brands', label: t('f.brands'), type: 'tags', hint: t('shop.brands_hint') }, { k: 'equipment', label: t('f.equipment'), type: 'area' },
    { k: 'ev', label: t('f.ev'), type: 'check' }, { k: 'mobile_service', label: t('f.mobile_service'), type: 'check' }, { k: 'description_vi', label: t('f.desc_vi'), type: 'area' }, { k: 'description_ko', label: t('f.desc_ko'), type: 'area' }, { k: 'warranty', label: t('f.warranty') }, { k: 'bank_info', label: t('f.bank_info'), hint: t('shop.bank_hint') },
    { k: 'photos', label: t('shop.photos'), type: 'files', kind: 'shop_photo' }, ...(applying ? [{ k: 'docs', label: t('shop.docs'), type: 'files' as const, kind: 'shop_doc', accept: 'image/*,application/pdf', hint: t('shop.docs_hint') }] : []),
  ]
}
function Apply({ prev }: { prev?: Row }) {
  const { t, boot, refresh, toast } = useApp()
  const r0 = boot.regions[0]
  const [at, setAt] = useState({ lat: prev?.lat ?? r0.lat, lng: prev?.lng ?? r0.lng })
  return <div className="panel"><H title={t('apply.title')} /><p className="lead">{t('apply.how')}</p><Form submit={t('apply.send')} init={prev ?? { mechanics: 1 }} fields={useProfileFields(true)} onSubmit={async (v) => { await api('POST', '/partner/apply', { ...v, ...at }); await refresh(); toast(t('ok.applied')) }}>{() => <Pin at={at} setAt={setAt} />}</Form></div>
}
const Pin = ({ at, setAt }: { at: { lat: number; lng: number }; setAt: (x: { lat: number; lng: number }) => void }) => {
  const { t } = useApp()
  return <div className="field"><span className="label">{t('shop.pin')}</span><Suspense fallback={<div className="map" />}><MapView center={at} pins={[{ id: 'me', name: t('shop.here'), ...at }]} onSet={(lat, lng) => setAt({ lat, lng })} /></Suspense><small>{at.lat}, {at.lng}</small></div>
}
function Home() {
  const { t, money, shop } = useApp()
  const q = useApi('/partner/dashboard')
  const b = useApi<Row[]>(`/partner/bookings?date=${isoDay()}`)
  return <><H title={shop!.name} /><Load q={q}>{(d) => <>
    <div className="todo">{([['pending', '/bookings?s=requested'], ['open_requests', '/requests'], ['working', '/bookings?s=checked_in,inspecting,in_repair'], ['awaiting', '/bookings?s=awaiting_approval'], ['unpaid', '/bookings?s=completed'], ['unanswered_reviews', '/reviews']] as const).map(([k, to]) => <Link key={k} to={to} className={d[k] ? 'has' : ''}><b>{d[k]}</b><span>{t('pd.' + k)}</span></Link>)}</div>
    {d.sales_month != null && <dl className="figures"><div><dt>{t('pd.sales_today')}</dt><dd>{money(d.sales_today)}</dd></div><div><dt>{t('pd.sales_month')}</dt><dd>{money(d.sales_month)}</dd></div><div><dt>{t('pd.done_month')}</dt><dd>{d.done_month}</dd></div><div className={d.overdue ? 'bad' : ''}><dt>{t('pd.due')}</dt><dd>{money(d.due)}</dd>{d.overdue > 0 && <small>{t('pd.overdue', { n: money(d.overdue) })}</small>}</div></dl>}
  </>}</Load><h2>{t('pd.today')}</h2><Load q={b} empty={<p>{t('empty.today')}</p>}>{(d) => <Jobs d={d} />}</Load></>
}
const Jobs = ({ d }: { d: Row[] }) => {
  const { L, date, money } = useApp()
  return <div className="rows">{d.map((x) => <Link key={x.id} to={`/bookings/${x.id}`} className="job"><time className="slot">{date(x.slot_start, { time: true }).replace(/.*?(\d\d:\d\d).*/, '$1')}<small>{date(x.slot_start)}</small></time><span className="grow"><b>{L(x, 'title')}</b><span className="meta"><Plate>{x.plate}</Plate><span>{x.vehicle.make} {x.vehicle.model}</span><span>{x.customer}</span></span></span><span className="end"><Status s={x.status} /><b>{money(x.price_final ?? x.price_approved, x.currency)}</b></span></Link>)}</div>
}
function Bookings() {
  const { t } = useApp()
  const loc = useLocation()
  const nav = useNavigate()
  const s = new URLSearchParams(loc.search).get('s') ?? ''
  const [day, setDay] = useState('')
  const q = useApi<Row[]>(`/partner/bookings?${new URLSearchParams({ ...(s && { status: s }), ...(day && { date: day }) })}`)
  return <><H title={t('pn.bookings')} /><div className="filters"><input type="date" aria-label={t('f.date')} value={day} onChange={(e) => setDay(e.target.value)} /><button type="button" className="chip" aria-pressed={day === isoDay()} onClick={() => setDay(isoDay())}>{t('today')}</button><button type="button" className="chip" aria-pressed={day === isoDay(1)} onClick={() => setDay(isoDay(1))}>{t('tomorrow')}</button><select aria-label={t('f.status')} value={s} onChange={(e) => nav('/bookings' + (e.target.value && '?s=' + e.target.value))}><option value="">{t('all')}</option><option value="checked_in,inspecting,in_repair">{t('pd.working')}</option>{['requested', 'confirmed', 'awaiting_approval', 'completed', 'paid', 'closed', 'cancelled', 'no_show', 'disputed'].map((x) => <option key={x} value={x}>{t('st.' + x)}</option>)}</select></div>
    <Load q={q} empty={<p>{t('empty.bookings')}</p>}>{(d) => <Jobs d={d} />}</Load></>
}
function BookingView() {
  const { id } = useParams()
  const { t, L, date, money, toast } = useApp()
  const q = useApi(`/partner/bookings/${id}`)
  const [sheet, setSheet] = useState('')
  const { busy, run } = useAction()
  const move = (to: string) => run(() => api('POST', `/partner/bookings/${id}/move`, { to }), t('ok.saved')).then(q.reload)
  const post = (path: string) => async (v: Row) => { await api('POST', `/partner/bookings/${id}/${path}`, v); setSheet(''); toast(t('ok.saved')); q.reload() }
  return <Load q={q}>{({ booking: b, events, extras, receipts, request, commission }) => {
    const m = (v: number) => money(v, b.currency)
    const s = b.status
    return <><H title={b.code}><Status s={s} /></H>
      <div className="cols"><div>
        <h2>{L(b, 'title')}</h2><p className="when">{date(b.slot_start, { time: true, long: true })}</p><p className="meta"><Plate>{b.plate}</Plate><span>{b.vehicle.make} {b.vehicle.model} {b.vehicle.year}</span><span>{(b.vehicle.mileage ?? 0).toLocaleString('vi-VN')} km</span></p>
        <p><b>{b.customer}</b> {b.customer_phone && <a href={`tel:${b.customer_phone}`}>{b.customer_phone}</a>}</p>{b.notes && <blockquote>{b.notes}</blockquote>}
        {request && <><p>{request.symptom}</p><Files list={request.files} /></>}
        <div className="actions">
          {s === 'requested' && <><Btn busy={busy} onClick={() => move('confirmed')}>{t('pa.confirm')}</Btn><Btn kind="line" onClick={() => setSheet('cancel')}>{t('pa.decline')}</Btn></>}
          {s === 'confirmed' && <><Btn onClick={() => setSheet('checkin')}>{t('pa.checkin')}</Btn><Btn kind="line" busy={busy} onClick={() => confirm(t('pa.no_show_ask')) && move('no_show')}>{t('pa.no_show')}</Btn><Btn kind="line" onClick={() => setSheet('cancel')}>{t('book.cancel')}</Btn></>}
          {s === 'checked_in' && <Btn busy={busy} onClick={() => move('inspecting')}>{t('pa.inspect')}</Btn>}
          {s === 'inspecting' && <Btn busy={busy} onClick={() => move('in_repair')}>{t('pa.repair')}</Btn>}
          {s === 'in_repair' && <Btn busy={busy} onClick={() => move('completed')}>{t('pa.complete')}</Btn>}
          {['inspecting', 'in_repair'].includes(s) && <Btn kind="line" onClick={() => setSheet('extra')}>{t('pa.extra')}</Btn>}
          {s === 'completed' && <Btn onClick={() => setSheet('pay')}>{t('pa.pay')}</Btn>}
        </div>
        {s === 'awaiting_approval' && <p className="note warn">{t('pa.awaiting')}</p>}{s === 'paid' && <p className="note">{t('pa.paid')}</p>}{s === 'disputed' && <p className="note warn">{t('st.disputed')}: {b.dispute_reason}</p>}{b.cancel_reason && <p className="note">{t('f.reason')}: {b.cancel_reason}</p>}
      </div><div>
        <h2>{t('price.title')}</h2><table className="ledger"><tbody><tr><th>{t('price.initial')}</th><td>{m(b.price_initial)}</td></tr>{b.options.map((o: Row, i: number) => <tr key={i} className="sub"><th>{L(o, 'name')}</th><td>{t('included')} {m(o.price)}</td></tr>)}{extras.map((e: Row) => <tr key={e.id} className={e.status === 'rejected' ? 'struck' : ''}><th>{e.description}<small>{t('extra.' + e.status)}</small><Files list={e.files} /></th><td>+{m(e.parts + e.labor)}</td></tr>)}<tr className="sum"><th>{t('price.approved')}</th><td>{m(b.price_approved)}</td></tr>{b.price_final != null && <tr><th>{t('price.final')}<small>{t('pay.' + b.payment_method)}</small></th><td>{m(b.price_final)}</td></tr>}{commission && <tr><th>{t('commission')} {commission.rate}%<small>{t('cm.' + commission.status)}</small></th><td>-{m(commission.amount)}</td></tr>}</tbody></table><Files list={receipts} />
        <h2>{t('history')}</h2><Timeline events={events} />
      </div></div>
      {sheet === 'checkin' && <Sheet title={t('pa.checkin')} onClose={() => setSheet('')}><p>{t('pa.checkin_how')}</p><Form submit={t('pa.checkin')} fields={[{ k: 'code', label: t('pa.code'), type: 'tel', req: true }]} onSubmit={(v) => post('checkin')({ code: v.code.replace(/\s/g, '') })} /></Sheet>}
      {sheet === 'cancel' && <Sheet title={t('book.cancel')} onClose={() => setSheet('')}><Form submit={t('book.cancel')} fields={[{ k: 'note', label: t('f.reason'), type: 'area', req: true, hint: t('pa.reason_hint') }]} onSubmit={(v) => post('move')({ to: 'cancelled', ...v })} /></Sheet>}
      {sheet === 'extra' && <Sheet title={t('pa.extra')} onClose={() => setSheet('')}><p>{t('pa.extra_how')}</p><Form submit={t('pa.extra_send')} fields={[{ k: 'description', label: t('pa.extra_desc'), type: 'area', req: true }, { k: 'parts', label: t('f.parts'), type: 'money', req: true, half: true }, { k: 'labor', label: t('f.labor'), type: 'money', req: true, half: true }, { k: 'files', label: t('f.photo'), type: 'files', kind: 'extra' }]} onSubmit={post('extras')} /></Sheet>}
      {sheet === 'pay' && <Sheet title={t('pa.pay')} onClose={() => setSheet('')}><p>{t('pa.pay_how', { price: m(b.price_approved) })}</p><Form submit={t('pa.pay_send')} init={{ amount: b.price_approved, discount: 0 }} fields={[{ k: 'amount', label: t('pa.amount'), type: 'money', req: true, half: true }, { k: 'discount', label: t('f.discount'), type: 'money', half: true }, { k: 'method', label: t('pa.method'), type: 'select', req: true, opts: ['cash', 'transfer', 'card'].map((x) => [x, t('pay.' + x)]) }, { k: 'files', label: t('pa.receipt'), type: 'files', kind: 'receipt', accept: 'image/*,application/pdf' }]} onSubmit={(v) => post('payment')({ ...v, discount: v.discount ?? 0 })} /></Sheet>}
    </>
  }}</Load>
}
function Requests() {
  const { t, L, date, money, cat, boot } = useApp()
  const q = useApi<Row[]>('/partner/requests')
  return <><H title={t('pn.requests')} /><Load q={q} empty={<p>{t('empty.requests')}</p>}>{(d) => <div className="rows">{d.map((r: Row) => <Link key={r.id} to={`/requests/${r.id}`} className="job"><span className="grow"><b>{r.items}</b><span className="meta"><span>{r.vehicle.make} {r.vehicle.model} {r.vehicle.year}</span><span>{L(cat(r.category_id), 'name')}</span><span>{L(boot.regions.find((x: Row) => x.id === r.region_id), 'name')}</span></span></span><span className="end"><Status s={r.my_status ?? (r.open ? 'new' : 'closed')} ns="bs" />{r.my_total != null && <b>{money(r.my_total)}</b>}<small>{t('until', { date: date(r.closes_at, { time: true }) })}</small></span></Link>)}</div>}</Load></>
}
function RequestView() {
  const { id } = useParams()
  const { t, L, date, cat, toast } = useApp()
  const q = useApi(`/partner/requests/${id}`)
  return <Load q={q}>{({ request: r, files, bid }) => <><H title={r.code}><span>{t('until', { date: date(r.closes_at, { time: true }) })}</span></H><div className="cols"><div><h2>{r.items}</h2><p className="meta"><span>{r.vehicle.make} {r.vehicle.model} {r.vehicle.trim} {r.vehicle.year}</span><span>{t('fuel.' + r.vehicle.fuel)}</span><span>{r.vehicle.mileage?.toLocaleString('vi-VN')} km</span></p><dl className="info"><dt>{t('f.category')}</dt><dd>{L(cat(r.category_id), 'name')}</dd>{r.symptom && <><dt>{t('quote.symptom')}</dt><dd>{r.symptom}</dd></>}{r.since && <><dt>{t('quote.since')}</dt><dd>{r.since}</dd></>}{r.desired_date && <><dt>{t('quote.desired')}</dt><dd>{date(r.desired_date)}</dd></>}<dt>{t('quote.mobile')}</dt><dd>{t(r.mobile ? 'yes' : 'no')}</dd>{r.notes && <><dt>{t('f.notes')}</dt><dd>{r.notes}</dd></>}</dl><Files list={files} /><p className="note">{t('bid.hidden')}</p></div>
    <div><h2>{t(bid ? 'bid.edit' : 'bid.new')}</h2>{bid && bid.status !== 'submitted' && <Status s={bid.status} ns="bs" />}{r.open ? <Form submit={t(bid ? 'bid.update' : 'bid.send')} init={bid ?? { available_from: isoDay(1), valid_until: isoDay(14), may_change: true, part_type: 'oem', items: r.items }} fields={[{ k: 'items', label: t('bid.items'), type: 'area', req: true }, { k: 'parts', label: t('f.parts'), type: 'money', req: true, half: true }, { k: 'labor', label: t('f.labor'), type: 'money', req: true, half: true }, { k: 'extra', label: t('f.extra'), type: 'money', half: true }, { k: 'part_type', label: t('f.part_type'), type: 'select', req: true, half: true, opts: ['oem', 'aftermarket', 'mixed', 'none'].map((x) => [x, t('part.' + x)]) }, { k: 'part_maker', label: t('f.part_brand'), half: true }, { k: 'duration_hours', label: t('bid.hours'), type: 'int', min: 1, req: true, half: true }, { k: 'available_from', label: t('f.available_from'), type: 'date', min: isoDay(), req: true, half: true }, { k: 'valid_until', label: t('f.valid_until'), type: 'date', min: isoDay(), req: true, half: true }, { k: 'warranty', label: t('f.warranty') }, { k: 'comment', label: t('bid.comment'), type: 'area' }, { k: 'may_change', label: t('bid.may_change_check'), type: 'check' }]} onSubmit={async (v) => { await api('PUT', `/partner/requests/${id}/bid`, { ...v, extra: v.extra ?? 0 }); toast(t('ok.bid')); q.reload() }}>{(v) => <p className="total">{t('total_estimate')} <b><Money v={(v.parts || 0) + (v.labor || 0) + (v.extra || 0)} /></b></p>}</Form> : <p className="note">{t('err.request_closed')}</p>}</div></div></>}</Load>
}
const Money = ({ v }: { v: number }) => <>{useApp().money(v)}</>
function Products() {
  const { t, L, money, cat, boot, toast, shop } = useApp()
  const q = useApi<Row[]>('/partner/products')
  const [edit, setEdit] = useState<Row | null>(null)
  const [opts, setOpts] = useState<Row[]>([])
  const open = (p: Row) => { setEdit(p); setOpts(p.options ?? []) }
  const own = shop!.role === 'owner'
  return <><H title={t('pn.products')}>{own && <Btn onClick={() => open({ price_type: 'fixed', duration_min: 60, active: true, category_id: 1 })}>{t('pp.add')}</Btn>}</H>
    <Load q={q} empty={<p>{t('pp.empty')}</p>}>{(d) => <div className="rows">{d.map((p: Row) => <button type="button" key={p.id} className="job" disabled={!own} onClick={() => open(p)}><Photo id={p.photo} icon={cat(p.category_id)?.icon} /><span className="grow"><b>{L(p, 'name')}</b><span className="meta"><span>{L(cat(p.category_id), 'name')}</span><span>{t('minutes', { n: p.duration_min })}</span></span></span><span className="end">{!p.active && <Status s="hidden" ns="pp" />}<b>{p.price_type === 'quote' ? t('pt.quote') : money(p.price)}</b>{p.promo_price != null && <small>{t('f.promo_price')} {money(p.promo_price)}</small>}</span></button>)}</div>}</Load>
    {edit && <Sheet title={t(edit.id ? 'edit' : 'pp.add')} onClose={() => setEdit(null)}><Form submit={t('save')} init={edit} fields={[{ k: 'category_id', label: t('f.category'), type: 'select', req: true, opts: boot.categories.map((c: Row) => [c.id, L(c, 'name')]) }, { k: 'name_vi', label: t('f.name_vi'), req: true }, { k: 'name_ko', label: t('f.name_ko'), req: true }, { k: 'price_type', label: t('f.price_type'), type: 'select', req: true, half: true, opts: ['fixed', 'from', 'estimate', 'quote'].map((x) => [x, t('pt.' + x)]) }, { k: 'price', label: t('f.price'), type: 'money', half: true, req: true, show: (v) => v.price_type !== 'quote' }, { k: 'promo_price', label: t('f.promo_price'), type: 'money', show: (v) => v.price_type !== 'quote' }, { k: 'promo_from', label: t('f.promo_from'), type: 'date', half: true, show: (v) => !!v.promo_price }, { k: 'promo_to', label: t('f.promo_to'), type: 'date', half: true, show: (v) => !!v.promo_price }, { k: 'duration_min', label: t('f.duration_min'), type: 'int', min: 10, req: true, half: true }, { k: 'part_brand', label: t('f.part_brand'), half: true }, { k: 'warranty', label: t('f.warranty') }, { k: 'brands', label: t('f.brands'), type: 'tags', hint: t('shop.brands_hint') }, { k: 'desc_vi', label: t('f.desc_vi'), type: 'area' }, { k: 'desc_ko', label: t('f.desc_ko'), type: 'area' }, { k: 'photo', label: t('f.photo'), type: 'photo', kind: 'product' }, { k: 'active', label: t('pp.active'), type: 'check' }]}
      onSubmit={async (v) => { await api(edit.id ? 'PUT' : 'POST', '/partner/products' + (edit.id ? '/' + edit.id : ''), { ...v, price: v.price ?? 0, options: opts }); setEdit(null); toast(t('ok.saved')); q.reload() }}>
      {() => <div className="field"><span className="label">{t('f.options')}</span>{opts.map((o, i) => { const up = (k: string, x: any) => setOpts(opts.map((y, j) => (j === i ? { ...y, [k]: x } : y))); return <div key={i} className="opt"><input required placeholder={t('f.name_vi')} aria-label={t('f.name_vi')} value={o.name_vi} onChange={(e) => up('name_vi', e.target.value)} /><input required placeholder={t('f.name_ko')} aria-label={t('f.name_ko')} value={o.name_ko} onChange={(e) => up('name_ko', e.target.value)} /><input required inputMode="numeric" placeholder={t('f.price')} aria-label={t('f.price')} value={o.price === '' ? '' : Number(o.price).toLocaleString('vi-VN')} onChange={(e) => { const x = e.target.value.replace(/\D/g, ''); up('price', x === '' ? '' : Number(x)) }} /><button type="button" className="link" onClick={() => setOpts(opts.filter((_, j) => j !== i))}>{t('remove')}</button></div> })}<Btn kind="line small" onClick={() => setOpts([...opts, { name_vi: '', name_ko: '', price: '' }])}>{t('pp.add_option')}</Btn></div>}</Form>
      {edit.id && <button type="button" className="link bad-text" onClick={async () => { if (!confirm(t('pp.delete_ask'))) return; await api('DELETE', `/partner/products/${edit.id}`).catch(() => {}); setEdit(null); q.reload() }}>{t('delete')}</button>}</Sheet>}
  </>
}
function Settlement() {
  const { t, L, money, date, toast } = useApp()
  const [m, setM] = useState(isoDay().slice(0, 7))
  const q = useApi(`/partner/settlement?month=${m}`)
  const [d1, setD] = useState<string>()
  return <><H title={t('pn.settlement')}><input type="month" aria-label={t('f.month')} value={m} max={isoDay().slice(0, 7)} onChange={(e) => e.target.value && setM(e.target.value)} /><a className="btn line" href={`/api/partner/settlement.csv?month=${m}`} download>{t('csv')}</a></H><p className="lead">{t('settle.how')}</p>
    <Load q={q}>{(d) => <><dl className="figures"><div><dt>{t('settle.sales')}</dt><dd>{money(d.totals.sales)}</dd></div><div><dt>{t('commission')}</dt><dd>{money(d.totals.commission)}</dd></div><div className={d.totals.unpaid ? 'warn' : ''}><dt>{t('settle.unpaid')}</dt><dd>{money(d.totals.unpaid)}</dd></div></dl>
      {d.rows.length ? <div className="scroll"><table className="grid"><thead><tr>{['f.code', 'f.service', 'price.final', 'f.discount', 'settle.rate', 'commission', 'settle.net', 'pa.method', 'settle.closed', 'settle.due', 'f.status'].map((h) => <th key={h}>{t(h)}</th>)}<th /></tr></thead><tbody>{d.rows.map((r: Row) => <tr key={r.id}><td>{r.code}</td><td>{L(r, 'title')}</td><td className="n">{money(r.price_final)}</td><td className="n">{money(r.discount)}</td><td className="n">{r.rate}%</td><td className="n">{money(r.commission)}</td><td className="n">{money(r.shop_net)}</td><td>{t('pay.' + r.payment_method)}</td><td>{date(r.closed_at)}</td><td>{date(r.due_date)}</td><td><Status s={r.status} ns="cm" /></td><td>{r.status === 'due' && <button type="button" className="link" onClick={() => setD(r.id)}>{t('settle.dispute')}</button>}</td></tr>)}</tbody></table></div> : <p className="state">{t('empty.settlement')}</p>}</>}</Load>
    {d1 && <Sheet title={t('settle.dispute')} onClose={() => setD(undefined)}><Form submit={t('settle.dispute')} fields={[{ k: 'note', label: t('f.reason'), type: 'area', req: true }]} onSubmit={async (v) => { await api('POST', `/partner/commissions/${d1}/dispute`, v); setD(undefined); toast(t('ok.sent')); q.reload() }} /></Sheet>}</>
}
function Customers() {
  const { t, money, date } = useApp()
  const q = useApi<Row[]>('/partner/customers')
  return <><H title={t('pn.customers')} /><p className="lead">{t('cust.how')}</p><Load q={q} empty={<p>{t('empty.customers')}</p>}>{(d) => <div className="scroll"><table className="grid"><thead><tr><th>{t('f.name')}</th><th>{t('f.vehicle')}</th><th>{t('cust.visits')}</th><th>{t('cust.spent')}</th><th>{t('cust.last')}</th></tr></thead><tbody>{d.map((c: Row) => <tr key={c.id}><td>{c.name}</td><td>{c.vehicles}</td><td className="n">{c.visits}</td><td className="n">{money(c.spent)}</td><td>{date(c.last_visit)}</td></tr>)}</tbody></table></div>}</Load></>
}
function Reviews() {
  const { t, L, date, toast } = useApp()
  const q = useApi<Row[]>('/partner/reviews')
  return <><H title={t('reviews')} /><Load q={q} empty={<p>{t('no_reviews')}</p>}>{(d) => <div className="reviews">{d.map((r: Row) => <article key={r.id}><header><Stars value={r.overall} /><b>{L(r, 'title')}</b><time className="muted">{date(r.created_at)}</time></header><p>{r.body}</p><p className="scores">{['price', 'quality', 'kindness', 'punctual', 'clean'].map((k) => <span key={k}>{t('rv.' + k)} <b>{r[k]}</b></span>)}</p>{r.reply ? <blockquote>{r.reply}</blockquote> : <Form submit={t('review.reply')} fields={[{ k: 'reply', label: t('review.reply'), type: 'area', req: true }]} onSubmit={async (v) => { await api('POST', `/partner/reviews/${r.id}/reply`, v); toast(t('ok.sent')); q.reload() }} />}</article>)}</div>}</Load></>
}
function SettingsView() {
  const { t, toast, refresh } = useApp()
  const q = useApi('/partner/shop')
  return <><H title={t('pn.settings')} /><Load q={q}>{(d) => <Edit key={d.shop.id} d={d} done={() => { toast(t('ok.saved')); q.reload(); refresh() }} />}</Load></>
}
function Edit({ d, done }: { d: Row; done: () => void }) {
  const { t, toast } = useApp()
  const s = d.shop
  const [at, setAt] = useState({ lat: s.lat, lng: s.lng })
  const [hours, setHours] = useState<Row>(s.hours)
  const { run } = useAction()
  const ops: F[] = [{ k: 'auto_confirm', label: t('shop.auto_confirm'), type: 'check', hint: t('shop.auto_hint') }, { k: 'slot_minutes', label: t('shop.slot_minutes'), type: 'int', min: 15, max: 240, req: true, half: true }, { k: 'slot_capacity', label: t('shop.slot_capacity'), type: 'int', min: 1, max: 50, req: true, half: true }, { k: 'closed_dates', label: t('shop.closed_dates'), type: 'tags', hint: '2027-02-05, 2027-02-06' }]
  const profile = useProfileFields(false)
  if (s.member_role !== 'owner') return <p className="state">{t('err.forbidden')}</p>
  return <><Form submit={t('save')} init={{ ...s, photos: [] }} fields={[...ops, ...profile]} onSubmit={async (v) => { await api('PUT', '/partner/shop', { ...v, ...at, hours }); done() }}>{() => <>
    <div className="field"><span className="label">{t('f.hours')}</span>{[1, 2, 3, 4, 5, 6, 0].map((x) => <div key={x} className="hour"><label className="check"><input type="checkbox" checked={!!hours[x]} onChange={(e) => { const h = { ...hours }; if (e.target.checked) h[x] = ['08:00', '18:00']; else delete h[x]; setHours(h) }} /><span>{t('day.' + x)}</span></label>{hours[x] ? <><input type="time" required aria-label={t('open')} value={hours[x][0]} onChange={(e) => setHours({ ...hours, [x]: [e.target.value, hours[x][1]] })} /><input type="time" required aria-label={t('close_time')} value={hours[x][1]} onChange={(e) => setHours({ ...hours, [x]: [hours[x][0], e.target.value] })} /></> : <span className="muted">{t('closed_day')}</span>}</div>)}</div><Pin at={at} setAt={setAt} /><p className="note">{t('shop.review_note')}</p></>}</Form>
    <h2>{t('shop.photos')}</h2><Files list={d.photos} />
    <h2>{t('shop.staff')}</h2><p className="muted">{t('shop.staff_how')}</p><div className="rows">{d.staff.map((u: Row) => <div key={u.id} className="job"><span className="grow">{u.name}</span><span>{t('member.' + u.role)}</span>{u.role === 'staff' && <button type="button" className="link" onClick={() => confirm(t('shop.staff_remove')) && run(() => api('DELETE', `/partner/staff/${u.id}`), t('ok.saved')).then(done)}>{t('remove')}</button>}</div>)}</div><Form submit={t('shop.staff_add')} fields={[{ k: 'phone', label: t('f.phone'), type: 'tel', req: true }]} onSubmit={async (v) => { await api('POST', '/partner/staff', v); toast(t('ok.saved')); done() }} /></>
}
function Alerts() {
  const { t, refresh } = useApp()
  const q = useApi<Row[]>('/notifications')
  useEffect(() => { if (q.data?.some((n) => !n.read_at)) api('POST', '/notifications/read').then(refresh).catch(() => {}) }, [q.data, refresh])
  return <><H title={t('notifications')} /><Load q={q} empty={<p>{t('empty.notifications')}</p>}>{(d) => <div className="rows">{d.map((n: Row) => n.link ? <Link key={n.id} to={n.link}><Notifications items={[n]} /></Link> : <Notifications key={n.id} items={[n]} />)}</div>}</Load></>
}
function Shell() {
  const { t, me, shop, unread, refresh } = useApp()
  const { run } = useAction()
  const loc = useLocation()
  const full = useApi(shop && shop.status !== 'approved' ? '/partner/shop' : null)
  useEffect(() => { scrollTo(0, 0) }, [loc.pathname])
  const out = <button type="button" onClick={() => run(async () => { await api('POST', '/auth/logout'); await refresh() })}><LogOut size={20} aria-hidden /><span>{t('logout')}</span></button>
  const plain = (c: React.ReactNode) => <div className="gate"><header><span className="logo">MOBIRO<span>Care Partner</span></span><Lang /></header>{c}</div>
  if (!me) return plain(<div className="panel narrow"><h1>{t('partner.login')}</h1><p className="lead">{t('partner.why')}</p><Login legal="/legal" /></div>)
  if (['admin', 'super_admin', 'inspector'].includes(me.role)) return plain(<div className="panel narrow"><p>{t('partner.not_partner')}</p><nav className="inline">{out}</nav></div>)
  if (!shop) return plain(<><Apply /><nav className="inline">{out}</nav></>)
  if (shop.status !== 'approved') return plain(<div className="panel"><Status s={shop.status} ns="ss" /><h1>{shop.name}</h1><p className="lead">{t('ss.' + shop.status + '_note')}</p><Load q={full}>{(d) => <>{d.shop.review_note && <blockquote>{d.shop.review_note}</blockquote>}{['needs_info', 'rejected'].includes(shop.status) && shop.role === 'owner' && <Apply prev={d.shop} />}</>}</Load><nav className="inline">{out}</nav></div>)
  const own = shop.role === 'owner'
  const nav = [['/', House, 'nav.home'], ['/bookings', CalendarDays, 'pn.bookings'], ['/requests', Gavel, 'pn.requests'], ['/products', Package, 'pn.products'], ...(own ? [['/settlement', Wallet, 'pn.settlement']] : []), ['/customers', Users, 'pn.customers'], ['/reviews', Star, 'reviews'], ...(own ? [['/settings', Settings, 'pn.settings']] : [])] as [string, typeof House, string][]
  return <div className="desk"><aside><span className="logo">MOBIRO<span>Care Partner</span></span><nav aria-label="Menu">{nav.map(([to, I, k]) => <NavLink key={to} to={to} end={to === '/'}><I size={20} aria-hidden /><span>{t(k)}</span></NavLink>)}</nav><div className="side"><NavLink to="/notifications"><Bell size={20} aria-hidden /><span>{t('notifications')}{unread > 0 && ` (${unread})`}</span></NavLink><Lang />{out}</div></aside><main><Routes><Route path="/" element={<Home />} /><Route path="/bookings" element={<Bookings />} /><Route path="/bookings/:id" element={<BookingView />} /><Route path="/requests" element={<Requests />} /><Route path="/requests/:id" element={<RequestView />} /><Route path="/products" element={<Products />} /><Route path="/settlement" element={<Settlement />} /><Route path="/customers" element={<Customers />} /><Route path="/reviews" element={<Reviews />} /><Route path="/settings" element={<SettingsView />} /><Route path="/notifications" element={<Alerts />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></main></div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><BrowserRouter basename="/partner"><Shell /></BrowserRouter></AppProvider></StrictMode>)
