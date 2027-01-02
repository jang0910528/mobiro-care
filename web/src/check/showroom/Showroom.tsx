// AI 3D 쇼룸. 리포트와 같은 자료를 받아 차의 부위에 붙인다. 예시 차량은 누구나, 실제 차량은 예약한 고객만 연다.
import { ArrowRight, Box, Camera, CarFront, Check, ChevronDown, ClipboardCheck, CircleQuestionMark, FileText, Info, Maximize, MessageCircle, MessageCircleMore, Minimize, Minus, OctagonAlert, Plus, Rotate3d, RotateCcw, Sparkles, TriangleAlert, UserRound, Wrench, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { carTitle } from '../../../../shared/check.ts'
import { costOf, digest, type ReportItem } from '../../../../shared/inspection.ts'
import { adviceOf, LEVELS, showroomOf, tally, VIEW_PARTS, VIEWS, type Found, type Level, type Part, type Spot, type View } from '../../../../shared/showroom.ts'
import { fileUrl, useApi, useApp, type Row, textsIn } from '../../lib.tsx'
import { paintOf, type Range } from '../../../../shared/paint.ts'
import { toBuy, todoText } from '../../../../shared/tobuy.ts'
import { LOCALE, say } from '../../../../shared/lang.ts'
import { Page } from '../../shell.tsx'
import { Load } from '../../ui.tsx'
import vios from '../parts/vios.webp'
import { usePc } from '../Pc.tsx'
import { ShareButton } from '../Share.tsx'
import { Face } from '../Experts.tsx'
import { Facts, GradeMark, Missed, ReportPics, Said } from '../Report.tsx'
import sedan from './sedan.glb?url'
import type { Fit, Stage } from './stage.ts'
import { seen, tried, type Place } from './visits.ts'
import './showroom.css'

const ICON: Record<Level, ComponentType<{ size?: number; strokeWidth?: number }>> = { ok: Check, caution: TriangleAlert, repair: Wrench, danger: OctagonAlert, unknown: CircleQuestionMark }
const TONE: Record<Level, string> = { ok: '#1b8f52', caution: '#e0a100', repair: '#ea6f12', danger: '#d3302a', unknown: '#7d8798' }
const BAD: Level[] = ['danger', 'repair', 'caution']
const COLORS = { white: '#fff', silver: '#b4b8bd', gray: '#5d6268', black: '#15171a', red: '#97151a', blue: '#173f80' } as const
const Dot = ({ l, size = 15 }: { l: Level; size?: number }) => { const I = ICON[l]; return <i className={'lv ' + l} aria-hidden><I size={size} strokeWidth={2.4} /></i> }
/** 차 아래의 360° 고리와 단추가 차지하는 높이 */
const UNDER = 74
type Mode = View | 'photos'
type Words = { part: (p: Part) => string; name: (i: ReportItem) => string; brief: (i: ReportItem) => string; range: (i: ReportItem) => string }

/** 3D 차와 그 위의 표시. 3D를 열 수 없으면 사진을 보인다 */
function Car({ model, onLoad, w, still, spots, shown, mode, part, tint, color, setColor, onPick, onReset, onFaults, sheet, full, setFull, aim }: { model: Row | null; onLoad: (ok: boolean, ms: number) => void; w: Words; still: { src?: string; note: string; sample: boolean }; aim: number; full: boolean; setFull: (on: boolean) => void; spots: Spot[]; shown: Part[]; mode: Mode; part: Part | null; tint: Map<Part, string> | null; color: string; setColor: (c: string) => void; onPick: (p: Part) => void; onReset: () => void; onFaults: (on: boolean) => void; sheet: ReactNode }) {
  const { t } = useApp(), pc = usePc()
  const root = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), stage = useRef<Stage | null>(null), els = useRef(new Map<Part, HTMLElement>()), pick = useRef(onPick)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading'), [got, setGot] = useState(0), [spin, setSpin] = useState(false)
  pick.current = onPick
  useEffect(() => {
    const stop = new AbortController(), from = performance.now(); let mine: Stage | undefined
    const fail = () => { setState('failed'); onLoad(false, 0) }
    import('./stage.ts').then((m) => m.openStage(box.current!, model?.url ?? sedan, { progress: (n) => !stop.signal.aborted && setGot(Math.floor(n * 100)), pick: (p) => pick.current(p), lost: fail }, stop.signal, model?.conf as Fit | undefined))
      .then((s) => { if (stop.signal.aborted) return s.dispose(); mine = stage.current = s; setState('ready'); onLoad(true, Math.round(performance.now() - from)) }).catch(() => { if (!stop.signal.aborted) fail() })
    return () => { stop.abort(); mine?.dispose(); stage.current = null }
  // 모델은 여는 동안 바뀌지 않는다
  }, [])
  const ready = state === 'ready'
  useEffect(() => { if (ready) stage.current?.paint(color) }, [ready, color])
  // 색을 바꾸면 고른 부위의 노란색도 새 색에서 다시 섞는다
  useEffect(() => { if (ready) stage.current?.tint(tint, part) }, [ready, tint, part, color])
  useEffect(() => {
    if (!ready) return
    // 휴대폰: 결과 창이 덮는 만큼 차를 위로 올린다
    const card = root.current!, spot = part && !pc ? card.querySelector('.spot') : null, top = full ? 0 : parseFloat(getComputedStyle(card).scrollMarginTop) || 0
    stage.current?.insets(part && pc ? 352 : 0, spot ? Math.max(0, card.clientHeight - (spot.getBoundingClientRect().top - top)) : UNDER)
  }, [ready, part, pc, full])
  useEffect(() => { if (ready && mode !== 'photos') { if (part) stage.current?.focus(part); else stage.current?.view(mode) } }, [ready, mode, part, aim])
  useEffect(() => { if (ready) stage.current?.spin(spin) }, [ready, spin])
  useEffect(() => { if (ready) stage.current?.pins(new Map(els.current)) }, [ready, shown])
  useEffect(() => { document.documentElement.classList.toggle('noscroll', full || (!!part && !pc)); const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && full) setFull(false) }; addEventListener('keydown', esc); return () => { removeEventListener('keydown', esc); document.documentElement.classList.remove('noscroll') } }, [full, setFull, part, pc])
  const tool = (I: ComponentType<{ size?: number }>, name: string, go: () => void, on?: boolean) => <button type="button" aria-label={t(name)} title={t(name)} aria-pressed={on} onClick={go}><I size={20} /></button>
  const level = new Map(spots.map((s) => [s.part, s.level]))
  return <div ref={root} className={'showcar' + (full ? ' full' : '') + (part ? ' picked' : '')} data-state={state}>
    <div className="canvas" ref={box} role="group" aria-label={t('sr.stage')}>
      {ready && mode !== 'photos' && <div className="pins">{shown.map((p) => { const l = level.get(p)!; return <button key={p} type="button" ref={(e) => { if (e) els.current.set(p, e); else els.current.delete(p) }} className={'mark3d ' + l} aria-pressed={part === p} aria-label={`${w.part(p)}, ${t(`sr.l_${l}`)}`} onClick={() => onPick(p)}><Dot l={l} /><span>{w.part(p)}</span></button> })}</div>}
    </div>
    {state === 'loading' && <div className="load3d" role="status"><Box size={30} strokeWidth={1.6} aria-hidden /><p>{t('sr.loading', { n: got })}</p><progress max={100} value={got} /></div>}
    {(state === 'failed' || mode === 'photos') && <figure className="still">{still.src ? <img src={still.src} alt="" /> : <span className="nopic" aria-hidden><CarFront size={56} strokeWidth={1.4} /></span>}<figcaption>{mode === 'photos' ? still.note : t('sr.failed')}</figcaption></figure>}
    {ready && mode !== 'photos' && <>
      <label className="only"><span>{t('sr.v_faults')}</span><input type="checkbox" role="switch" checked={mode === 'faults'} onChange={(e) => onFaults(e.target.checked)} /></label>
      <div className="tools3d a">{tool(full ? Minimize : Maximize, full ? 'sr.unfull' : 'sr.full', () => setFull(!full))}</div>
      <button type="button" className="ring" aria-label={t('sr.spin')} title={t('sr.spin')} aria-pressed={spin} onClick={() => setSpin(!spin)}><svg viewBox="0 0 170 30" fill="none" aria-hidden><path d="M54 4.5C24 6.500 4 10.500 4 15.500c0 6.500 36 11.500 81 11.500s81-5 81-11.500c0-5-20-9-50-11" /><path d="m47 .8 8 3.600-6.500 5.500M123 .8l-8 3.600 6.500 5.500" /></svg><b>360°</b></button>
      <div className="under3d">{still.sample && (!model || model.conf.paint) && <div className="paints" role="group" aria-label={t('sr.paint')}>{Object.entries(COLORS).map(([k, c]) => <button key={k} type="button" style={{ '--c': c } as CSSProperties} aria-label={t(`sr.c_${k}`)} title={t(`sr.c_${k}`)} aria-pressed={color === k} onClick={() => setColor(k)} />)}</div>}
        <div className="tools3d b">{tool(Minus, 'sr.zoom_out', () => stage.current?.zoom(1.28))}{tool(Plus, 'sr.zoom_in', () => stage.current?.zoom(.78))}{tool(RotateCcw, 'sr.reset', () => { onReset(); setSpin(false) })}</div></div>
    </>}
    {sheet}
  </div>
}

/** 도막 두께: 0에서 시작하는 막대 둘. 범위는 낮은 값까지 진하게, 높은 값까지 연하게 */
function Coat({ name, own, others }: { name: string; own: Range; others: Range | null }) {
  const { t } = useApp(), max = Math.max(own[1], others?.[1] ?? 0) * 1.04, text = (r: Range) => `${r[0] === r[1] ? r[0] : r.join('~')} µm`
  const bar = (label: string, r: Range, k: string) => <div className={k}><dt>{label}</dt><dd><span className="coatbar" aria-hidden><i style={{ width: `${r[1] / max * 100}%` }} /><i style={{ width: `${r[0] / max * 100}%` }} /></span><b>{text(r)}</b></dd></div>
  return <div className="coat"><h3>{t(others ? 'sr.coat' : 'sr.coat_one')}</h3><dl>{bar(name, own, 'own')}{others && bar(t('sr.others'), others, 'others')}</dl></div>
}
/** 누른 부위의 결과: 휴대폰은 아래, PC는 차 오른쪽. 전문가 의견이 먼저, 정상 항목은 접어 둔다 */
function Detail({ s, d, w, src, onClose, onAsk }: { src: (id: string) => string; s: Spot; d: Row; w: Words; onClose: () => void; onAsk?: () => void }) {
  const { t, lang } = useApp(), c = d.report.content, head = useRef<HTMLHeadingElement>(null), from = useRef(0)
  const notes = textsIn(d, lang)?.notes ?? null, look = s.items.filter((x) => x.level !== 'ok'), ok = s.items.filter((x) => x.level === 'ok')
  useEffect(() => { head.current?.focus({ preventScroll: true }) }, [s.part])
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }; addEventListener('keydown', esc, true); return () => removeEventListener('keydown', esc, true) }, [onClose])
  const view = ({ item: i, section, level }: Found) => {
    const paint = paintOf(i), here = i.spots?.length === 1 ? w.part(i.spots[0] as Part) : t('sr.here'), thick = !!paint?.others && paint.own[0] > paint.others[1], short = !!paint?.bare && thick
    const repaint = i.phrases.length === 1 && /재도장/.test(i.phrases[0]!.ko), title = repaint ? t('sr.repaint') : i.phrases.map((p) => say(p, lang)).join(', ') || w.name(i), todo = toBuy([{ code: section, items: [i] }]).list[0]
    const tr = c.lang !== lang ? notes?.[i.code] : undefined
    return <article key={i.code}><div className="opin"><MessageCircleMore size={25} aria-hidden /><div><p className="by">{t('sr.say')}{look.length > 1 && <span className={'lvname ' + level}>{t(`sr.l_${level}`)}</span>}</p><h3>{title}</h3>{!paint && title !== w.name(i) && <p className="what">{w.name(i)}</p>}
      {short ? <p>{t('sr.thicker', { v: here })}</p> : tr ? <p className="pre">{tr}</p> : <Said text={i.note} from={c.lang} />}{todo && <p>{todoText(todo, lang, t)}</p>}<Facts i={paint ? { ...i, measure: '' } : i} />{w.range(i) && <p className="worth">{t('cr.cost_one', { v: w.range(i) })}</p>}
      {(tr || short) && <details className="orig2"><summary>{tr && !short ? `${t('cr.auto')} ` : ''}{t('cr.see_original')}<ChevronDown size={16} aria-hidden /></summary><p className="pre small muted" lang={c.lang}>{i.note}</p></details>}</div></div>
      {paint && <Coat name={here} {...paint} />}<ReportPics ids={i.photos} src={src} /></article>
  }
  return <aside className="spot" aria-label={w.part(s.part)}><header onTouchStart={(e) => { from.current = e.touches[0]!.clientY }} onTouchEnd={(e) => { if (e.changedTouches[0]!.clientY - from.current > 50) onClose() }}><i className="grab" aria-hidden /><h2 ref={head} tabIndex={-1}>{w.part(s.part)}</h2><b className={'lvchip ' + s.level}>{(() => { const I = ICON[s.level]; return <I size={17} strokeWidth={2.2} aria-hidden /> })()} {t(`sr.l_${s.level}`)}</b><button type="button" className="icon" aria-label={t('sr.close')} onClick={onClose}><X size={24} /></button></header>
    <div className="sbody" key={s.part}>{look.map(view)}{ok.length > 0 && <details className="fines" open={!look.length}><summary><Dot l="ok" /> {t('sr.oks', { n: ok.length })}<ChevronDown size={22} aria-hidden /></summary><p>{ok.map((x) => w.name(x.item)).join(', ')}</p></details>}{look.length > 0 && d.example && <p className="small muted">{t('cr.shot_example')}</p>}</div>
    {onAsk && <button type="button" className="btn" onClick={onAsk}><Sparkles size={20} aria-hidden /> {t('sr.ask')}</button>}</aside>
}

/** 미리 등록한 답. 부위 이름은 버튼이 되어 3D로 이어진다 */
const ANSWERS: [string, Part[]][] = [['1', ['tire_fl', 'underbody']], ['2', ['tire_fl', 'door_fl']], ['3', ['door_fl', 'underbody']], ['4', ['interior', 'underbody']], ['5', ['tire_fl', 'battery']], ['6', ['door_fl', 'underbody']], ['7', ['tire_fl', 'front_bumper', 'door_rr']], ['8', ['underbody']], ['9', ['engine', 'tire_fl', 'door_fl']]]
type Talk = { q: string; a: string; parts: Part[] }
function Chat({ w, talk, ask, go, sum }: { w: Words; sum: string; talk: Talk[]; ask: (x: Talk) => void; go: (p: Part) => void }) {
  const { t } = useApp(), end = useRef<HTMLDivElement>(null)
  useEffect(() => { const e = end.current; if (e && talk.length) e.scrollTo({ top: e.scrollHeight, behavior: 'smooth' }) }, [talk.length])
  return <section className="chat" id="chat"><h2><MessageCircle size={24} aria-hidden /> {t('sr.chat')}</h2><p className="small muted">{t('sr.chat_d')}</p>
    {talk.length > 0 && <div className="talk" ref={end} role="log" aria-live="polite" tabIndex={0}>{talk.map((x, n) => <div key={n}><p className="mine2"><span className="sr">{t('sr.you')}: </span>{x.q}</p><div className="reply"><Sparkles size={18} aria-hidden /><div><p>{x.a}</p><div className="jump">{x.parts.map((p) => <button key={p} type="button" onClick={() => go(p)}><Rotate3d size={16} aria-hidden /> {w.part(p)}</button>)}</div></div></div></div>)}</div>}
    <div className="asks">{ANSWERS.filter(([k]) => !talk.some((x) => x.q === t(`sr.q${k}`))).map(([k, parts]) => <button key={k} type="button" onClick={() => ask({ q: t(`sr.q${k}`), a: t(`sr.a${k}`, { v: sum }), parts })}>{t(`sr.q${k}`)}</button>)}</div></section>
}

/** 실제 차량: 검수 결과를 정해진 기준으로 정리한다. AI가 쓴 글이 아니므로 AI라고 적지 않는다 */
function Guide({ d, spots, w, sum, advice, go }: { d: Row; spots: Spot[]; w: Words; sum: string; advice: number; go: (p: Part) => void }) {
  const { t, lang } = useApp(), c = d.report.content, tr = textsIn(d, lang)
  const fine = spots.filter((s) => s.level === 'ok'), miss = spots.filter((s) => s.items.some((x) => x.level === 'unknown'))
  const jump = (list: Spot[]) => <div className="jump">{list.map((s) => <button key={s.part} type="button" onClick={() => go(s.part)}><Rotate3d size={16} aria-hidden /> {w.part(s.part)}</button>)}</div>
  return <section className="ai"><h2><ClipboardCheck size={24} aria-hidden /> {t('sr.guide')}</h2><p className="advice">{t(`sr.adv_${advice}`)}</p>
    {sum && <p>{t('sr.g_cost')} <b>{sum}</b></p>}{miss.length > 0 && <div className="pts"><h3>{t('sr.g_miss')}</h3>{jump(miss)}</div>}
    {c.summary && <div className="pts"><h3>{t('cr.opinion')}</h3><Said text={c.summary} tr={tr?.summary} from={c.lang} /></div>}{fine.length > 0 && <details><summary>{t('sr.g_ok')} ({fine.length})</summary>{jump(fine)}</details>}<p className="small muted">{t('sr.guide_d')}</p></section>
}

type Shared = { src: (id: string) => string; onReport: () => void }
/** shared: 링크를 받은 사람의 화면. 전문가와 예약으로 가는 길이 없고 사진은 그 링크의 주소로만 연다 */
function Room({ d, shared }: { d: Row; shared?: Shared }) {
  const { t, L, lang, money, date } = useApp()
  const r = d.report, c = r.content, room = d.showroom, v = c.inspected_vehicle, b = d.booking as Row | undefined, src = shared?.src ?? fileUrl, ev = v.fuel === 'ev', notes = textsIn(d, lang)?.notes ?? null
  const spots = useMemo(() => showroomOf(c.sections, room.spots), [c, room]), n = useMemo(() => tally(c.sections), [c]), at = useMemo(() => new Map(spots.map((s) => [s.part, s])), [spots])
  const [mode, setMode] = useState<Mode>('all'), [part, setPart] = useState<Part | null>(null), [level, setLevel] = useState<Level | null>(null), [color, setColor] = useState<string>(room.color ?? room.model?.color ?? 'silver'), [talk, setTalk] = useState<Talk[]>([]), [all, setAll] = useState(false), [full, setFull] = useState(false), [aim, setAim] = useState(0)
  const top = useRef<HTMLDivElement>(null), pc = usePc(), model = (room.model ?? null) as Row | null
  // 이용 통계. 미리보기는 세지 않는다
  const place: Place = shared ? 'shared' : b ? 'own' : 'example', off = !!d.preview, note = useCallback((name: Parameters<typeof seen>[1], more = {}) => { if (!off) seen(place, name, { ...(place === 'own' ? { booking: b!.id } : {}), ...(model ? { model: model.id } : {}), ...more }) }, [off, place, b, model])
  useEffect(() => {
    if (off) return
    note('open'); if (place === 'example') tried()
    let since = performance.now(); const leave = () => { if (document.hidden) { const ms = Math.round(performance.now() - since); if (ms > 1000) note('leave', { ms: Math.min(ms, 36e5) }) } else since = performance.now() }
    document.addEventListener('visibilitychange', leave); return () => { document.removeEventListener('visibilitychange', leave); const ms = Math.round(performance.now() - since); if (!document.hidden && ms > 1000) note('leave', { ms: Math.min(ms, 36e5) }) }
  }, [note, off, place])
  useEffect(() => { if (part) note('part', { part }) }, [part, note])
  const both = (x: [number, number] | null) => (x ? (x[0] === x[1] ? money(x[0]) : `${x[0].toLocaleString('vi-VN')} ~ ${money(x[1])}`) : '')
  const w: Words = { part: (p) => t(ev && p === 'engine' ? 'sr.v_ev' : ev && p === 'transmission' ? 'sr.p_reducer' : `sr.p_${p}`), name: (i) => L(i, 'name'), brief: (i) => [i.phrases.map((p) => say(p, lang)).join(', '), (c.lang !== lang && notes?.[i.code]) || i.note].filter(Boolean).join(' · '), range: (i) => both(costOf(i)) }
  const hero = ['cover', 'front', 'left', 'right', 'rear'].map((k) => c.base_photos.find((p: Row) => p.item === k)?.file).find(Boolean) as string | undefined
  const still = { src: d.example ? (room.photo ? src(room.photo) : v.model === 'Vios' ? vios : undefined) : hero && src(hero), note: t(d.example ? 'sr.photos_d' : hero ? 'sr.photos_real' : 'sr.photos_none'), sample: !!d.example }
  const sum = both(digest(c.sections).cost)
  // 표시할 부위: 전체에서는 살펴볼 곳만, 묶음에서는 정상도 함께
  const shown = useMemo(() => {
    const keep = level ? spots.filter((s) => s.items.some((x) => x.level === level)) : mode === 'faults' ? spots.filter((s) => BAD.includes(s.level)) : mode === 'all' || mode === 'photos' ? spots.filter((s) => s.level !== 'ok') : spots.filter((s) => VIEW_PARTS[mode].includes(s.part))
    const list = keep.map((s) => s.part); return part && at.has(part) && !list.includes(part) ? [...list, part] : list
  }, [spots, level, mode, part, at])
  const tint = useMemo(() => (level && level !== 'ok' ? new Map(spots.filter((s) => s.items.some((x) => x.level === level)).map((s) => [s.part, TONE[level]])) : mode === 'faults' ? new Map(spots.filter((s) => BAD.includes(s.level)).map((s) => [s.part, TONE[s.level]])) : null), [spots, mode, level])
  const show = useCallback(() => { if (!full) (pc ? top.current : top.current?.querySelector('.showcar'))?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, [full, pc])
  const go = useCallback((p: Part) => { setMode((m) => (m === 'faults' ? m : 'all')); setPart(p); setAim((n) => n + 1); show() }, [show])
  const pick = useCallback((p: Part) => { if (at.has(p)) { setPart(p); setAim((n) => n + 1); if (!pc) show() } }, [at, pc, show]), close = useCallback(() => setPart(null), [])
  const view = (m: Mode) => { if (m === 'faults') note('faults'); setPart(null); setLevel(null); setMode(m); setAim((n) => n + 1) }
  const filter = (l: Level) => { const next = level === l ? null : l; setPart(null); setAll(false); setLevel(next); setMode(next && next !== 'ok' ? 'faults' : 'all') }
  const ask = (x: Talk) => setTalk((o) => [...o, x])
  const askPart = (s: Spot) => {
    const name = w.part(s.part), look = s.items.filter((x) => x.level !== 'ok')
    ask({ q: t('sr.qp', { v: name }), a: look.length ? t('sr.ap', { v: look.map((x) => [w.name(x.item), w.brief(x.item)].filter(Boolean).join(': ')).join('. ') }) : t('sr.ap_ok', { v: name, n: s.items.length }), parts: [s.part] })
    setFull(false); setTimeout(() => document.getElementById('chat')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60)
  }
  // 목록: 고른 상태만. 고르지 않았으면 결함을 위험한 순서로
  const found = useMemo(() => { const seen = new Map<string, { f: Found; parts: Part[] }>(); for (const s of spots) for (const f of s.items) if (level ? f.level === level : BAD.includes(f.level)) { const o = seen.get(f.item.code); if (o) o.parts.push(s.part); else seen.set(f.item.code, { f, parts: [s.part] }) } return [...seen.values()].sort((a, b) => LEVELS.indexOf(a.f.level) - LEVELS.indexOf(b.f.level)) }, [spots, level])
  const list = all ? found : found.slice(0, 8), advice = adviceOf(c.result.grade, n), now = part ? at.get(part) : undefined
  const points = (k: string, items: [string, Part?][]) => <div className={'pts ' + k}><h3>{t(`sr.ai_${k}`)}</h3><ul>{items.map(([x, p]) => <li key={x}><span>{t(`sr.ai_${x}`, { v: sum })}</span>{p && <button type="button" className="link" onClick={() => go(p)}>{t('sr.in3d')}</button>}</li>)}</ul></div>
  const seeResult = <><FileText size={20} aria-hidden /> {t('sr.see_result')}</>, results = useRef<HTMLElement>(null)
  return <div className="showroom">
    <div className="sleft"><header className="carhead"><div className="cname"><h2>{carTitle(v)} {v.year}</h2><span className="okchip"><Check size={16} strokeWidth={2.6} aria-hidden /> {t('sr.done')}</span></div><p>{[c.odometer != null && `${c.odometer.toLocaleString(LOCALE[lang])} km`, t(`fuel.${v.fuel}`), room.gear && t(`sr.gear_${room.gear}`), room.color && t(`sr.c_${room.color}`)].filter(Boolean).join(' · ')}</p>
      <dl><div><dt>{t('sr.date')}</dt><dd>{date(c.inspected_at)}</dd></div>{!shared && <div><dt>{t('sr.city')}</dt><dd>{room.city ? t(`ck.city_${room.city.toLowerCase()}`) : L(room, 'region')}</dd></div>}{room.price && <div><dt>{t('sr.price')}</dt><dd>{money(room.price)}</dd></div>}</dl></header>
      <div className="stagebox" ref={top}><div className="views" role="group" aria-label={t('sr.views')}>{VIEWS.filter((m) => m !== 'faults').map((m) => <button key={m} type="button" aria-pressed={mode === m || (m === 'all' && mode === 'faults')} onClick={() => view(m)}>{t(`sr.v_${m === 'engine' && ev ? 'ev' : m}`)}</button>)}</div>
        <Car model={model} onLoad={(ok, ms) => note(ok ? 'ready' : 'failed', ok ? { ms } : {})} w={w} still={still} aim={aim} full={full} setFull={setFull} spots={spots} shown={shown} mode={mode} part={part} tint={part ? null : tint} color={color} setColor={setColor} onPick={pick} onReset={() => view('all')} onFaults={(on) => view(on ? 'faults' : 'all')} sheet={now && <Detail src={src} s={now} d={d} w={w} onClose={close} onAsk={d.example ? () => { setPart(null); askPart(now) } : undefined} />} />
        <ul className="legend">{(['caution', 'repair', 'danger', 'unknown'] as Level[]).filter((l) => l !== 'danger' || n.danger).map((l) => <li key={l}><Dot l={l} /> {t(`sr.l_${l}`)}</li>)}</ul>
        <details className="kind"><summary><Info size={17} aria-hidden /> <span>{t('sr.differs', { v: model ? t(model.kind === 'own' ? 'sr.kind_own' : `sr.body_${model.body}`, { v: carTitle(v) }) : t('sr.kind_common') })}{b && !room.color && (!model || model.conf.paint) && ` ${t('sr.no_color', { v: t(`sr.c_${model?.color ?? 'silver'}`) })}`}{b && room.color && model && !model.conf.paint && ` ${t('sr.no_paint')}`}</span></summary><p>{t(model?.kind === 'own' ? 'sr.kind_own_d' : model && b ? 'sr.kind_body_d' : b ? 'sr.kind_real' : 'sr.kind_d')}</p></details>
        <div className="see2"><button type="button" className="btn alt" onClick={() => view(mode === 'photos' ? 'all' : 'photos')}>{mode === 'photos' ? <><Rotate3d size={20} aria-hidden /> {t('sr.see_3d')}</> : <><Camera size={20} aria-hidden /> {t('sr.see_photos')}</>}</button>
          {shared ? <button type="button" className="btn" onClick={shared.onReport}>{seeResult}</button> : d.preview ? <button type="button" className="btn" onClick={() => results.current?.scrollIntoView({ block: 'center' })}>{seeResult}</button> : <Link className="btn" to={b ? `/bookings/${b.id}/report` : '/example'}>{seeResult}</Link>}</div></div></div>
    <div className="sright">
      {n.danger > 0 && <p className="alarm" role="alert"><OctagonAlert size={22} aria-hidden /> {t('sr.danger', { n: n.danger })}</p>}
      <section ref={results}><h2>{t('sr.result')}</h2><p className="small muted">{t('sr.result_d')}</p><div className="counts">{(['ok', 'caution', 'repair', 'danger', 'unknown'] as Level[]).map((l) => <button key={l} type="button" className={l} aria-pressed={level === l} disabled={!n[l]} onClick={() => filter(l)}><Dot l={l} /><b>{n[l]}</b><span>{t(`sr.l_${l}`)}</span></button>)}</div></section>
      <section className="scorebox"><h2>{t('sr.score')}</h2><GradeMark r={c.result} brief /></section>
      {b ? <Guide d={d} spots={spots} w={w} sum={sum} advice={advice} go={go} /> : <section className="ai"><h2><Sparkles size={24} aria-hidden /> {t('sr.ai')}</h2><small className="muted">{t('sr.ai_sample')}</small><p className="advice">{t(`sr.adv_${advice}`)}</p><p>{t('sr.ai_lead')}</p>
        {points('good', [['good1', 'engine'], ['good2', 'transmission'], ['good3', 'aircon']])}{points('before', [['before1', 'tire_fl'], ['before2', 'door_fl'], ['before3', 'underbody']])}
        <details><summary>{t('sr.ai_open')}</summary>{points('bad', [['bad1', 'tire_fr'], ['bad2', 'door_fl'], ['bad3', 'windshield']])}{points('safe', [['safe1', 'tire_fl']])}{points('after', [['after1', 'tire_fl'], ['after2', 'battery']])}{points('deal', [['deal1']])}{points('miss', [['miss1', 'underbody']])}</details><p className="small muted">{t('sr.ai_note')}</p></section>}
      <section className="founds"><h2>{level ? t('sr.list', { v: t(`sr.l_${level}`) }) : t('sr.found')} <small>{found.length}</small></h2>{list.length ? <ul>{list.map(({ f, parts }) => <li key={f.item.code}><button type="button" onClick={() => go(parts[0]!)} aria-label={`${w.name(f.item)}, ${t(`sr.l_${f.level}`)}, ${t('sr.in3d')}`}><Dot l={f.level} size={17} /><span><b>{w.name(f.item)}</b>{w.brief(f.item) && <span className="brief">{w.brief(f.item)}</span>}<span className="where">{parts.map((p) => w.part(p)).join(', ')}</span></span><Rotate3d size={20} aria-hidden /></button></li>)}</ul> : <p>{t('sr.list_none')}</p>}
        {!all && found.length > list.length && <button type="button" className="btn alt" onClick={() => setAll(true)}>{t('sr.more', { n: found.length - list.length })}</button>}</section>
      {b && c.base_photos.length > 0 && <section><h2><Camera size={24} aria-hidden /> {t('sr.shots')} <small>{c.base_photos.length}</small></h2><div className="carshots">{c.base_photos.map((p: Row) => <a key={p.file} href={src(p.file)} target="_blank" rel="noopener"><img src={src(p.file)} alt="" loading="lazy" /><span>{t(p.item === 'engine' && ev ? 'cr.p_frunk' : `cr.p_${p.item}`)}</span></a>)}</div><Missed list={c.skipped} /></section>}
      {!b && <Chat w={w} sum={sum} talk={talk} ask={ask} go={go} />}
      {shared ? <button type="button" className="btn wide" onClick={shared.onReport}><FileText size={20} aria-hidden /> {t('sr.report')}</button> : !d.preview && <Link className="btn wide" to={b ? `/bookings/${b.id}/report` : '/example'}><FileText size={20} aria-hidden /> {t('sr.report')}</Link>}
      {b && !shared && !d.preview && <ShareButton id={b.id} />}
      {d.preview || shared ? null : b ? <section className="fact"><Face e={{ photo: b.expert_photo }} /><div><h2>{t('sr.pro')}: {b.expert_name}</h2><div className="plinks"><Link className="link" to={`/experts/${b.expert_id}`}>{t('sr.expert')} <ArrowRight size={16} aria-hidden /></Link>{b.can_review && <Link className="link" to={`/bookings/${b.id}#review`}>{t('cv.write')} <ArrowRight size={16} aria-hidden /></Link>}</div></div></section>
        : <section className="fact"><i><UserRound size={26} aria-hidden /></i><div><h2>{t('sr.pro')}: {t('sr.pro_name')}</h2><p className="small muted">{t('sr.pro_d')}</p><Link className="link" to="/experts">{t('ck.find')} <ArrowRight size={16} aria-hidden /></Link></div></section>}
    </div></div>
}
/** 주소에 예약이 있으면 그 예약의 쇼룸, 없으면 예시 */
export default function Showroom() {
  const { id } = useParams(), { t } = useApp()
  return <Page title={t('sr.title')} sub={id ? '' : t('sr.sub')} tag={id ? undefined : t('sr.badge')}><Load q={useApi(id ? `/check/bookings/${id}/showroom` : '/check/example')}>{(d) => <Room key={id ?? ''} d={d} />}</Load></Page>
}
/** 관리자가 보는 고객의 쇼룸 */
export const AdminRoom = ({ d }: { d: Row }) => <Room d={d} />
/** 전문가가 발행하기 전에 보는 고객의 쇼룸 */
export function ShowroomPreview() { const { id } = useParams(), { t } = useApp(); return <Page title={t('ci.see_room')} sub={t('ci.see_note')}><Load q={useApi(`/check/pro/bookings/${id}/inspection/preview`)}>{(d) => <Room d={d} />}</Load></Page> }
/** 공유 링크로 받은 쇼룸 */
export function SharedRoom({ d, ...shared }: { d: Row } & Shared) { const own = useMemo(() => ({ ...d, booking: {} }), [d]); return <Room d={own} shared={shared} /> }
