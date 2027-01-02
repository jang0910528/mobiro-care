import { Pencil } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, isoDay, newKey, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Load, Plate, Sheet } from '../ui.tsx'
import { ProductPrice } from './Home.tsx'
import { Page } from '../shell.tsx'

/** 예약과 견적에 쓸 차량. 차량 관리는 기존 MOBIRO의 내 차고가 맡고, 여기서는 정비소에 전달할 정보만 받는다. */
export function VehiclePick({ cars, value, onChange, reload }: { cars: Row[]; value?: string; onChange: (id?: string) => void; reload: () => void }) {
  const { t, toast } = useApp()
  const [edit, setEdit] = useState<Row | null>(null)
  const { busy, run } = useAction()
  const done = (id?: string) => { setEdit(null); onChange(id); reload(); toast(t('ok.saved')) }
  return <>
    {cars.length > 0 && <div className="carpick" role="radiogroup" aria-label={t('choose_vehicle')}>{cars.map((v) => <div key={v.id}><label><input type="radio" name="car" checked={value === v.id} onChange={() => onChange(v.id)} /><Plate>{v.plate}</Plate><span>{v.make} {v.model}<small className="muted">{v.year}</small></span></label><button type="button" className="icon" aria-label={`${t('edit')} ${v.plate}`} onClick={() => setEdit(v)}><Pencil size={18} /></button></div>)}</div>}
    {!cars.length && <p className="muted">{t('vehicle.why')}</p>}
    <Btn kind={cars.length ? 'line small' : ''} onClick={() => setEdit({})}>{t('add_vehicle')}</Btn>
    {edit && <Sheet title={t(edit.id ? 'edit' : 'add_vehicle')} onClose={() => setEdit(null)}><Form submit={t('save')} init={edit.id ? edit : { reminders: true, fuel: 'gasoline' }} fields={[
      { k: 'plate', label: t('f.plate'), req: true, hint: '51K-123.45' }, { k: 'make', label: t('f.make'), req: true, half: true, hint: 'Toyota, Hyundai, VinFast' }, { k: 'model', label: t('f.model'), req: true, half: true, hint: 'Vios, Accent, VF 5' },
      { k: 'year', label: t('f.year'), type: 'int', req: true, min: 1970, max: new Date().getFullYear() + 1, half: true }, { k: 'mileage', label: t('f.mileage'), type: 'int', req: true, half: true },
      { k: 'fuel', label: t('f.fuel'), type: 'select', req: true, opts: ['gasoline', 'diesel', 'hybrid', 'ev', 'lpg'].map((x) => [x, t('fuel.' + x)]) }, { k: 'reminders', label: t('f.reminders'), type: 'check', hint: t('reminders_hint') },
    ]} onSubmit={async (x) => { const v = await api(edit.id ? 'PUT' : 'POST', '/vehicles' + (edit.id ? '/' + edit.id : ''), { ...edit, ...x }); done(v.id) }} />
      {edit.id && <Btn kind="line" className="wide" busy={busy} onClick={() => confirm(t('vehicle.delete_ask')) && run(async () => { await api('DELETE', `/vehicles/${edit.id}`); done() })}>{t('vehicle.delete')}</Btn>}</Sheet>}
  </>
}
export function SlotPick({ shop, product, from = isoDay(), date, time, onChange }: { shop: string; product?: string; from?: string; date: string; time: string; onChange: (date: string, time: string) => void }) {
  const { t } = useApp()
  const q = useApi(`/shops/${shop}/slots?date=${date}${product ? `&product=${product}` : ''}`)
  const start = from > isoDay() ? from : isoDay()
  const days = Array.from({ length: 21 }, (_, i) => new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10))
  return <>
    <div className="days" role="group" aria-label={t('choose_date')}>{days.map((d) => <button type="button" key={d} aria-pressed={d === date} onClick={() => onChange(d, '')}><small>{t('day.' + new Date(d).getUTCDay())}</small><b>{Number(d.slice(8))}</b><small>{t('month_short', { n: Number(d.slice(5, 7)) })}</small></button>)}</div>
    <Load q={q}>{(d) => d.slots.length ? <div className="slots" role="group" aria-label={t('choose_time')}>{d.slots.map((s: Row) => <button type="button" key={s.time} disabled={!s.left} aria-pressed={s.time === time} onClick={() => onChange(date, s.time)}>{s.time}</button>)}</div> : <p className="state">{t('empty.slots')}</p>}</Load>
  </>
}
export function Book() {
  const { shop, product } = useParams()
  const { t, L, money } = useApp()
  const q = useApi(`/shops/${shop}`)
  const cars = useApi<Row[]>('/vehicles')
  const [car, setCar] = useState<string>()
  const [opts, setOpts] = useState<number[]>([])
  const [when, setWhen] = useState({ date: isoDay(), time: '' })
  const [notes, setNotes] = useState('')
  const key = useRef(newKey())
  const nav = useNavigate()
  const { busy, run } = useAction()
  const carId = car ?? cars.data?.[0]?.id
  return <Page title={t('book.title')}><Load q={q}>{(d) => {
    const p = d.products.find((x: Row) => x.id === product)
    if (!p) return <p className="state">{t('err.product_unavailable')}</p>
    const total = opts.reduce((a, i) => a + p.options[i].price, p.sale_price)
    const go = () => run(async () => {
      const r = await api('POST', '/bookings', { product_id: p.id, vehicle_id: carId, options: opts, ...when, notes, expected_total: total, key: key.current })
      nav(`/bookings/${r.id}`, { replace: true })
    }).then((ok) => { if (!ok) q.reload() })
    return <>
      <section className="bookhead"><h2>{L(p, 'name')}</h2><p className="muted">{d.shop.name}, {d.shop.address}</p><ProductPrice p={p} /></section>
      <section><h2>{t('choose_vehicle')}</h2><Load q={cars}>{(cs) => <VehiclePick cars={cs} value={carId} onChange={setCar} reload={cars.reload} />}</Load></section>
      {p.options.length > 0 && <section><h2>{t('f.options')}</h2>{p.options.map((o: Row, i: number) => <label key={i} className="check row"><input type="checkbox" checked={opts.includes(i)} onChange={(e) => setOpts(e.target.checked ? [...opts, i] : opts.filter((x) => x !== i))} /><span>{L(o, 'name')}</span><b>+{money(o.price)}</b></label>)}</section>}
      <section><h2>{t('choose_time')}</h2><SlotPick shop={shop!} product={p.id} {...when} onChange={(date, time) => setWhen({ date, time })} /></section>
      <section><div className="field"><label htmlFor="n">{t('f.notes')}</label><textarea id="n" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <p className="note">{t(p.price_type === 'fixed' ? 'book.fixed_note' : 'book.estimate_note')} {t('book.pay_note')}</p></section>
      <div className="dock"><div className="sum"><small>{t(p.price_type === 'fixed' ? 'total_fixed' : 'total_estimate')}</small><b>{money(total)}</b></div><Btn busy={busy} disabled={!carId || !when.time} onClick={go}>{t(when.time ? 'book.submit' : 'choose_time')}</Btn></div>
    </>
  }}</Load></Page>
}
