import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, isoDay, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, CatIcon, Form, Load, Photo, Plate, Sheet } from '../ui.tsx'
import { Page } from './main.tsx'

/** 주행거리 눈금자: 지난 정비 지점에서 다음 교체 지점까지 지금 어디쯤인지 보여준다 */
export function Gauge({ car }: { car: Row }) {
  const { t, L, cat, date } = useApp()
  const n = car.next.filter((x: Row) => x.next_km).sort((a: Row, b: Row) => a.next_km - b.next_km)[0]
  const odo = <span className="odo" aria-label={`${car.mileage} km`}>{String(car.mileage).padStart(6, '0').split('').map((d, i) => <i key={i} aria-hidden>{d}</i>)}<small>km</small></span>
  if (!n) {
    const d = car.next.find((x: Row) => x.next_date)
    return <div className="gauge">{odo}<p>{d ? t('gauge.date', { service: L(cat(d.category_id), 'name'), date: date(d.next_date) }) : <Link to={`/garage/${car.id}?add=1`}>{t('gauge.none')}</Link>}</p></div>
  }
  const span = n.next_km - n.last_mileage
  const at = Math.min(1.06, Math.max(0, (car.mileage - n.last_mileage) / span))
  const left = n.next_km - car.mileage
  const x = (f: number) => 8 + f * 284
  return <div className="gauge">{odo}
    <svg viewBox="0 0 320 34" aria-hidden>{Array.from({ length: 41 }, (_, i) => <line key={i} x1={x(i / 40)} x2={x(i / 40)} y1={30} y2={i % 10 ? 22 : 14} className={i / 40 <= at ? 'past' : ''} />)}<path d={`M${x(1)} 30V6h16l-4 5 4 5h-16`} className="flag" /><path d={`M${x(at) - 6} 2h12l-6 9z`} className="needle" /></svg>
    <p className={left <= 0 ? 'over' : ''}><b>{L(cat(n.category_id), 'name')}</b> {left > 0 ? t('gauge.left', { n: left.toLocaleString('vi-VN') }) : t('gauge.over', { n: (-left).toLocaleString('vi-VN') })} <Link to={`/gara?category=${n.category_id}`}>{t('book')}</Link></p></div>
}
export function Garage() {
  const { t } = useApp()
  const q = useApi<Row[]>('/vehicles')
  return <Page title={t('nav.garage')} back={false} action={<Link className="icon" to="/garage/new" aria-label={t('add_vehicle')}><Plus /></Link>}>
    <Load q={q} empty={<><p>{t('empty.vehicles')}</p><Link className="btn" to="/garage/new">{t('add_vehicle')}</Link></>}>{(d) => <div className="cars">{d.map((v: Row) => <article key={v.id} className="carcard"><Link to={`/garage/${v.id}`}><Plate big>{v.plate}</Plate><span><b>{v.make} {v.model}</b><small>{v.year}{v.is_primary && `, ${t('primary')}`}</small></span></Link><Gauge car={v} /></article>)}</div>}</Load>
  </Page>
}
const Due = ({ d }: { d: string | null }) => {
  const { t, date } = useApp()
  if (!d) return <span className="muted">{t('not_set')}</span>
  const n = Math.ceil((Date.parse(d) - Date.parse(isoDay())) / 864e5)
  return <>{date(d)} <span className={n < 0 ? 'bad-text' : n <= 30 ? 'warn-text' : 'muted'}>{n < 0 ? t('expired') : t('days_left', { n })}</span></>
}
export function Vehicle() {
  const { id } = useParams()
  const { t, L, date, money, cat, boot, toast } = useApp()
  const [sp] = useSearchParams()
  const cars = useApi<Row[]>('/vehicles')
  const rec = useApi(`/vehicles/${id}/records`)
  const [add, setAdd] = useState(!!sp.get('add'))
  const { busy, run } = useAction()
  const nav = useNavigate()
  const v = cars.data?.find((x) => x.id === id)
  if (cars.data && !v) return <Page title={t('nav.garage')}><p className="state">{t('err.vehicle_not_found')}</p></Page>
  return <Page title={v ? `${v.make} ${v.model}` : t('nav.garage')} action={<Link className="icon" to={`/garage/${id}/edit`} aria-label={t('edit')}><Pencil size={20} /></Link>}>
    <Load q={cars}>{() => <>
      <section className="navy"><Plate big>{v!.plate}</Plate><Gauge car={v!} />{v!.photo && <Photo id={v!.photo} className="wide" alt={v!.plate} />}</section>
      {v!.next.length > 0 && <section><h2>{t('garage.next')}</h2><div className="rows">{v!.next.map((n: Row) => <Link key={n.category_id} to={`/gara?category=${n.category_id}`} className="nextrow"><CatIcon name={cat(n.category_id)?.icon} /><span className="grow"><b>{L(cat(n.category_id), 'name')}</b><span className="muted">{t('garage.last', { date: date(n.last_date) })}</span></span><span className="end">{n.next_km && <b>{n.next_km.toLocaleString('vi-VN')} km</b>}{n.next_date && <small>{date(n.next_date)}</small>}</span></Link>)}</div></section>}
      <section><h2>{t('garage.dates')}</h2><dl className="info"><dt>{t('f.insurance_expiry')}</dt><dd><Due d={v!.insurance_expiry} /></dd><dt>{t('f.inspection_expiry')}</dt><dd><Due d={v!.inspection_expiry} /></dd><dt>{t('f.reminders')}</dt><dd>{t(v!.reminders ? 'on' : 'off')}</dd><dt>{t('f.fuel')}</dt><dd>{t('fuel.' + v!.fuel)}</dd>{v!.vin && <><dt>VIN</dt><dd>{v!.vin}</dd></>}</dl></section>
    </>}</Load>
    <section><div className="split"><h2>{t('garage.records')}</h2><Btn kind="line small" onClick={() => setAdd(true)}>{t('garage.add_record')}</Btn></div><Load q={rec}>{(d) => d.records.length ? <><p>{t('garage.total')} <b>{money(d.total)}</b></p><table className="ledger"><tbody>{d.records.map((r: Row) => <tr key={r.id}><th>{L(cat(r.category_id), 'name') || t('other')}<small>{date(r.date)}, {r.mileage.toLocaleString('vi-VN')} km{r.shop_name && `, ${r.shop_name}`}</small></th><td>{money(r.cost)}{r.booking_id && <Link className="link small" to={`/bookings/${r.booking_id}`}>{t('view')}</Link>}</td></tr>)}</tbody></table></> : <p className="state">{t('empty.records')}</p>}</Load></section>
    <section className="foot">{v && !v.is_primary && <Btn kind="line" busy={busy} onClick={() => run(() => api('POST', `/vehicles/${id}/primary`), t('ok.saved')).then(cars.reload)}>{t('make_primary')}</Btn>}<button type="button" className="link bad-text" onClick={() => confirm(t('garage.delete_ask')) && run(async () => { await api('DELETE', `/vehicles/${id}`); nav('/garage', { replace: true }) })}>{t('garage.delete')}</button></section>
    {add && v && <Sheet title={t('garage.add_record')} onClose={() => setAdd(false)}><Form submit={t('save')} init={{ date: isoDay(), mileage: v.mileage, category_id: 1 }} fields={[{ k: 'category_id', label: t('f.category'), type: 'select', req: true, opts: boot.categories.map((c: Row) => [c.id, L(c, 'name')]) }, { k: 'date', label: t('f.date'), type: 'date', req: true, max: isoDay(), half: true }, { k: 'mileage', label: t('f.mileage'), type: 'int', req: true, half: true }, { k: 'cost', label: t('f.cost'), type: 'money' }, { k: 'shop_name', label: t('f.shop_name') }, { k: 'note', label: t('f.notes') }]}
      onSubmit={async (x) => { await api('POST', `/vehicles/${id}/records`, { ...x, cost: x.cost ?? 0 }); setAdd(false); toast(t('ok.saved')); cars.reload(); rec.reload() }} /></Sheet>}
  </Page>
}
export function VehicleEdit() {
  const { id } = useParams()
  const { t, toast } = useApp()
  const cars = useApi<Row[]>(id ? '/vehicles' : null)
  const nav = useNavigate()
  const v = cars.data?.find((x) => x.id === id)
  return <Page title={t(id ? 'edit' : 'add_vehicle')}><div className="pad">{id && !v ? <Load q={cars}>{() => <p>{t('err.vehicle_not_found')}</p>}</Load> : <Form submit={t('save')} init={v ?? { reminders: true, fuel: 'gasoline' }} fields={[
    { k: 'plate', label: t('f.plate'), req: true, hint: '51K-123.45' }, { k: 'make', label: t('f.make'), req: true, half: true, hint: 'Toyota, Hyundai, VinFast' }, { k: 'model', label: t('f.model'), req: true, half: true }, { k: 'year', label: t('f.year'), type: 'int', req: true, min: 1970, max: new Date().getFullYear() + 1, half: true }, { k: 'trim', label: t('f.trim'), half: true },
    { k: 'fuel', label: t('f.fuel'), type: 'select', req: true, half: true, opts: ['gasoline', 'diesel', 'hybrid', 'ev', 'lpg'].map((x) => [x, t('fuel.' + x)]) }, { k: 'mileage', label: t('f.mileage'), type: 'int', req: true, half: true }, { k: 'photo', label: t('f.photo'), type: 'photo', kind: 'vehicle' },
    { k: 'insurance_expiry', label: t('f.insurance_expiry'), type: 'date', half: true }, { k: 'inspection_expiry', label: t('f.inspection_expiry'), type: 'date', half: true }, { k: 'purchase_date', label: t('f.purchase_date'), type: 'date', half: true }, { k: 'last_service_date', label: t('f.last_service_date'), type: 'date', half: true }, { k: 'vin', label: t('f.vin') }, { k: 'reminders', label: t('f.reminders'), type: 'check', hint: t('reminders_hint') },
  ]} onSubmit={async (x) => { await api(id ? 'PUT' : 'POST', '/vehicles' + (id ? '/' + id : ''), x); toast(t('ok.saved')); nav(-1) }} />}</div></Page>
}
