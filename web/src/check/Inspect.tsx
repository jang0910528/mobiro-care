import { CalendarDays, Camera, Check, ChevronRight, CircleHelp, ClipboardCheck, CloudOff, List, MessageCircle, Minus, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { ANSWERS, grade, itemsFor, MORE_PHOTOS, PHOTOS_PER_ITEM, sectionsFor, shotsFor, SHOTS, SKIPS, START_BEFORE, type Item } from '../../../shared/inspection.ts'
import { isPaint } from '../../../shared/paint.ts'
import { api, ApiError, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { say } from '../../../shared/lang.ts'
import { Page } from '../shell.tsx'
import { Btn, Form, Sheet, Stars } from '../ui.tsx'
import { MakeLogo } from './Brand.tsx'
import { ReviewPics } from './ReviewPics.tsx'
import { AddSheet, Camera as PhoneCamera, Take, Viewer } from './Camera.tsx'
import { GroupIcon } from './parts.tsx'
import guide from './parts/shots.webp'
import { useLeft } from './ProCard.tsx'
import { DisputeView, GradeMark, ReportView } from './Report.tsx'
import { COLORS, GEARS, PARTS, partsOf, type Part } from '../../../shared/showroom.ts'
import { badOf, field, fuelOf, keepApp, lackOf, localJobs, pendingOf, shotsOf, syncAll, type Field, type Job, type Shot, type View } from './store.ts'
import { carTitle } from '../../../shared/check.ts'

/** 앱이 열려 있는 동안 남은 전송을 이어 간다 */
export function useSync() {
  const { me } = useApp()
  useEffect(() => {
    if (!me) return
    const f = () => { if (document.visibilityState === 'visible') syncAll(me.id) }
    f()
    addEventListener('online', f)
    document.addEventListener('visibilitychange', f)
    return () => { removeEventListener('online', f); document.removeEventListener('visibilitychange', f) }
  }, [me])
}
function useField(id: string): { f: Field; v: View; tried: boolean; error: string } {
  const { me } = useApp()
  const f = field(id, me!.id)
  const v = useSyncExternalStore(f.subscribe, f.snapshot)
  const [s, set] = useState({ tried: false, error: '' })
  useEffect(() => {
    let live = true
    f.loaded.then(() => { if (live && f.view.job) set({ tried: true, error: '' }) })
    f.pull().then(() => live && set({ tried: true, error: '' }), (e) => live && set({ tried: true, error: e instanceof ApiError ? e.code : 'server_error' }))
    return () => { live = false }
  }, [f])
  return { f, v, ...s }
}
const car = (j: Job) => { const m = j.models.find((x) => x.id === j.info.model_id) ?? j.booking.vehicle; return [carTitle(m), j.info.year].filter(Boolean).join(' ') }

/** 저장과 전송 상태. 검수 화면 위에 항상 보인다 */
function SyncLine({ f, v }: { f: Field; v: View }) {
  const { t } = useApp()
  const n = v.job ? pendingOf(v.job) : 0, lost = v.job ? badOf(v.job) : 0
  const bad = v.net === 'offline' || v.net === 'login' || v.net === 'error'
  return <div className={'syncline' + (v.full || lost || (bad && n) ? ' warn' : '')} role="status">
    {v.full ? <><X size={16} aria-hidden /><span>{t('err.storage_full')}</span></>
      : !v.job?.started ? <><Check size={16} aria-hidden /><span>{t('ci.saved_phone')}</span></>
        : !n ? lost ? <><X size={16} aria-hidden /><span>{t('ci.photo_bad')}</span></> : <><Check size={16} aria-hidden /><span>{t('ci.sent_all')}</span></>
          : bad ? <><CloudOff size={16} aria-hidden /><span>{t('ci.unsent', { n })}{v.net === 'login' && ` ${t('ci.need_login')}`}{v.net === 'error' && v.error && ` ${t(v.error)}`}</span><button type="button" className="link" onClick={() => f.sync()}>{t('retry')}</button></>
            : <><RefreshCw size={16} aria-hidden /><span>{t('ci.sending', { n })}</span></>}
  </div>
}
const ICONS = { ok: Check, caution: TriangleAlert, defect: X, unknown: CircleHelp, na: Minus }
const RowIcon = ({ code }: { code: string }) => <span className="itile" aria-hidden>{code === 'car' ? <ClipboardCheck size={22} strokeWidth={1.7} /> : code === 'photos' ? <Camera size={22} strokeWidth={1.7} /> : code === 'opinion' ? <MessageCircle size={22} strokeWidth={1.7} /> : <GroupIcon code={code} size={22} />}</span>
/** 검수할 차. 시작 전 화면과 목록 맨 위에 보인다 */
function CarHead({ j }: { j: Job }) {
  const { date } = useApp()
  return <div className="icar"><span className="mpic"><MakeLogo make={(j.models.find((x) => x.id === j.info.model_id) ?? j.booking.vehicle).make} /></span><span><b>{car(j)}</b><span><CalendarDays size={17} strokeWidth={1.8} aria-hidden />{date(j.booking.slot_start, { time: true, long: true })}</span></span></div>
}
/** 리포트를 발행해야 하는 때와 남은 시간 */
function Due({ at }: { at: string }) {
  const { t, date } = useApp(), m = useLeft(at)
  return <div className="next idue"><b>{t('ci.due', { at: date(at, { time: true }) })}</b><span className={'duechip' + (m ? m <= 120 ? ' soon' : '' : ' over')}>{t(m ? 'ci.due_left' : 'ci.due_over', { h: Math.floor(m / 60), m: m % 60 })}</span></div>
}
/** 안내 그림에서 칸의 순서. scripts/car3d/README.md 참고 */
const DRAWN = ['front', 'cover', 'left', 'rear_left', 'rear', 'rear_right', 'right', 'front_right', 'seat_driver', 'seat_passenger', 'seat_rear', 'dash', 'engine', 'trunk', 'tire_fl', 'tire_fr', 'tire_rl', 'tire_rr', 'under']
const Guide = ({ shot }: { shot: string }) => { const n = DRAWN.indexOf(shot === 'seat_front' ? 'seat_driver' : shot); return n < 0 ? <span className="gpic none" aria-hidden>{shot === 'vin' ? 'VIN' : <Camera size={30} strokeWidth={1.5} />}</span> : <span className="gpic" aria-hidden style={{ backgroundImage: `url(${guide})`, backgroundPosition: `${(n % 5) * 25}% ${Math.floor(n / 5) * (100 / 3)}%` }} /> }
function useShoot(f: Field, item: string) {
  const { t, toast } = useApp(), [busy, setBusy] = useState(false)
  return { busy, add: async (files: Iterable<Blob> | null, instead?: string) => {
    const all = Array.from(files ?? []), room = instead ? 1 : Math.max(0, PHOTOS_PER_ITEM - shotsOf(f.view.job!, item).length)
    setBusy(true)
    try {
      for (const x of all.slice(0, room || 1)) await f.shoot(item, x, instead)
      if (all.length > room) toast(t('ci.cut', { n: room, max: PHOTOS_PER_ITEM }), true)
      return true
    } catch (e) { toast(t('err.' + (e instanceof ApiError ? e.code : 'server_error')), true); return false } finally { setBusy(false) }
  } }
}
function useShot(f: Field, s: Shot) { const [u, setU] = useState(''); useEffect(() => { let live = true; f.url(s).then((x) => live && setU(x)); return () => { live = false } }, [f, s]); return u }
/** 사진 한 장과 전송 상태. 누르면 크게 보인다 */
function Thumb({ f, s, label, onSee }: { f: Field; s: Shot; label: string; onSee: () => void }) {
  const { t } = useApp(), u = useShot(f, s), v = f.view, stuck = !s.sent && (s.bad || ['offline', 'login', 'error'].includes(v.net)), now = v.now === s.id
  return <span className={'thumb' + (s.bad ? ' failed' : '')}>{u ? <button type="button" className="see" aria-label={`${label} ${t('ci.zoom')}`} onClick={onSee}><img src={u} alt="" /></button> : <span />}
    {stuck ? <button type="button" className="again" onClick={() => f.resend(s.id)}><RefreshCw size={14} aria-hidden />{t('retry')}</button> : s.sent ? <span className="up ok" role="img" aria-label={t('ci.up_done')}><Check size={13} strokeWidth={3} aria-hidden /></span> : <span className="up">{now && <span className="spinner small" aria-hidden />}{t(now ? 'ci.up_now' : 'ci.up_wait')}</span>}
    <button type="button" className="gone" aria-label={t('remove')} onClick={() => f.drop(s.id)}><X size={16} /></button></span>
}
/** 한 곳의 사진: 찍은 것, 두 버튼, 카메라와 크게 보기. one이면 한 장을 쓴 뒤 카메라를 닫는다. empty는 사진이 없을 때의 그림이고 누르면 고르는 팝업이 나온다 */
function Shoot({ f, j, item, label, one, empty }: { f: Field; j: Job; item: string; label: string; one?: boolean; empty?: ReactNode }) {
  const { t } = useApp(), { busy, add } = useShoot(f, item), list = shotsOf(j, item), [big, setBig] = useState(''), [open, setOpen] = useState<'' | 'pick' | 'camera'>(''), [instead, setInstead] = useState<string>()
  const at = list.findIndex((s) => s.id === big), put = async (x: Iterable<Blob> | null) => { const ok = await add(x, instead); if (ok && instead) setBig(''); return ok }
  const start = (x: 'pick' | 'camera', swap?: string) => { setInstead(swap); setOpen(x) }
  return <>{!list.length && empty && <button type="button" className="tapguide" aria-label={`${label} ${t('ci.add')}`} onClick={() => start('pick')}>{empty}</button>}
    {list.length > 0 && <div className="files">{list.map((s) => <Thumb key={s.id} f={f} s={s} label={label} onSee={() => setBig(s.id)} />)}</div>}
    {list.length < PHOTOS_PER_ITEM && <Take label={label} busy={busy} add={(x) => add(x)} onCamera={() => start('camera')} />}{list.some((s) => s.bad) && <p className="error">{t('ci.photo_bad')}</p>}
    {at >= 0 && <Big f={f} s={list[at]!} label={label} n={at} all={list.length} onMove={(by) => setBig(list[at + by]!.id)} onSwap={() => start('pick', big)} onClose={() => setBig('')} />}
    {open === 'pick' && <AddSheet title={instead ? t('ci.swap') : label} one={!!instead} add={put} onCamera={() => start('camera', instead)} onClose={() => setOpen('')} />}
    {open === 'camera' && <PhoneCamera title={label} one={one || !!instead} has={list.length} max={PHOTOS_PER_ITEM} busy={busy} add={put} onClose={() => setOpen('')} />}</>
}
function Big({ f, s, ...p }: { f: Field; s: Shot; label: string; n: number; all: number; onMove: (by: number) => void; onSwap: () => void; onClose: () => void }) {
  return <Viewer {...p} title={p.label} url={useShot(f, s)} onDrop={() => { f.drop(s.id); p.onClose() }} />
}
/** 촬영할 한 곳: 찍기 전에는 안내 그림, 찍은 뒤에는 사진 */
function Slot({ f, j, shot, n, must }: { f: Field; j: Job; shot: string; n?: number; must: boolean }) {
  const { t } = useApp(), item = 'base:' + shot, taken = shotsOf(j, item).length > 0, why = !taken && j.info.skips?.[shot]
  const name = t(shot === 'engine' && fuelOf(j) === 'ev' ? 'cr.p_frunk' : `cr.p_${shot}`), done = must && !lackOf(j).base.includes(shot)
  return <div className={'icard' + (done ? ' full' : '')} data-shot={shot}><h3><span>{n != null && <i>{String(n).padStart(2, '0')}</i>}{name}</span>{done && !why && <Check size={16} strokeWidth={3} className="fine" aria-label={t('ci.done')} />}</h3>
    {!taken && (why ? <div className="skipped"><p>{t(`ci.skip_${why}`)}</p><button type="button" className="link" onClick={() => f.skip(shot, '')}>{t('ci.skip_undo')}</button></div> : null)}
    <Shoot f={f} j={j} item={item} label={name} one empty={!why && <Guide shot={shot} />} />{shot === 'cover' && !taken && <p className="small muted">{t('ci.cover_how')}</p>}
    {must && !taken && !why && j.guide === 2 && <select className="noshot" aria-label={`${name} ${t('ci.skip')}`} value="" onChange={(e) => f.skip(shot, e.target.value)}><option value="">{t('ci.skip')}</option>{SKIPS.map((x) => <option key={x} value={x}>{t(`ci.skip_${x}`)}</option>)}</select>}</div>
}
function Photos({ f, j }: { f: Field; j: Job }) {
  const { t } = useApp(), all = shotsFor(j.guide), left = lackOf(j).base
  // 처음의 10장으로 시작한 검수는 묶지 않고 그대로 보인다
  const sets = j.guide === 2 ? SHOTS.map((s) => ({ code: s.code as string, shots: s.shots as readonly string[] })) : [{ code: '', shots: all }]
  return <><p className="note iphead">{t('ci.photos_note', { n: all.length })}</p>{sets.map((s) => <section className="iphotos" key={s.code}>{s.code && <header><h2>{t(`ci.s_${s.code}`)}</h2><b className={s.shots.some((x) => left.includes(x)) ? '' : 'fine-text'}>{s.shots.filter((x) => !left.includes(x)).length}/{s.shots.length}</b>{(s.code === 'outside' || s.code === 'tires') && <p className="small muted">{t(`ci.s_${s.code}_d`)}</p>}</header>}{s.shots.map((x, k) => <Slot key={x} f={f} j={j} shot={x} n={s.code === 'outside' ? k + 1 : undefined} must />)}</section>)}
    {j.guide === 2 && <section className="iphotos"><header><h2>{t('ci.s_more')}</h2><p className="small muted">{t('ci.s_more_d')}</p></header>{MORE_PHOTOS.map((x) => <Slot key={x} f={f} j={j} shot={x} must={false} />)}</section>}</>
}
/** 결함의 자리. 항목이 다루는 부위가 먼저 나오고, 고르지 않으면 그 부위 모두에 표시한다 */
function Spots({ f, j, item }: { f: Field; j: Job; item: Item }) {
  const { t } = useApp(), [more, setMore] = useState(false), a = j.answers[item.code]!, on = a.spots ?? [], own = partsOf(item.code, item.section)
  if (!own.length) return null
  const ev = fuelOf(j) === 'ev', name = (p: string) => t(ev && p === 'engine' ? 'sr.v_ev' : ev && p === 'transmission' ? 'sr.p_reducer' : `sr.p_${p}`)
  const list = more ? [...own, ...PARTS.filter((p) => !own.includes(p))] : [...own, ...on.filter((p) => !own.includes(p as Part))]
  return <div className="spots" role="group" aria-label={t('ci.spot')}><b>{t('ci.spot')}</b>{(list.length > 1 || more) && <div className="chips">{list.map((p) => <label key={p} className="chip"><input type="checkbox" checked={on.includes(p)} disabled={!on.includes(p) && on.length >= 6} onChange={(e) => f.answer(item, { spots: e.target.checked ? [...on, p] : on.filter((x) => x !== p) })} />{name(p)}</label>)}</div>}
    {!on.length && <small className="muted">{t('ci.spot_all', { v: own.map(name).join(', ') })}</small>}{!more && <button type="button" className="link" onClick={() => setMore(true)}>{t('ci.spot_more')}</button>}</div>
}
/** 치는 동안에는 화면에 두고, 멈추면 저장한다. 화면을 벗어날 때도 저장한다 */
function Text({ value, onSave, area, ...p }: { value: string; onSave: (v: string) => void; area?: boolean; readOnly?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  const [v, setV] = useState(value)
  const last = useRef(value), save = useRef(onSave), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  save.current = onSave
  const flush = useRef((x: string) => { clearTimeout(timer.current); if (x !== last.current) { last.current = x; save.current(x) } })
  const now = useRef(v)
  now.current = v
  useEffect(() => { if (value !== last.current) { last.current = value; setV(value) } }, [value])
  useEffect(() => {
    const f = flush.current, h = () => f(now.current)
    document.addEventListener('visibilitychange', h)
    return () => { document.removeEventListener('visibilitychange', h); h() }
  }, [])
  const on = (e: React.ChangeEvent<any>) => { const x = e.target.value; setV(x); clearTimeout(timer.current); timer.current = setTimeout(() => flush.current(x), 300) }
  return area ? <textarea rows={3} maxLength={p.maxLength} aria-label={p['aria-label']} name={p.name} readOnly={p.readOnly} value={v} onChange={on} onBlur={() => flush.current(v)} /> : <input {...p} value={v} onChange={on} onBlur={() => flush.current(v)} />
}
const Money = ({ label, value, onSave }: { label: string; value: number | null; onSave: (v: number | null) => void }) =>
  <label className="field">{label}<input inputMode="numeric" value={value == null ? '' : value.toLocaleString('vi-VN')} onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 11); onSave(d ? Number(d) : null) }} /></label>

const AnswerIcon = ({ x }: { x: keyof typeof ICONS }) => { const I = ICONS[x]; return <I size={20} strokeWidth={2.2} aria-hidden /> }
function Card({ f, j, item, n, lack, show }: { f: Field; j: Job; item: Item; n: number; lack?: string[]; show: boolean }) {
  const { t, L, lang } = useApp()
  const a = j.answers[item.code], sec = j.content.sections.find((s) => s.code === item.section)!
  const bad = a?.answer === 'caution' || a?.answer === 'defect'
  const said = show || (a?.answer && !lack?.includes('unanswered'))
  return <article className={'icard' + (said && lack ? ' short' : '')} id={item.code}>
    <h3><span><i>{n}</i>{L(item, 'name')}</span><span className={'weight ' + item.weight}>{t(`cr.w_${item.weight}`)}</span></h3><p className="small muted">{L(item, 'how')}</p>
    <div className={'answers' + (item.na ? ' five' : '')} role="group" aria-label={L(item, 'name')}>{ANSWERS.filter((x) => x !== 'na' || item.na).map((x) => <button type="button" key={x} className={x} aria-pressed={a?.answer === x} onClick={() => f.answer(item, { answer: x })}><AnswerIcon x={x} />{t(`cr.a_${x}`)}</button>)}</div>
    {bad && <div className="chips">{sec.phrases.map((p) => <label key={p.code} className="chip"><input type="checkbox" checked={a.phrases.includes(p.code)} onChange={(e) => f.answer(item, { phrases: e.target.checked ? [...a.phrases, p.code] : a.phrases.filter((x) => x !== p.code) })} />{say(p, lang)}</label>)}</div>}
    {bad && <Spots f={f} j={j} item={item} />}{bad && <label className="field">{t('ci.measure')}<Text maxLength={60} name="measure" placeholder={t(isPaint(item.code) ? 'ci.measure_paint' : 'ci.measure_hint')} value={a.measure ?? ''} onSave={(measure) => f.answer(item, { measure })} /></label>}
    {a?.answer && a.answer !== 'na' && (a.answer !== 'ok' || a.note) && <label className="field">{t(a.answer === 'unknown' ? 'ci.reason' : 'ci.memo')}<Text area maxLength={1000} value={a.note} onSave={(note) => f.answer(item, { note })} /><small className="muted">{t('ci.no_names')}</small></label>}
    {bad && <div className="two"><Money label={t('ci.cost_min')} value={a.cost_min} onSave={(cost_min) => f.answer(item, { cost_min })} /><Money label={t('ci.cost_max')} value={a.cost_max} onSave={(cost_max) => f.answer(item, { cost_max })} /></div>}
    {(a?.answer || shotsOf(j, item.code).length > 0) && <Shoot f={f} j={j} item={item.code} label={L(item, 'name')} />}
    {bad && <label className="check"><input type="checkbox" checked={!!a.recheck} onChange={(e) => f.answer(item, { recheck: e.target.checked })} /><span>{t('ci.recheck')}</span></label>}
    {said && lack?.map((x) => <p key={x} className="lack">{t(`ci.lack_${x}`)}</p>)}
  </article>
}
function CarForm({ f, j }: { f: Field; j: Job }) {
  const { t } = useApp()
  const picked = j.models.find((m) => m.id === j.info.model_id), makes = [...new Set(j.models.map((m) => m.make as string))]
  const booked = j.booking.vehicle, ev = !!picked?.ev
  return <div className="form"><p className="note">{t('ci.car_check')}</p>
    <div className="two"><label className="field">{t('f.make')}<select value={picked?.make ?? ''} onChange={(e) => f.info({ model_id: j.models.find((m) => m.make === e.target.value)!.id })}>{!picked && <option value="">{booked.make}</option>}{makes.map((m) => <option key={m}>{m}</option>)}</select></label>
      <label className="field">{t('f.model')}<select value={j.info.model_id ?? ''} onChange={(e) => f.info({ model_id: Number(e.target.value) })}>{!picked && <option value={j.info.model_id ?? ''}>{booked.model}</option>}{j.models.filter((m) => m.make === (picked?.make ?? booked.make)).map((m) => <option key={m.id} value={m.id}>{m.model}</option>)}</select></label></div>
    <div className="two"><label className="field">{t('f.year')}<input name="year" type="number" inputMode="numeric" min={1980} max={2100} required placeholder={t('ci.year_hint')} defaultValue={j.info.year ?? ''} onBlur={(e) => { const y = Number(e.target.value); if (y >= 1980 && y <= 2100) f.info({ year: y }); else e.target.value = String(j.info.year ?? '') }} /></label>
      <label className="field">{t('f.fuel')}<select name="fuel" required disabled={ev} value={ev ? 'ev' : j.info.fuel ?? ''} onChange={(e) => f.info({ fuel: e.target.value })}>{!ev && !j.info.fuel && <option value="">{t('ci.pick_fuel')}</option>}{['gasoline', 'diesel', 'hybrid', 'ev', 'lpg'].map((x) => <option key={x} value={x}>{t('fuel.' + x)}</option>)}</select></label></div>
    <label className="field">{t('ci.odometer')}<input name="odometer" inputMode="numeric" value={j.info.odometer == null ? '' : j.info.odometer.toLocaleString('vi-VN')} onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 7); f.info({ odometer: d ? Math.min(3_000_000, Number(d)) : null }) }} />{booked.mileage != null && <small>{t('ci.odometer_was', { v: booked.mileage.toLocaleString('vi-VN') })}</small>}</label>
    <div className="two"><label className="field">{t('ci.color')}<select name="color" value={j.info.color ?? ''} onChange={(e) => f.info({ color: e.target.value || null })}><option value="">{t('ci.color_none')}</option>{COLORS.map((x) => <option key={x} value={x}>{t(`sr.c_${x}`)}</option>)}</select><small>{t('ci.color_how')}</small></label>
      {!ev && <label className="field">{t('ci.gear')}<select name="gear" value={j.info.gear ?? ''} onChange={(e) => f.info({ gear: e.target.value || null })}><option value="">{t('ci.color_none')}</option>{GEARS.map((x) => <option key={x} value={x}>{t(`sr.gear_${x}`)}</option>)}</select></label>}</div>
    <div className="two"><label className="field">{t('ci.plate')}<Text maxLength={20} name="plate" autoCapitalize="characters" value={j.info.plate} onSave={(plate) => f.info({ plate })} /></label><label className="field">{t('ci.vin')}<Text maxLength={30} name="vin" autoCapitalize="characters" value={j.info.vin} onSave={(vin) => f.info({ vin })} /></label></div>
  </div>
}
function Sign({ onChange }: { onChange: (d: string) => void }) {
  const { t } = useApp()
  const [d, setD] = useState('')
  const on = useRef(false), last = useRef([0, 0])
  const at = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); return [Math.round(((e.clientX - r.left) / r.width) * 320), Math.round(((e.clientY - r.top) / r.height) * 130)] }
  const put = (x: string) => { setD(x); onChange(x.length > 40 ? x : '') }
  return <div className="sign"><svg viewBox="0 0 320 130" role="img" aria-label={t('ci.sign_here')} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); on.current = true; const [x, y] = last.current = at(e); put(`${d}M${x} ${y}`) }}
    onPointerMove={(e) => { if (!on.current || d.length > 19_000) return; const [x, y] = at(e); if (Math.hypot(x - last.current[0], y - last.current[1]) < 2) return; last.current = [x, y]; put(`${d}L${x} ${y}`) }} onPointerUp={() => { on.current = false }} onPointerCancel={() => { on.current = false }}><path d={d || 'M0 0'} /></svg>
    <div className="between"><span className="small muted">{t('ci.sign_here')}</span><button type="button" className="link" onClick={() => put('')}>{t('ci.sign_clear')}</button></div></div>
}
/** 발행 전 확인: 무엇이 채워졌는지와 고객이 볼 모습 */
function LastCheck({ f, j }: { f: Field; j: Job }) {
  const { t } = useApp(), nav = useNavigate(), { busy, run } = useAction()
  const items = itemsFor(j.content, fuelOf(j)), of = (x: string) => items.filter((i) => j.answers[i.code]?.answer === x), all = shotsFor(j.guide), skips = all.filter((x) => j.info.skips?.[x] && !shotsOf(j, 'base:' + x).length).length
  const bare = of('caution').filter((i) => !shotsOf(j, i.code).length).length, faults = of('defect').length
  const go = (to: string) => run(async () => { await f.flush(); nav(`/inspect/${j.id}/preview/${to}`) })
  return <section className="lastcheck"><h2>{t('ci.last_check')}</h2><ul>{[t('ci.lc_items', { n: items.length }), t('ci.lc_photos', { n: all.length, k: all.length - skips }), faults ? t('ci.lc_faults', { n: faults }) : t('ci.lc_nofault')].map((x) => <li key={x}><Check size={18} strokeWidth={2.6} aria-hidden /><span>{x}</span></li>)}{[skips && t('ci.lc_skips', { n: skips }), bare && t('ci.lc_caution', { n: bare })].filter(Boolean).map((x) => <li key={x as string} className="look"><TriangleAlert size={18} aria-hidden /><span>{x}</span></li>)}</ul>
    <div className="see2"><Btn kind="line" busy={busy} onClick={() => go('showroom')}>{t('ci.see_room')}</Btn><Btn kind="line" busy={busy} onClick={() => go('report')}>{t('ci.see_report')}</Btn></div></section>
}
function Publish({ f, v }: { f: Field; v: View }) {
  const { t, me, toast } = useApp()
  const nav = useNavigate()
  const j = v.job!, n = pendingOf(j)
  const [path, setPath] = useState('')
  const [ask, setAsk] = useState<Row | null>(null)
  const { busy, run } = useAction()
  const again = j.edition > 0
  return <section className="ipublish"><h2>{t(again ? 'ci.publish_again' : 'ci.publish')}</h2>{n > 0 && <p className="note warn">{t('ci.publish_wait', { n })}</p>}
    <Form submit={t(again ? 'ci.publish_again' : 'ci.publish')} init={{ name: me!.name }} fields={[...(again ? [{ k: 'reason', label: t('ci.revise_reason'), type: 'area' as const, req: true, hint: t('ci.revise_hint') }] : []), { k: 'name', label: t('ci.sign_name'), req: true }, { k: 'agree', type: 'check', req: true, label: t('ci.sign_agree') }]}
      onSubmit={async (x) => { if (!path) throw new ApiError('sign_required'); setAsk({ name: x.name, agree: true, reason: x.reason ?? '', signature: path }) }}>{() => <Sign onChange={setPath} />}</Form>
    {ask && <Sheet title={t('ci.publish_ask')} onClose={() => setAsk(null)}><p>{t('ci.publish_note')}</p>{ask.draft_read != null && <><p className="note warn">{t('ci.draft_same')}</p><p className="pre">{j.info.summary}</p><label className="check"><input type="checkbox" checked={ask.draft_read} onChange={(e) => setAsk({ ...ask, draft_read: e.target.checked })} /><span>{t('ci.draft_read')}</span></label></>}<Btn busy={busy} disabled={ask.draft_read === false} className="wide" onClick={() => run(async () => { try { await f.publish(ask as any) } catch (e) { if (e instanceof ApiError && e.code === 'draft_unread') return setAsk({ ...ask, draft_read: false }); setAsk(null); throw e } toast(t('ci.published')); nav(`/bookings/${j.id}`, { replace: true }) })}>{t('ci.publish')}</Btn></Sheet>}
  </section>
}
function Overview({ f, v }: { f: Field; v: View }) {
  const { t, L, date, lang } = useApp()
  const j = v.job!, st = j.booking.status
  const [ask, setAsk] = useState(false)
  if (!j.started) {
    const from = Date.parse(j.booking.slot_start) - START_BEFORE, early = Date.now() < from
    return <><section className="ihead"><CarHead j={j} /></section><section><h2>{t('ci.before')}</h2><CarForm f={f} j={j} /></section><div className="dock">{early ? <Btn disabled>{t('ci.start_from', { at: date(new Date(from), { time: true }) })}</Btn> : <Btn onClick={() => f.begin(lang)}>{t('ci.start')}</Btn>}</div></>
  }
  const lack = lackOf(j), writing = st === 'reporting' || j.revising || j.finish
  const all = lack.items.length, seen = all - lack.unanswered, pct = Math.floor((seen / all) * 100)
  const count = (x: string) => lack.items.filter((i) => j.answers[i.code]?.answer === x).length
  const secs = sectionsFor(j.content, fuelOf(j)).map((s) => ({ to: s.code, name: L(s, 'name'), done: s.items.filter((i) => j.answers[i.code]?.answer).length, all: s.items.length, left: s.items.filter((i) => lack.byItem.has(i.code)).length, bad: s.items.filter((i) => ['caution', 'defect'].includes(j.answers[i.code]?.answer ?? '')).length }))
  const base = [{ to: 'car', name: t('ci.car'), done: 3 - lack.car, all: 3, left: lack.car, bad: 0 }, { to: 'photos', name: t('ci.photos'), done: shotsFor(j.guide).length - lack.base.length, all: shotsFor(j.guide).length, left: lack.base.length, bad: 0 }]
  const last = [{ to: 'opinion', name: t('cr.opinion'), done: lack.summary ? 0 : 1, all: 1, left: lack.summary ? 1 : 0, bad: 0 }]
  // 바로 이어서 할 곳. 현장에서는 답하지 않은 곳만, 리포트를 쓸 때는 빠진 것이 있는 곳을 고른다
  const go = writing ? [...base, ...secs, ...last].find((x) => x.left) : [...base, ...secs].find((x) => x.done < x.all)
  const list = (head: string, rows: typeof secs) => <div className="igroup"><h2>{head}</h2><div className="rows">{rows.map((x) => <Link key={x.to} className={'job' + (x.left ? '' : ' full')} to={`/inspect/${j.id}/${x.to}`}><RowIcon code={x.to} /><span className="grow"><b>{x.name}</b><span className="small muted">{x.done}/{x.all}{x.bad > 0 && <em>{t('ci.found', { n: x.bad })}</em>}</span></span>{x.left > 0 ? <span className={'left' + (x.done ? '' : ' idle')}>{t('ci.left', { n: x.left })}</span> : <Check size={16} strokeWidth={3} className="fine" aria-label={t('ci.done')} />}<ChevronRight size={18} aria-hidden /></Link>)}</div></div>
  const onward = go && <Link className="btn" to={`/inspect/${j.id}/${go.to}`}>{t('ci.go_on', { v: go.name })}</Link>
  return <>
    {j.reportDue && !j.revising && <Due at={j.reportDue} />}
    <section className="ihead"><CarHead j={j} /><div className="ipct"><p className="when">{t('ci.progress', { n: seen, all })}</p><b>{pct}%</b></div><progress max={all} value={seen} aria-label={t('ci.items')} />
      <dl className="ifound">{(['defect', 'caution', 'unknown'] as const).map((x) => <div key={x} className={x + (count(x) ? '' : ' none')}><dt>{t(`cr.a_${x}`)}</dt><dd>{count(x)}</dd></div>)}</dl></section>
    {list(t('ci.g_base'), base)}{list(t('ci.g_items'), secs)}{list(t('ci.g_last'), last)}
    <section><h2>{t('ci.preview')}</h2>{lack.unanswered ? <p className="muted">{t('ci.preview_later')}</p> : <><GradeMark r={grade(lack.items.map((i) => ({ weight: i.weight, answer: j.answers[i.code].answer! })))} /><p className="note">{t('ci.preview_note')}</p></>}</section>
    {!writing ? <div className="dock idock">{lack.onsite ? <><p>{t('ci.finish_left', { n: lack.onsite })}</p>{onward}</> : <Btn onClick={() => setAsk(true)}>{t('ci.finish')}</Btn>}</div>
      : lack.all ? <div className="dock idock"><p>{t('ci.publish_left', { n: lack.all })}</p>{onward}</div> : j.finish ? <p className="state">{t('ci.finish_wait')}</p> : <><LastCheck f={f} j={j} /><Publish f={f} v={v} /></>}
    {ask && <Sheet title={t('ci.finish')} onClose={() => setAsk(false)}><p>{t('ci.finish_note')}</p><Btn className="wide" onClick={() => { f.finish(); setAsk(false) }}>{t('ci.finish')}</Btn></Sheet>}
  </>
}
/** 의견 초안 받기. 받은 글은 의견 칸에 들어가고 전문가가 고친다 */
function Draft({ f, j, lock }: { f: Field; j: Job; lock: (on: boolean) => void }) {
  const { t, toast } = useApp()
  const { busy, run } = useAction()
  const l = lackOf(j), ready = !j.finish && (!!j.reportDue || j.revising) && l.all - (l.summary ? 1 : 0) === 0
  return <div className="draft">{ready ? <><Btn kind="line" busy={busy} onClick={() => (!j.info.summary.trim() || confirm(t('ci.draft_over'))) && run(async () => { lock(true); try { const summary = await f.draft(); f.info({ summary }); toast(t('ci.draft_done')) } finally { lock(false) } })}>{t(busy ? 'ci.draft_wait' : 'ci.draft')}</Btn><p className="note">{t('ci.draft_note')}</p></> : <p className="note">{t('ci.draft_later')}</p>}</div>
}
function Part({ f, j, part }: { f: Field; j: Job; part: string }) {
  const { t, L } = useApp()
  const nav = useNavigate()
  const [show, setShow] = useState(false), [drafting, setDrafting] = useState(false)
  const secs = sectionsFor(j.content, fuelOf(j)), order = ['car', 'photos', ...secs.map((s) => s.code), 'opinion']
  const next = order[order.indexOf(part) + 1], s = secs.find((x) => x.code === part), lack = lackOf(j)
  const items = s ? itemsFor(j.content, fuelOf(j)).filter((i) => i.section === s.code) : []
  const rest = items.filter((i) => i.weight === 'normal' && !j.answers[i.code]?.answer).length
  const go = () => {
    const first = items.find((i) => lack.byItem.has(i.code))
    if (first && !show) { setShow(true); document.getElementById(first.code)?.scrollIntoView({ block: 'center' }) } else nav(next ? `/inspect/${j.id}/${next}` : `/inspect/${j.id}`, { replace: true })
  }
  const at = order.indexOf(part) + 1, told = items.filter((i) => j.answers[i.code]?.answer).length
  const [n, of] = s ? [told, items.length] : part === 'photos' ? [shotsFor(j.guide).length - lack.base.length, shotsFor(j.guide).length] : part === 'car' ? [3 - lack.car, 3] : [lack.summary ? 0 : 1, 1]
  return <>
    <div className="ipos"><span>{t('ci.step', { n: at, all: order.length })}</span><progress max={of} value={n} aria-label={t('ci.items')} /><b>{n}/{of}</b></div>
    {part === 'car' && <section><CarForm f={f} j={j} /></section>}
    {part === 'photos' && <Photos f={f} j={j} />}
    {part === 'opinion' && <section className="iopinion"><p className="note">{t('ci.opinion_note')}</p><label className="field">{t('cr.opinion')}<Text area maxLength={4000} name="summary" readOnly={drafting} value={j.info.summary} onSave={(summary) => f.info({ summary })} /><small className={lack.summary ? 'short' : ''}>{t('ci.count', { n: j.info.summary.trim().length })}</small></label>{j.ai && <Draft f={f} j={j} lock={setDrafting} />}<label className="field">{t('ci.opinion_lang')}<select value={j.info.lang} onChange={(e) => f.info({ lang: e.target.value as 'ko' })}><option value="vi">Tiếng Việt</option><option value="ko">한국어</option></select></label></section>}
    {s && <section className="icards">{items.map((i, k) => <Card key={i.code} n={k + 1} f={f} j={j} item={i} lack={lack.byItem.get(i.code)} show={show} />)}{rest > 0 && <Btn kind="line" className="wide" onClick={() => f.restOk(items)}>{t('ci.rest_ok', { n: rest })}</Btn>}</section>}
    <div className="dock">{next && <Link className="ilist" to={`/inspect/${j.id}`} replace aria-label={t('ci.to_list')}><List size={22} aria-hidden /></Link>}<Btn onClick={go}>{next ? t('ci.next', { v: secs.find((x) => x.code === next) ? L(secs.find((x) => x.code === next), 'name') : t(`ci.${next}`) }) : t('ci.to_list')}</Btn></div>
  </>
}
export function Inspect() {
  const { id, part } = useParams()
  const { t, L } = useApp()
  const { f, v, tried, error } = useField(id!)
  const { busy, run } = useAction()
  const j = v.job
  const title = !j ? t('ci.title') : part && j.content.sections.some((s) => s.code === part) ? L(j.content.sections.find((s) => s.code === part), 'name') : part === 'photos' || part === 'car' ? t(`ci.${part}`) : part === 'opinion' ? t('cr.opinion') : t('ci.title')
  let body: ReactNode
  if (v.block === 'other_tab') body = <p className="state">{t('ci.other_tab')}</p>
  else if (v.block === 'closed') body = <div className="state"><p>{t('ci.closed')}</p>{j && <><p className="bad-text">{t('ci.lost', { n: pendingOf(j) })}</p><Btn kind="line" onClick={() => f.forget()}>{t('ci.erase')}</Btn></>}<Link className="btn" to={`/bookings/${id}`}>{t('ck.booking')}</Link></div>
  else if (v.block === 'other_device') body = <div className="state"><p>{t('ci.other_device')}</p>{j && pendingOf(j) > 0 && <p className="bad-text">{t('ci.other_unsent', { n: pendingOf(j) })}</p>}<Btn busy={busy} onClick={() => run(() => f.takeOver())}>{t('ci.take_over')}</Btn></div>
  else if (!j) body = tried ? <div className="state" role="alert"><p>{t(error === 'network' ? 'ci.not_ready' : 'err.' + (error || 'server_error'))}</p></div> : <div className="skeleton" role="status" aria-label={t('loading')}><i /><i /><i /></div>
  else if (part && !j.started) body = <Navigate to={`/inspect/${id}`} replace />
  else body = <><SyncLine f={f} v={v} />{part ? <Part key={part} f={f} j={j} part={part} /> : <Overview f={f} v={v} />}</>
  return <div className="inspect"><Page title={title}>{body}</Page></div>
}
/** 통신이 없어도 보이는, 이 휴대전화에 있는 검수 */
export function LocalJobs() {
  const { t, me, date } = useApp()
  const [list, setList] = useState<Job[]>([])
  useEffect(() => { let live = true; const f = () => localJobs(me!.id).then((x) => live && setList(x)); f(); const id = setInterval(f, 3000); return () => { live = false; clearInterval(id) } }, [me])
  return list.length ? <section><h2>{t('ci.on_phone')}</h2><div className="prows">{list.map((j) => <Link key={j.id} className="job plocal" to={`/inspect/${j.id}`}><span className="mpic"><MakeLogo make={(j.models.find((x) => x.id === j.info.model_id) ?? j.booking.vehicle).make} /></span><span className="grow"><b>{car(j)}</b><span>{date(j.booking.slot_start, { time: true })}</span></span><span className={'end small' + (pendingOf(j) ? ' warn-text' : ' muted')}>{pendingOf(j) ? t('ci.unsent', { n: pendingOf(j) }) : t(j.started ? 'ci.sent_all' : 'ci.ready')}</span><ChevronRight size={20} aria-hidden /></Link>)}</div></section> : null
}
/** 예약 상세의 검수 부분: 현장 준비, 이어 하기, 리포트, 문제 제기와 후기 */
export function FieldPanel({ b, dispute, review, reload }: { b: Row; dispute: Row | null; review: Row | null; reload: () => void }) {
  const { t, me, date, toast } = useApp()
  const nav = useNavigate()
  const { busy, run } = useAction()
  const [ready, setReady] = useState<Job | null>(null)
  const [sheet, setSheet] = useState('')
  const work = ['inspecting', 'reporting'].includes(b.status) || !!b.revising_at
  useEffect(() => { let live = true; localJobs(me!.id).then((x) => live && setReady(x.find((j) => j.id === b.id) ?? null)); return () => { live = false } }, [me, b])
  const prepare = () => run(async () => {
    const f = field(b.id, me!.id)
    await f.pull()
    // 안내 그림도 받아 두어야 통신이 없는 곳에서 보인다
    await fetch(guide).catch(() => {})
    const ok = await keepApp()
    setReady(f.view.job)
    toast(t(ok ? 'ci.ready_done' : 'ci.ready_part'), !ok)
  })
  const canRevise = !b.revising_at && ['completed', 'disputed'].includes(b.status) && (b.revise_requested_at || Date.now() < Date.parse(b.published_at) + 7 * 864e5)
  return <>
    {b.status === 'confirmed' && <section><h2>{t('ci.title')}</h2><p className="note">{t('ci.ready_note')}</p>{ready && <p className="teal">{t('ci.ready_at', { at: date(ready.readyAt, { time: true }) })}</p>}<div className="two"><Btn kind="line" busy={busy} onClick={prepare}>{t(ready ? 'ci.ready_again' : 'ci.prepare')}</Btn><Link className="btn" to={`/inspect/${b.id}`}>{t('ci.open')}</Link></div></section>}
    {work && <div className="next"><b>{t(b.revising_at ? 'ci.now_revising' : `ci.now_${b.status}`)}</b>{b.status === 'reporting' && <span>{t('ci.due', { at: date(b.report_due, { time: true }) })}</span>}<Link className="btn" to={`/inspect/${b.id}`}>{t('ci.continue')}</Link></div>}
    {b.revise_requested_at && <div className="next"><b>{t('ci.revise_asked')}</b><span className="pre">{b.revise_note}</span></div>}
    {b.published_at && <section><h2>{t('cr.title')}</h2><div className="two"><Link className="btn line" to={`/bookings/${b.id}/report`}>{t('cr.open')}</Link>{canRevise && <Btn kind="line" busy={busy} onClick={() => run(async () => { await field(b.id, me!.id).revise(); nav(`/inspect/${b.id}`) })}>{t('ci.revise')}</Btn>}</div></section>}
    {dispute && <section><h2>{t('cd.title')}</h2><DisputeView d={dispute} />{b.status === 'disputed' && <Btn kind="line" onClick={() => setSheet('dispute')}>{t(dispute.reply ? 'cd.reply_edit' : 'cd.reply')}</Btn>}</section>}
    {review && <section><h2>{t('cv.title')}</h2><Stars value={review.rating} /><p className="pre">{review.body}</p><ReviewPics ids={review.photos} />{review.edited_at && <p className="small muted">{t('cv.edited')}</p>}{review.reply ? <p className="note pre">{review.reply}</p> : <Btn kind="line" onClick={() => setSheet('reply')}>{t('cv.reply')}</Btn>}{review.status === 'visible' && <button type="button" className="link" onClick={() => setSheet('report')}>{t('cv.report')}</button>}{review.status !== 'visible' && <p className="note">{t(`cv.is_${review.status}`)}</p>}</section>}
    {sheet && <Sheet title={t(sheet === 'dispute' ? 'cd.reply' : sheet === 'reply' ? 'cv.reply' : 'cv.report')} onClose={() => setSheet('')}><Form submit={t('send')} init={{ x: sheet === 'dispute' ? dispute?.reply : '' }} fields={[{ k: 'x', label: t(sheet === 'report' ? 'f.reason' : 'ci.memo'), type: 'area', req: true }]} onSubmit={async (v) => {
      if (sheet === 'dispute') await api('POST', `/check/pro/bookings/${b.id}/dispute-reply`, { reply: v.x })
      else await api('POST', `/check/pro/reviews/${review!.id}/${sheet}`, sheet === 'reply' ? { reply: v.x } : { reason: v.x })
      setSheet(''); toast(t('ok.saved')); reload()
    }} /></Sheet>}
  </>
}
/** 고객이 볼 리포트를 발행 전에 본다 */
export function ReportPreview() { const { id } = useParams(), { t } = useApp(); return <Page title={t('ci.see_report')} sub={t('ci.see_note')}><ReportView q={useApi(`/check/pro/bookings/${id}/inspection/preview`)} /></Page> }
export function ProReport() {
  const { id } = useParams()
  const [edition, setEdition] = useState(0)
  const { t } = useApp()
  const q = useApi(`/check/pro/bookings/${id}/report${edition ? `?edition=${edition}` : ''}`)
  return <Page title={t('cr.title')}><ReportView q={q} onEdition={setEdition} /></Page>
}
