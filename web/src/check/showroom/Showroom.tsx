// AI 3D 쇼룸. 리포트와 같은 자료를 받아 차의 부위에 붙인다. 지금은 예시 차량만 연다.
import { ArrowRight, Box, Check, CircleQuestionMark, Eye, EyeOff, FileText, Maximize, MessageCircle, Minimize, Minus, OctagonAlert, Plus, Rotate3d, RotateCcw, Sparkles, TriangleAlert, UserRound, Wrench, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { carTitle } from '../../../../shared/check.ts'
import { costOf, digest, type ReportItem } from '../../../../shared/inspection.ts'
import { adviceOf, LEVELS, showroomOf, tally, VIEW_PARTS, VIEWS, type Found, type Level, type Part, type Spot, type View } from '../../../../shared/showroom.ts'
import { useApi, useApp, type Row } from '../../lib.tsx'
import { Page } from '../../shell.tsx'
import { Load } from '../../ui.tsx'
import { PartImage } from '../parts.tsx'
import vios from '../parts/vios.webp'
import { usePc } from '../Pc.tsx'
import { GradeMark, Said } from '../Report.tsx'
import sedan from './sedan.glb?url'
import type { Stage } from './stage.ts'
import './showroom.css'

const ICON: Record<Level, ComponentType<{ size?: number; strokeWidth?: number }>> = { ok: Check, caution: TriangleAlert, repair: Wrench, danger: OctagonAlert, unknown: CircleQuestionMark }
const TONE: Record<Level, string> = { ok: '#1b8f52', caution: '#e0a100', repair: '#ea6f12', danger: '#d3302a', unknown: '#7d8798' }
const BAD: Level[] = ['danger', 'repair', 'caution']
const COLORS = { white: '#fff', silver: '#b4b8bd', gray: '#5d6268', black: '#15171a', red: '#97151a', blue: '#173f80' } as const
const Dot = ({ l, size = 15 }: { l: Level; size?: number }) => { const I = ICON[l]; return <i className={'lv ' + l} aria-hidden><I size={size} strokeWidth={2.4} /></i> }
type Mode = View | 'photos'
type Words = { name: (i: ReportItem) => string; brief: (i: ReportItem) => string; range: (i: ReportItem) => string }

/** 3D 차와 그 위의 표시. 3D를 열 수 없으면 사진을 보인다 */
function Car({ spots, shown, mode, part, tint, color, setColor, onPick, onReset, sheet, full, setFull, aim }: { aim: number; full: boolean; setFull: (on: boolean) => void; spots: Spot[]; shown: Part[]; mode: Mode; part: Part | null; tint: Map<Part, string> | null; color: string; setColor: (c: string) => void; onPick: (p: Part) => void; onReset: () => void; sheet: ReactNode }) {
  const { t } = useApp(), pc = usePc()
  const box = useRef<HTMLDivElement>(null), stage = useRef<Stage | null>(null), els = useRef(new Map<Part, HTMLElement>()), pick = useRef(onPick)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading'), [got, setGot] = useState(0), [pins, setPins] = useState(true), [spin, setSpin] = useState(false), [touched, setTouched] = useState(false)
  pick.current = onPick
  useEffect(() => {
    const stop = new AbortController(); let mine: Stage | undefined
    import('./stage.ts').then((m) => m.openStage(box.current!, sedan, { progress: (n) => !stop.signal.aborted && setGot(Math.floor(n * 100)), pick: (p) => pick.current(p), lost: () => setState('failed') }, stop.signal))
      .then((s) => { if (stop.signal.aborted) return s.dispose(); mine = stage.current = s; setState('ready') }).catch(() => { if (!stop.signal.aborted) setState('failed') })
    return () => { stop.abort(); mine?.dispose(); stage.current = null }
  }, [])
  const ready = state === 'ready'
  useEffect(() => { if (ready) stage.current?.paint(color) }, [ready, color])
  useEffect(() => { if (ready) stage.current?.tint(tint) }, [ready, tint])
  useEffect(() => { if (ready) stage.current?.insets(part && pc ? 352 : 0, part && !pc && full ? Math.round(innerHeight * .42) : 0) }, [ready, part, pc, full])
  useEffect(() => { if (ready && mode !== 'photos') { if (part) stage.current?.focus(part); else stage.current?.view(mode) } }, [ready, mode, part, aim])
  useEffect(() => { if (ready) stage.current?.spin(spin) }, [ready, spin])
  useEffect(() => { if (ready) stage.current?.pins(new Map(pins ? els.current : [])) }, [ready, pins, shown])
  useEffect(() => { document.documentElement.classList.toggle('noscroll', full); const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && full) setFull(false) }; addEventListener('keydown', esc); return () => { removeEventListener('keydown', esc); document.documentElement.classList.remove('noscroll') } }, [full, setFull])
  const tool = (I: ComponentType<{ size?: number }>, name: string, go: () => void, on?: boolean) => <button type="button" aria-label={t(name)} title={t(name)} aria-pressed={on} onClick={go}><I size={20} /></button>
  const level = new Map(spots.map((s) => [s.part, s.level]))
  return <div className={'showcar' + (full ? ' full' : '')} data-state={state}>
    <div className="canvas" ref={box} onPointerDown={() => setTouched(true)} role="group" aria-label={t('sr.stage')}>
      {pins && ready && mode !== 'photos' && <div className="pins">{shown.map((p) => { const l = level.get(p)!; return <button key={p} type="button" ref={(e) => { if (e) els.current.set(p, e); else els.current.delete(p) }} className={'mark3d ' + l} aria-pressed={part === p} aria-label={`${t(`sr.p_${p}`)}, ${t(`sr.l_${l}`)}`} onClick={() => onPick(p)}><Dot l={l} /><span>{t(`sr.p_${p}`)}</span></button> })}</div>}
    </div>
    {state === 'loading' && <div className="load3d" role="status"><Box size={30} strokeWidth={1.6} aria-hidden /><p>{t('sr.loading', { n: got })}</p><progress max={100} value={got} /></div>}
    {(state === 'failed' || mode === 'photos') && <figure className="still"><img src={vios} alt="" /><figcaption>{t(mode === 'photos' ? 'sr.photos_d' : 'sr.failed')}</figcaption></figure>}
    <span className="flag">{t('sr.badge')}</span>
    {ready && mode !== 'photos' && <>
      <div className="tools3d a">{tool(full ? Minimize : Maximize, full ? 'sr.unfull' : 'sr.full', () => setFull(!full))}{tool(pins ? Eye : EyeOff, 'sr.pins', () => setPins(!pins), pins)}{tool(Rotate3d, 'sr.spin', () => setSpin(!spin), spin)}</div>
      <div className="tools3d b">{tool(Plus, 'sr.zoom_in', () => stage.current?.zoom(.78))}{tool(Minus, 'sr.zoom_out', () => stage.current?.zoom(1.28))}{tool(RotateCcw, 'sr.reset', () => { onReset(); setSpin(false) })}</div>
      {!touched && !part && mode === 'all' && <p className="hint" aria-hidden><Rotate3d size={16} /> {t('sr.hint')}</p>}
      <div className="paints" role="group" aria-label={t('sr.paint')}>{Object.entries(COLORS).map(([k, c]) => <button key={k} type="button" style={{ '--c': c } as CSSProperties} aria-label={t(`sr.c_${k}`)} title={t(`sr.c_${k}`)} aria-pressed={color === k} onClick={() => setColor(k)} />)}</div>
    </>}
    {sheet}
  </div>
}

/** 누른 부위의 결과: 휴대폰은 아래, PC는 차 오른쪽 */
function Detail({ s, d, w, onClose, onAsk }: { s: Spot; d: Row; w: Words; onClose: () => void; onAsk: () => void }) {
  const { t, lang } = useApp(), c = d.report.content, head = useRef<HTMLHeadingElement>(null)
  const notes = d.translation?.lang === lang ? d.translation.texts.notes : null, look = s.items.filter((x) => x.level !== 'ok'), ok = s.items.filter((x) => x.level === 'ok')
  useEffect(() => { head.current?.focus({ preventScroll: true }) }, [s.part])
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose() } }; addEventListener('keydown', esc, true); return () => removeEventListener('keydown', esc, true) }, [onClose])
  return <aside className="spot" aria-label={t(`sr.p_${s.part}`)}><header><Dot l={s.level} size={18} /><h2 ref={head} tabIndex={-1}>{t(`sr.p_${s.part}`)}</h2><b className={'lvname ' + s.level}>{t(`sr.l_${s.level}`)}</b><button type="button" className="icon" aria-label={t('sr.close')} onClick={onClose}><X size={22} /></button></header>
    <div className="sbody">{look.map(({ item: i, section, level }) => <article key={i.code}><figure><PartImage item={i.code} group={section} /><figcaption>{t('sr.pic')}</figcaption></figure><div><p className="between"><b>{w.name(i)}</b><span className={'lvname ' + level}>{t(`sr.l_${level}`)}</span></p>{i.phrases.length > 0 && <p>{i.phrases.map((p) => (p as Row)[lang]).join(', ')}</p>}<Said text={i.note} tr={notes?.[i.code]} from={c.lang} />{w.range(i) && <p className="worth">{t('cr.cost_one', { v: w.range(i) })}</p>}</div></article>)}
      {look.length > 0 && d.example && <p className="small muted">{t('cr.shot_example')}</p>}
      {ok.length > 0 && <details open={!look.length}><summary><Dot l="ok" /> {t('sr.oks', { n: ok.length })}</summary><p className="small">{ok.map((x) => w.name(x.item)).join(', ')}</p></details>}</div>
    <button type="button" className="btn alt" onClick={onAsk}><Sparkles size={18} aria-hidden /> {t('sr.ask')}</button></aside>
}

/** 미리 등록한 답. 부위 이름은 버튼이 되어 3D로 이어진다 */
const ANSWERS: [string, Part[]][] = [['1', ['tire_fl', 'underbody']], ['2', ['tire_fl', 'door_fl']], ['3', ['door_fl', 'underbody']], ['4', ['interior', 'underbody']], ['5', ['tire_fl', 'battery']], ['6', ['door_fl', 'underbody']], ['7', ['tire_fl', 'front_bumper', 'door_rr']], ['8', ['underbody']], ['9', ['engine', 'tire_fl', 'door_fl']]]
type Talk = { q: string; a: string; parts: Part[] }
function Chat({ talk, ask, go, sum }: { sum: string; talk: Talk[]; ask: (x: Talk) => void; go: (p: Part) => void }) {
  const { t } = useApp(), end = useRef<HTMLDivElement>(null)
  useEffect(() => { const e = end.current; if (e && talk.length) e.scrollTo({ top: e.scrollHeight, behavior: 'smooth' }) }, [talk.length])
  return <section className="chat" id="chat"><h2><MessageCircle size={24} aria-hidden /> {t('sr.chat')}</h2><p className="small muted">{t('sr.chat_d')}</p>
    {talk.length > 0 && <div className="talk" ref={end} role="log" aria-live="polite" tabIndex={0}>{talk.map((x, n) => <div key={n}><p className="mine2"><span className="sr">{t('sr.you')}: </span>{x.q}</p><div className="reply"><Sparkles size={18} aria-hidden /><div><p>{x.a}</p><div className="jump">{x.parts.map((p) => <button key={p} type="button" onClick={() => go(p)}><Rotate3d size={16} aria-hidden /> {t(`sr.p_${p}`)}</button>)}</div></div></div></div>)}</div>}
    <div className="asks">{ANSWERS.filter(([k]) => !talk.some((x) => x.q === t(`sr.q${k}`))).map(([k, parts]) => <button key={k} type="button" onClick={() => ask({ q: t(`sr.q${k}`), a: t(`sr.a${k}`, { v: sum }), parts })}>{t(`sr.q${k}`)}</button>)}</div></section>
}

function Room({ d }: { d: Row }) {
  const { t, L, lang, money, date } = useApp()
  const r = d.report, c = r.content, room = d.showroom, v = c.inspected_vehicle, notes = d.translation?.lang === lang ? d.translation.texts.notes : null
  const spots = useMemo(() => showroomOf(c.sections, room.spots), [c, room]), n = useMemo(() => tally(c.sections), [c]), at = useMemo(() => new Map(spots.map((s) => [s.part, s])), [spots])
  const [mode, setMode] = useState<Mode>('all'), [part, setPart] = useState<Part | null>(null), [level, setLevel] = useState<Level | null>(null), [color, setColor] = useState<string>(room.color), [talk, setTalk] = useState<Talk[]>([]), [all, setAll] = useState(false), [full, setFull] = useState(false), [aim, setAim] = useState(0)
  const top = useRef<HTMLDivElement>(null)
  const both = (x: [number, number] | null) => (x ? (x[0] === x[1] ? money(x[0]) : `${x[0].toLocaleString('vi-VN')} ~ ${money(x[1])}`) : '')
  const w: Words = { name: (i) => L(i, 'name'), brief: (i) => [i.phrases.map((p) => (p as Row)[lang]).join(', '), (c.lang !== lang && notes?.[i.code]) || i.note].filter(Boolean).join(' · '), range: (i) => both(costOf(i)) }
  const sum = both(digest(c.sections).cost)
  // 표시할 부위: 전체에서는 살펴볼 곳만, 묶음에서는 정상도 함께
  const shown = useMemo(() => {
    const keep = level ? spots.filter((s) => s.items.some((x) => x.level === level)) : mode === 'faults' ? spots.filter((s) => BAD.includes(s.level)) : mode === 'all' || mode === 'photos' ? spots.filter((s) => s.level !== 'ok') : spots.filter((s) => VIEW_PARTS[mode].includes(s.part))
    const list = keep.map((s) => s.part); return part && at.has(part) && !list.includes(part) ? [...list, part] : list
  }, [spots, level, mode, part, at])
  const tint = useMemo(() => (level && level !== 'ok' ? new Map(spots.filter((s) => s.items.some((x) => x.level === level)).map((s) => [s.part, TONE[level]])) : mode === 'faults' ? new Map(spots.filter((s) => BAD.includes(s.level)).map((s) => [s.part, TONE[s.level]])) : null), [spots, mode, level])
  const show = useCallback(() => { if (!full) top.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, [full])
  const go = useCallback((p: Part) => { setMode((m) => (m === 'faults' ? m : 'all')); setPart(p); setAim((n) => n + 1); show() }, [show])
  const pick = useCallback((p: Part) => { if (at.has(p)) { setPart(p); setAim((n) => n + 1) } }, [at]), close = useCallback(() => setPart(null), [])
  const view = (m: Mode) => { setPart(null); setLevel(null); setMode(m); setAim((n) => n + 1) }
  const filter = (l: Level) => { const next = level === l ? null : l; setPart(null); setAll(false); setLevel(next); setMode(next && next !== 'ok' ? 'faults' : 'all') }
  const ask = (x: Talk) => setTalk((o) => [...o, x])
  const askPart = (s: Spot) => {
    const name = t(`sr.p_${s.part}`), look = s.items.filter((x) => x.level !== 'ok')
    ask({ q: t('sr.qp', { v: name }), a: look.length ? t('sr.ap', { v: look.map((x) => [w.name(x.item), w.brief(x.item)].filter(Boolean).join(': ')).join('. ') }) : t('sr.ap_ok', { v: name, n: s.items.length }), parts: [s.part] })
    setFull(false); setTimeout(() => document.getElementById('chat')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60)
  }
  // 목록: 고른 상태만. 고르지 않았으면 결함을 위험한 순서로
  const found = useMemo(() => { const seen = new Map<string, { f: Found; parts: Part[] }>(); for (const s of spots) for (const f of s.items) if (level ? f.level === level : BAD.includes(f.level)) { const o = seen.get(f.item.code); if (o) o.parts.push(s.part); else seen.set(f.item.code, { f, parts: [s.part] }) } return [...seen.values()].sort((a, b) => LEVELS.indexOf(a.f.level) - LEVELS.indexOf(b.f.level)) }, [spots, level])
  const list = all ? found : found.slice(0, 8), advice = adviceOf(c.result.grade, n), now = part ? at.get(part) : undefined
  const points = (k: string, items: [string, Part?][]) => <div className={'pts ' + k}><h3>{t(`sr.ai_${k}`)}</h3><ul>{items.map(([x, p]) => <li key={x}><span>{t(`sr.ai_${x}`, { v: sum })}</span>{p && <button type="button" className="link" onClick={() => go(p)}>{t('sr.in3d')}</button>}</li>)}</ul></div>
  return <div className="showroom">
    <div className="sleft"><header className="carhead"><h2>{carTitle(v)} {v.year}</h2><p>{[`${c.odometer.toLocaleString(lang === 'ko' ? 'ko-KR' : 'vi-VN')} km`, t(`fuel.${v.fuel}`), room.gear && t(`sr.gear_${room.gear}`), t(`sr.c_${room.color}`)].filter(Boolean).join(' · ')}</p>
      <dl><div><dt><Check size={16} strokeWidth={2.6} aria-hidden /> {t('sr.done')}</dt><dd>{date(c.inspected_at)}</dd></div><div><dt>{t('sr.city')}</dt><dd>{t(`ck.city_${room.city.toLowerCase()}`)}</dd></div>{room.price && <div><dt>{t('sr.price')}</dt><dd>{money(room.price)}</dd></div>}</dl></header>
      <div className="stagebox" ref={top}><div className="views" role="group" aria-label={t('sr.views')}>{([...VIEWS, 'photos'] as Mode[]).map((m) => <button key={m} type="button" aria-pressed={mode === m && !level} onClick={() => view(m)}>{t(`sr.v_${m === 'engine' && v.fuel === 'ev' ? 'ev' : m}`)}</button>)}</div>
        <Car aim={aim} full={full} setFull={setFull} spots={spots} shown={shown} mode={mode} part={part} tint={part ? null : tint} color={color} setColor={setColor} onPick={pick} onReset={() => view('all')} sheet={now && <Detail s={now} d={d} w={w} onClose={close} onAsk={() => { setPart(null); askPart(now) }} />} />
        <p className="kind"><b>{t('sr.kind_common')}</b> {t('sr.kind_d')}</p></div></div>
    <div className="sright">
      {n.danger > 0 && <p className="alarm" role="alert"><OctagonAlert size={22} aria-hidden /> {t('sr.danger', { n: n.danger })}</p>}
      <section><h2>{t('sr.result')}</h2><p className="small muted">{t('sr.result_d')}</p><div className="counts">{(['ok', 'caution', 'repair', 'danger', 'unknown'] as Level[]).map((l) => <button key={l} type="button" className={l} aria-pressed={level === l} disabled={!n[l]} onClick={() => filter(l)}><Dot l={l} /><b>{n[l]}</b><span>{t(`sr.l_${l}`)}</span></button>)}</div></section>
      <section className="scorebox"><h2>{t('sr.score')}</h2><GradeMark r={c.result} brief /></section>
      <section className="ai"><h2><Sparkles size={24} aria-hidden /> {t('sr.ai')}</h2><small className="muted">{t('sr.ai_sample')}</small><p className="advice">{t(`sr.adv_${advice}`)}</p><p>{t('sr.ai_lead')}</p>
        {points('good', [['good1', 'engine'], ['good2', 'transmission'], ['good3', 'aircon']])}{points('before', [['before1', 'tire_fl'], ['before2', 'door_fl'], ['before3', 'underbody']])}
        <details><summary>{t('sr.ai_open')}</summary>{points('bad', [['bad1', 'tire_fr'], ['bad2', 'door_fl'], ['bad3', 'windshield']])}{points('safe', [['safe1', 'tire_fl']])}{points('after', [['after1', 'tire_fl'], ['after2', 'battery']])}{points('deal', [['deal1']])}{points('miss', [['miss1', 'underbody']])}</details><p className="small muted">{t('sr.ai_note')}</p></section>
      <section className="founds"><h2>{level ? t('sr.list', { v: t(`sr.l_${level}`) }) : t('sr.found')} <small>{found.length}</small></h2>{list.length ? <ul>{list.map(({ f, parts }) => <li key={f.item.code}><button type="button" onClick={() => go(parts[0]!)} aria-label={`${w.name(f.item)}, ${t(`sr.l_${f.level}`)}, ${t('sr.in3d')}`}><Dot l={f.level} size={17} /><span><b>{w.name(f.item)}</b>{w.brief(f.item) && <span className="brief">{w.brief(f.item)}</span>}<span className="where">{parts.map((p) => t(`sr.p_${p}`)).join(', ')}</span></span><Rotate3d size={20} aria-hidden /></button></li>)}</ul> : <p>{t('sr.list_none')}</p>}
        {!all && found.length > list.length && <button type="button" className="btn alt" onClick={() => setAll(true)}>{t('sr.more', { n: found.length - list.length })}</button>}</section>
      <Chat sum={sum} talk={talk} ask={ask} go={go} />
      <Link className="btn wide" to="/example"><FileText size={20} aria-hidden /> {t('sr.report')}</Link>
      <section className="fact"><i><UserRound size={26} aria-hidden /></i><div><h2>{t('sr.pro')}: {t('sr.pro_name')}</h2><p className="small muted">{t('sr.pro_d')}</p><Link className="link" to="/experts">{t('ck.find')} <ArrowRight size={16} aria-hidden /></Link></div></section>
    </div></div>
}
export default function Showroom() { const { t } = useApp(); return <Page title={t('sr.title')} sub={t('sr.sub')}><Load q={useApi('/check/example')}>{(d) => <Room d={d} />}</Load></Page> }
