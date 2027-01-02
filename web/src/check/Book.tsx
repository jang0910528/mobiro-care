import { ArrowRight, CalendarCheck, CarFront, ChevronLeft, ChevronRight, Info, Link2, MapPin } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { api, ApiError, isoDay, newKey, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { LOCALE } from '../../../shared/lang.ts'
import { Page } from '../shell.tsx'
import { SignIn } from './SignIn.tsx'
import { Agree, Btn, Load, Login } from '../ui.tsx'
import { Face } from './Experts.tsx'
import { ClassPrice, Cost, ModelSelect, RefundRules, useCatalog } from './Home.tsx'
import { ModePick } from './Mode.tsx'
import { RegionField } from './Where.tsx'
import { dropTrip, readTrip, saveTrip, tripQuery } from './trip.ts'
import { CHECK_HOURS, carTitle } from '../../../shared/check.ts'
import { booked } from './showroom/visits.ts'

export function Breakdown({ inspection, regular, contract, travel, total }: { regular?: number | null; inspection: number; contract: number; travel: number; total: number }) {
  const { t, money } = useApp()
  return <table className="tariff breakdown"><tbody><tr><th scope="row">{t('ck.inspection_fee')}</th><td><Cost price={inspection} regular={regular} /></td></tr>{contract > 0 && <tr><th scope="row">{t('ck.contract')}</th><td>{money(contract)}</td></tr>}<tr><th scope="row">{t('ck.travel_fee')}</th><td>{travel ? money(travel) : t('ck.free')}</td></tr><tr className="grand"><th scope="row">{t('ck.total')}</th><td>{money(total)}</td></tr></tbody></table>
}
/** 60일 안의 날을 고르는 달력. 빈 시간이 없는 날은 고를 수 없다 */
function Month({ days, value, onPick }: { days: string[]; value: string; onPick: (d: string) => void }) {
  const { t, lang, date } = useApp()
  const first = isoDay().slice(0, 7), last = isoDay(60).slice(0, 7)
  const [m, setM] = useState((value || days[0] || first).slice(0, 7))
  const at = (n: number) => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7) }
  // 한국은 일요일, 베트남은 월요일부터
  const from = lang === 'ko' ? 0 : 1, lead = (new Date(m + '-01').getUTCDay() - from + 7) % 7
  const count = new Date(Date.parse(at(1) + '-01') - 864e5).getUTCDate(), today = isoDay()
  return <div className="bcal">
    <header><button type="button" className="icon" aria-label={t('ck.month_prev')} disabled={m <= first} onClick={() => setM(at(-1))}><ChevronLeft size={22} aria-hidden /></button>
      <b aria-live="polite">{new Intl.DateTimeFormat(LOCALE[lang], { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(m + '-01'))}</b>
      <button type="button" className="icon" aria-label={t('ck.month_next')} disabled={m >= last} onClick={() => setM(at(1))}><ChevronRight size={22} aria-hidden /></button></header>
    <div className="week" aria-hidden>{Array.from({ length: 7 }, (_, i) => (i + from) % 7).map((w) => <span key={w} className={w === 0 ? 'sun' : undefined}>{t(`day.${w}`)}</span>)}</div>
    <div className="dates" role="group" aria-label={t('choose_date')}>{Array.from({ length: count }, (_, i) => {
      const d = `${m}-${String(i + 1).padStart(2, '0')}`
      return <button type="button" key={d} style={i ? undefined : { gridColumnStart: lead + 1 }} disabled={!days.includes(d)} aria-pressed={d === value} aria-label={date(d, { long: true })} className={d === today ? 'today' : undefined} onClick={() => onPick(d)}>{i + 1}</button>
    })}</div>
    <p className="small muted">{t('ck.cal_note')}</p>
  </div>
}
function Slots({ id, date: want, time, onChange }: { id: string; date: string; time: string; onChange: (d: string, t: string) => void }) {
  const { t, date: show } = useApp()
  const days = useApi<{ days: string[] }>(`/check/experts/${id}/days`)
  const times = useRef<HTMLDivElement>(null)
  // 그사이 예약이 찬 날에 골라 둔 시간은 비운다
  useEffect(() => { if (time && days.data && !days.data.days.includes(want)) onChange('', '') }, [days.data]) // eslint-disable-line
  // 고른 날이 없거나 이 전문가가 볼 수 없는 날이면 가장 빠른 날을 먼저 보여 준다
  const list0 = days.data?.days ?? [], day = list0.includes(want) ? want : list0[0] ?? ''
  const q = useApi(day ? `/check/experts/${id}/slots?date=${day}` : null)
  return <Load q={days}>{({ days: list }) => !list.length ? <p className="state">{t('ck.no_days')}</p> : <>
    <Month days={list} value={day} onPick={(d) => { onChange(d, ''); times.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }} />
    <div className="times" ref={times}><h3>{show(day, { long: true })}</h3>
      <Load q={q}>{(d) => d.slots.some((s: Row) => s.free) ? <>{([['ck.am', d.slots.filter((s: Row) => s.time < '12')], ['ck.pm', d.slots.filter((s: Row) => s.time >= '12')]] as [string, Row[]][]).filter(([, l]) => l.length).map(([k, l]) => <div key={k}><h4>{t(k)}</h4><div className="slots" role="group" aria-label={t(k)}>{l.map((s) => <button type="button" key={s.time} disabled={!s.free} aria-pressed={day === want && s.time === time} onClick={() => onChange(day, s.time)}>{s.time}</button>)}</div></div>)}
        {time && day === want && <p className="chosen-time" role="status"><CalendarCheck size={20} aria-hidden /><span>{show(day, { long: true })} <b>{time}~{String(Number(time.slice(0, 2)) + CHECK_HOURS).padStart(2, '0')}{time.slice(2)}</b></span></p>}</> : <p className="state">{t('ck.no_slots')}</p>}</Load></div>
  </>}</Load>
}
/** 판매 글 주소. 복사해 둔 주소를 버튼으로 붙여 넣는다. 읽기를 막은 기기에서는 칸을 길게 눌러 넣는다 */
function Listing({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t, toast } = useApp(), box = useRef<HTMLInputElement>(null)
  const paste = async () => {
    const s = await navigator.clipboard?.readText?.().catch(() => null)
    if (s == null) { box.current?.focus(); return toast(t('ck.paste_self')) }
    const url = s.match(/https?:\/\/\S+/)?.[0]
    if (url) onChange(url); else toast(t('ck.paste_none'), true)
  }
  return <div className="field"><label htmlFor="listing">{t('ck.listing')}{' '}<span className="opt">{t('ck.optional')}</span></label><div className="linkbox"><Link2 size={22} strokeWidth={1.8} aria-hidden /><input id="listing" ref={box} name="listing_url" type="url" placeholder="https://" aria-describedby="listing_hint" value={value} onChange={(e) => onChange(e.target.value)} /><button type="button" onClick={paste}>{t('ck.paste')}</button></div><small id="listing_hint">{t('ck.listing_hint')}</small></div>
}
const STEPS = ['vehicle', 'place', 'time', 'confirm'] as const
const GO = ['ck.go_place', 'ck.go_time', 'ck.go_confirm', 'ck.request'] as const
export function Book() {
  const { expert: id } = useParams()
  const [sp, setSp] = useSearchParams()
  const { t, L, money, date, boot, me } = useApp()
  const nav = useNavigate()
  const { busy, run } = useAction()
  // 뒤로 가거나, 로그인하고 돌아오거나, 다른 전문가를 골라도 입력이 남는다. 시간만 전문가마다 다시 고른다
  const [v, setV] = useState<Row>(() => { const was = readTrip(); return saveTrip({ ...Object.fromEntries(tripQuery(Object.fromEntries(sp))), expert: id, ...(was.expert === id && was.key ? {} : { time: '', key: newKey() }) }) })
  const set = (x: Row) => setV(saveTrip(x, true))
  // 앞 화면에서 고른 차와 지역은 다시 묻지 않고 보여 주기만 한다
  const [ask, setAsk] = useState({ car: !v.model, place: !v.region })
  const q = useApi(`/check/experts/${id}`), cat = useCatalog()
  const [bad, setBad] = useState(''), [agree, setAgree] = useState<Row>({})
  const ready = v.model && v.region && (!q.data || q.data.expert.regions?.some((r: Row) => String(r.region_id) === String(v.region))) && v.address && v.seller_agreed
  const want = Math.min(3, Math.max(0, Number(sp.get('step') ?? 1) - 1))
  const step = want >= 2 && !ready ? (v.model ? 1 : 0) : want === 3 && !v.time ? 2 : want
  const go = (n: number) => { const s = new URLSearchParams(sp); for (const k of ['model', 'region', 'date']) s.delete(k); s.set('step', String(n + 1)); setSp(s); scrollTo(0, 0) }
  const on = (k: string) => (e: React.ChangeEvent<any>) => set({ [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return <Page title={t('ck.book')}><Load q={q}>{({ expert: e }) => <Load q={cat}>{(c) => {
    const m = c.models.find((x: Row) => String(x.id) === String(v.model))
    const cls = c.classes.find((x: Row) => x.code === m?.class)
    const area = e.regions?.find((x: Row) => String(x.region_id) === String(v.region))
    const contract = v.contract && c.contractPrice != null ? c.contractPrice : 0
    const total = cls?.price != null && area ? cls.price + contract + area.travel_fee : null
    const refused = m && (e.excluded_classes.includes(m.class) || (m.ev && !e.ev)) ? 'ck.not_this_car' : m && cls.price == null ? 'ck.contact_only' : ''
    const day = v.date || isoDay(1)
    const submit = () => run(async () => {
      const r = await api('POST', '/check/bookings', { key: v.key, expert_id: id, model_id: m.id, listing_url: v.listing_url, region_id: area.region_id, address: v.address, seller_agreed: v.seller_agreed, mode: v.mode, contract: contract > 0, date: day, time: v.time, notes: v.notes, expected_total: total, agree: agree.booking || undefined })
        .catch((err) => {
          if (err instanceof ApiError && err.code === 'slot_unavailable') { set({ time: '' }); go(2) }
          if (err instanceof ApiError && err.code === 'price_changed') { cat.reload(); q.reload() }
          throw err
        })
      dropTrip(); booked()
      nav(`/bookings/${r.id}`, { replace: true })
    })
    const next = (ev: FormEvent) => {
      ev.preventDefault()
      setBad('')
      if (step === 0 && refused) return
      if (step === 2 && !v.time) return setBad(t('ck.time_needed'))
      if (step < 3) { if (step === 2) set({ date: day }); go(step + 1) } else submit()
    }
    if (!boot.check.open) return <p className="state">{t('ck.opening')}</p>
    return <><ol className="stepper">{STEPS.map((s, i) => <li key={s} className={i <= step ? 'on' : ''} aria-current={i === step ? 'step' : undefined}>{t(`ck.s_${s}`)}</li>)}</ol>
      <form onSubmit={next} id="book">
        {step === 0 && <><section className="bkflat"><ModePick value={v.mode} onChange={(mode) => set({ mode })} /></section><section className="bkflat"><h2>{t('ck.which_car')}</h2><div className="form">
          {m && !ask.car ? <><div className="kept"><CarFront size={22} aria-hidden /><b>{carTitle(m)}</b><button type="button" className="link" onClick={() => setAsk({ ...ask, car: true })}>{t('ck.change')}</button></div><ClassPrice m={m} c={cls} /></>
            : <div className="carpair"><ModelSelect classes={c.classes} models={c.models} value={String(v.model ?? '')} onChange={(model) => { setAsk({ ...ask, car: true }); set({ model }) }} required /></div>}
          <Listing value={v.listing_url} onChange={(listing_url) => set({ listing_url })} />
          <p className="note"><Info size={22} strokeWidth={1.8} aria-hidden /><span>{t('ck.car_later')}</span></p>
        </div>{refused && <p className="error" role="alert">{t(refused)}</p>}</section></>}
        {step === 1 && <><section><h2>{t('ck.where_car')}</h2><div className="form">
          {area && !ask.place ? <div className="kept"><MapPin size={22} aria-hidden /><b>{L(area, 'name')}</b><button type="button" className="link" onClick={() => setAsk({ ...ask, place: true })}>{t('ck.change')}</button></div>
            : <RegionField label={t('f.region')} required ask value={area ? String(v.region) : ''} ids={(e.regions ?? []).map((r: Row) => r.region_id)} onChange={(region) => { setAsk((o) => ({ ...o, place: true })); set({ region }) }} />}
          <label className="field">{t('f.address')}<input name="address" required minLength={5} maxLength={300} value={v.address} onChange={on('address')} /><small>{t('ck.address_hint')}</small></label>
          <label className="check"><input name="seller_agreed" type="checkbox" required checked={v.seller_agreed} onChange={on('seller_agreed')} /><span>{t('ck.seller_agreed')}<small>{t('ck.private_note')}</small></span></label>
        </div></section>{c.contractPrice != null && <section><h2>{t('ck.extra')}</h2><div className="choice">
          <label><input type="checkbox" name="contract" checked={v.contract} onChange={on('contract')} /><span><b>{t('ck.contract')}</b><small>{t('ck.contract_d')}</small></span><span className="cost">+{money(c.contractPrice)}</span></label>
        </div></section>}</>}
        {step === 2 && <section><h2>{t('ck.pick_time')}</h2><p className="muted">{t('ck.time_note')}</p><Slots id={id!} date={v.date ?? ''} time={v.time} onChange={(d, time) => { setBad(''); set({ date: d, time }) }} />
          <label className="field">{t('ck.ask')}<textarea name="notes" rows={3} maxLength={1000} placeholder={t('ck.ask_hint')} value={v.notes} onChange={on('notes')} /></label></section>}
        {step === 3 && m && area && <><section><h2>{t('ck.check_once')}</h2><dl className="info">
          {([['ck.expert', <span className="withface"><Face e={e} />{e.name}</span>], ['ck.s_vehicle', carTitle(m)], ['ck.s_time', `${date(day, { long: true })} ${v.time}`], ['ck.s_place', `${v.address}, ${L(area, 'name')}`], ['ck.modes', t(`ck.mode_${v.mode}`)]] as const).map(([k, x]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl>
          {total != null && <Breakdown inspection={cls.price} regular={cls.regular} contract={contract} travel={area.travel_fee} total={total} />}<p className="note">{t('ck.pay_later')}</p></section>
          <section><h2>{t('ck.refund_rules')}</h2><RefundRules /></section>
          <section><Agree docs={[{ k: 'booking', doc: 'booking', req: true, label: t('consent.s_booking') }]} v={agree} put={(o) => setAgree((x) => ({ ...x, ...o }))} /></section></>}
        {bad && <p className="error pad" role="alert">{bad}</p>}
      </form>
      {step === 3 && !me && <section><h2>{t('ck.login_to_book')}</h2><SignIn /></section>}
      <div className="dock">{total != null && <div className="sum"><small>{t('ck.total')}</small><Cost price={total} regular={cls.regular && cls.regular - cls.price + total} /></div>}<Btn type="submit" form="book" busy={busy} disabled={(step === 0 && !!refused) || (step === 3 && (!me || total == null))}>{t(GO[step])}{step < 3 && <ArrowRight size={20} aria-hidden />}</Btn></div></>
  }}</Load>}</Load></Page>
}
