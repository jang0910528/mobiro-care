import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { api, ApiError, isoDay, newKey, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Load, Login } from '../ui.tsx'
import { Face } from './Experts.tsx'
import { ModelSelect, RefundRules, RegionSelect, useCatalog } from './Home.tsx'
import { carTitle } from '../../../shared/check.ts'
const MapView = lazy(() => import('../Map.tsx'))

export function Breakdown({ inspection, contract, travel, total }: { inspection: number; contract: number; travel: number; total: number }) {
  const { t, money } = useApp()
  return <table className="tariff breakdown"><tbody><tr><th scope="row">{t('ck.inspection_fee')}</th><td>{money(inspection)}</td></tr>{contract > 0 && <tr><th scope="row">{t('ck.contract')}</th><td>{money(contract)}</td></tr>}<tr><th scope="row">{t('ck.travel_fee')}</th><td>{travel ? money(travel) : t('ck.free')}</td></tr><tr className="grand"><th scope="row">{t('ck.total')}</th><td>{money(total)}</td></tr></tbody></table>
}
function Slots({ id, date, time, onChange }: { id: string; date: string; time: string; onChange: (d: string, t: string) => void }) {
  const { t } = useApp()
  const q = useApi(`/check/experts/${id}/slots?date=${date}`)
  const days = Array.from({ length: 61 }, (_, i) => new Date(Date.parse(isoDay()) + i * 864e5).toISOString().slice(0, 10))
  const on = useRef<HTMLButtonElement>(null)
  useEffect(() => { on.current?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [])
  return <>
    <div className="days" role="group" aria-label={t('choose_date')}>{days.map((d) => <button type="button" key={d} ref={d === date ? on : undefined} aria-pressed={d === date} onClick={() => onChange(d, '')}><small>{t('day.' + new Date(d).getUTCDay())}</small><b>{Number(d.slice(8))}</b><small>{t('month_short', { n: Number(d.slice(5, 7)) })}</small></button>)}</div>
    <Load q={q}>{(d) => d.slots.some((s: Row) => s.free) ? <div className="slots" role="group" aria-label={t('ck.when')}>{d.slots.map((s: Row) => <button type="button" key={s.time} disabled={!s.free} aria-pressed={s.time === time} onClick={() => onChange(date, s.time)}>{s.time}</button>)}</div> : <p className="state">{t('ck.no_slots')}</p>}</Load>
  </>
}
const STEPS = ['vehicle', 'place', 'time', 'confirm'] as const
export function Book() {
  const { expert: id } = useParams()
  const [sp, setSp] = useSearchParams()
  const { t, L, money, date, boot, me } = useApp()
  const nav = useNavigate()
  const { busy, run } = useAction()
  const store = 'check-book:' + id
  // 뒤로 가거나 로그인하고 돌아와도 입력이 남는다
  const [v, setV] = useState<Row>(() => ({ year: '', fuel: 'gasoline', mileage: '', listing_url: '', address: '', lat: null, lng: null, seller_name: '', seller_phone: '', seller_agreed: false, mode: 'accompany', contract: false, time: '', notes: '', key: newKey(), ...JSON.parse(sessionStorage.getItem(store) ?? '{}'), ...Object.fromEntries((['model', 'region', 'date'] as const).map((k) => [k, sp.get(k)]).filter(([, x]) => x)) }))
  const set = (x: Row) => { setV((o) => { const n = { ...o, ...x }; sessionStorage.setItem(store, JSON.stringify(n)); return n }) }
  const q = useApi(`/check/experts/${id}`), cat = useCatalog()
  const [bad, setBad] = useState('')
  const ready = v.model && v.region && v.year && v.address && v.lat != null && v.seller_agreed
  const want = Math.min(3, Math.max(0, Number(sp.get('step') ?? 1) - 1))
  const step = want >= 2 && !ready ? (v.model && v.year ? 1 : 0) : want === 3 && !v.time ? 2 : want
  const go = (n: number) => { const s = new URLSearchParams(sp); for (const k of ['model', 'region', 'date']) s.delete(k); s.set('step', String(n + 1)); setSp(s); scrollTo(0, 0) }
  const on = (k: string) => (e: React.ChangeEvent<any>) => set({ [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return <Page title={t('ck.book')}><Load q={q}>{({ expert: e }) => <Load q={cat}>{(c) => {
    const m = c.models.find((x: Row) => String(x.id) === String(v.model))
    const cls = c.classes.find((x: Row) => x.code === m?.class)
    const area = e.regions?.find((x: Row) => String(x.region_id) === String(v.region))
    const center = boot.regions.find((x: Row) => x.id === area?.region_id)
    const contract = v.contract && c.contractPrice != null ? c.contractPrice : 0
    const total = cls?.price != null && area ? cls.price + contract + area.travel_fee : null
    const refused = m && (e.excluded_classes.includes(m.class) || (m.ev && !e.ev)) ? 'ck.not_this_car' : m && cls.price == null ? 'ck.contact_only' : ''
    const day = v.date || isoDay(1)
    const submit = () => run(async () => {
      const r = await api('POST', '/check/bookings', { key: v.key, expert_id: id, model_id: m.id, year: Number(v.year), fuel: m.ev ? 'ev' : v.fuel, mileage: v.mileage === '' ? null : Number(v.mileage), listing_url: v.listing_url, region_id: area.region_id, address: v.address, lat: v.lat, lng: v.lng, seller_name: v.seller_name, seller_phone: v.seller_phone, seller_agreed: v.seller_agreed, mode: v.mode, contract: contract > 0, date: day, time: v.time, notes: v.notes, expected_total: total })
        .catch((err) => {
          if (err instanceof ApiError && err.code === 'slot_unavailable') { set({ time: '' }); go(2) }
          if (err instanceof ApiError && err.code === 'price_changed') { cat.reload(); q.reload() }
          throw err
        })
      sessionStorage.removeItem(store)
      nav(`/bookings/${r.id}`, { replace: true })
    })
    const next = (ev: FormEvent) => {
      ev.preventDefault()
      setBad('')
      if (step === 0 && refused) return
      if (step === 1 && v.lat == null) return setBad(t('ck.pin_needed'))
      if (step === 2 && !v.time) return setBad(t('ck.time_needed'))
      if (step < 3) { if (step === 2) set({ date: day }); go(step + 1) } else submit()
    }
    if (!boot.check.open) return <p className="state">{t('ck.opening')}</p>
    return <><ol className="stepper">{STEPS.map((s, i) => <li key={s} className={i <= step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}>{t(`ck.s_${s}`)}</li>)}</ol>
      <form onSubmit={next} id="book">
        {step === 0 && <section><h2>{t('ck.which_car')}</h2><div className="form">
          <ModelSelect classes={c.classes} models={c.models} value={String(v.model ?? '')} onChange={(model) => set({ model })} required />
          <label className="field half">{t('f.year')}<input name="year" type="number" inputMode="numeric" min={1980} max={new Date().getFullYear() + 1} required value={v.year} onChange={on('year')} /></label>
          <label className="field half">{t('f.mileage')}<input name="mileage" type="number" inputMode="numeric" min={0} max={3000000} value={v.mileage} onChange={on('mileage')} /></label>
          {!m?.ev && <label className="field">{t('f.fuel')}<select name="fuel" value={v.fuel} onChange={on('fuel')}>{['gasoline', 'diesel', 'hybrid', 'lpg'].map((f) => <option key={f} value={f}>{t('fuel.' + f)}</option>)}</select></label>}
          <label className="field">{t('ck.listing')}<input name="listing_url" type="url" placeholder="https://" value={v.listing_url} onChange={on('listing_url')} /><small>{t('ck.listing_hint')}</small></label>
        </div>{refused && <p className="error" role="alert">{t(refused)}</p>}</section>}
        {step === 1 && <><section><h2>{t('ck.where_car')}</h2><div className="form">
          <label className="field">{t('f.region')}<RegionSelect required value={area ? String(v.region) : ''} ids={(e.regions ?? []).map((r: Row) => r.region_id)} onChange={(region) => set({ region, lat: null, lng: null })} /></label>
          <label className="field">{t('f.address')}<input name="address" required minLength={5} maxLength={300} value={v.address} onChange={on('address')} /></label>
          {center && <div className="field"><span className="label">{t('ck.pin')}</span><Suspense fallback={<div className="map" />}><MapView center={v.lat != null ? { lat: v.lat, lng: v.lng } : center} pins={v.lat != null ? [{ id: 'x', lat: v.lat, lng: v.lng, name: t('ck.car_here') }] : []} onSet={(lat, lng) => { setBad(''); set({ lat, lng }) }} /></Suspense></div>}
          <label className="field half">{t('ck.seller_name')}<input name="seller_name" maxLength={60} value={v.seller_name} onChange={on('seller_name')} /></label>
          <label className="field half">{t('ck.seller_phone')}<input name="seller_phone" type="tel" maxLength={20} value={v.seller_phone} onChange={on('seller_phone')} /></label>
          <label className="check"><input name="seller_agreed" type="checkbox" required checked={v.seller_agreed} onChange={on('seller_agreed')} /><span>{t('ck.seller_agreed')}<small>{t('ck.private_note')}</small></span></label>
        </div></section><section><h2>{t('ck.modes')}</h2><div className="choice">
          {(['accompany', 'proxy'] as const).map((k) => <label key={k}><input type="radio" name="mode" value={k} checked={v.mode === k} onChange={on('mode')} /><span><b>{t(`ck.mode_${k}`)}</b><small>{t(`ck.mode_${k}_d`)}</small></span></label>)}
          {c.contractPrice != null && <label><input type="checkbox" name="contract" checked={v.contract} onChange={on('contract')} /><span><b>{t('ck.contract')}</b><small>{t('ck.contract_d')}</small></span><span className="cost">+{money(c.contractPrice)}</span></label>}
        </div></section></>}
        {step === 2 && <section><h2>{t('ck.pick_time')}</h2><p className="muted">{t('ck.time_note')}</p><Slots id={id!} date={day} time={v.time} onChange={(d, time) => { setBad(''); set({ date: d, time }) }} />
          <label className="field">{t('ck.ask')}<textarea name="notes" rows={3} maxLength={1000} placeholder={t('ck.ask_hint')} value={v.notes} onChange={on('notes')} /></label></section>}
        {step === 3 && m && area && <><section><h2>{t('ck.check_once')}</h2><dl className="info">
          {([['ck.expert', <span className="withface"><Face e={e} />{e.name}</span>], ['ck.s_vehicle', `${carTitle(m)}, ${v.year}`], ['ck.s_time', `${date(day, { long: true })} ${v.time}`], ['ck.s_place', `${v.address}, ${L(area, 'name')}`], ['ck.modes', t(`ck.mode_${v.mode}`)]] as const).map(([k, x]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl>
          {total != null && <Breakdown inspection={cls.price} contract={contract} travel={area.travel_fee} total={total} />}<p className="note">{t('ck.pay_later')}</p></section>
          <section><h2>{t('ck.refund_rules')}</h2><RefundRules /></section></>}
        {bad && <p className="error pad" role="alert">{bad}</p>}
      </form>
      {step === 3 && !me && <section><h2>{t('ck.login_to_book')}</h2><Login legal="/legal" /></section>}
      <div className="dock">{total != null && <div className="sum"><small>{t('ck.total')}</small><b>{money(total)}</b></div>}<Btn type="submit" form="book" busy={busy} disabled={(step === 0 && !!refused) || (step === 3 && (!me || total == null))}>{t(step === 3 ? 'ck.request' : 'ck.next')}</Btn></div></>
  }}</Load>}</Load></Page>
}
