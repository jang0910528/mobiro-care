// 3D 모델 맞추기: 방향과 길이, 색을 바꿀 재질, 부위 연결, 표시 자리, 여닫기, 이용 허락
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { BODIES, COLORS, guessParts, OPENABLE, PARTS, VIEWS, type Part, type View } from '../../../shared/showroom.ts'
import type { Fit, Stage } from '../check/showroom/stage.ts'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Load } from '../ui.tsx'
import { upGlb } from './showrooms.tsx'
import { H } from './ui.tsx'
import './showrooms.css'

/** DB를 거치면 키의 순서가 바뀌므로 차례를 맞춰 비교한다 */
const flat = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v))
type Hit = { names: string[]; at: [number, number, number]; out: [number, number, number] }
/** 맞춘 값이 바뀔 때마다 고객이 볼 무대를 다시 연다 */
function Look({ data, conf, color, view, focus, onReady, onHit }: { data: ArrayBuffer; conf: Fit; color: string; view: View; focus: Part | null; onReady: (s: Stage | null) => void; onHit: (h: Hit) => void }) {
  const { t } = useApp(), box = useRef<HTMLDivElement>(null), [stage, setStage] = useState<Stage | null>(null), [bad, setBad] = useState(false), hit = useRef(onHit), done = useRef(onReady), key = JSON.stringify(conf), pin = useRef<HTMLElement>(null)
  hit.current = onHit; done.current = onReady
  useEffect(() => {
    const stop = new AbortController(); let mine: Stage | undefined; setBad(false)
    const wait = setTimeout(() => import('../check/showroom/stage.ts').then((m) => m.openStage(box.current!, data, { progress: () => {}, pick: () => {}, lost: () => setBad(true), hit: (h) => hit.current(h) }, stop.signal, JSON.parse(key))).then((s) => { if (stop.signal.aborted) return s.dispose(); mine = s; setStage(s); done.current(s) }).catch(() => { if (!stop.signal.aborted) { setBad(true); done.current(null) } }), 150)
    return () => { clearTimeout(wait); stop.abort(); mine?.dispose(); setStage(null) }
  }, [data, key])
  useEffect(() => { stage?.paint(color) }, [stage, color])
  useEffect(() => { if (focus) { stage?.focus(focus); stage?.pins(new Map(pin.current ? [[focus, pin.current]] : [])) } else { stage?.pins(new Map()); stage?.view(view) } }, [stage, view, focus])
  return <div className="sastage" data-state={bad ? 'failed' : stage ? 'ready' : 'loading'}><div className="canvas" ref={box}>{focus && <i className="sapin" ref={pin} aria-hidden />}</div>{(bad || !stage) && <p role="status">{t(bad ? 'sa.load_bad' : 'loading')}</p>}</div>
}

export function ModelEdit() {
  const { id = '' } = useParams(), { t } = useApp(), q = useApi<Row[]>('/admin/check/3d'), cat = useApi('/admin/check/prices')
  return <Load q={q}>{(all: Row[]) => { const m = all.find((x) => x.id === id); return m && cat.data ? <Editor key={id + m.file_id} m={m} cars={cat.data.models} reload={q.reload} /> : m ? <p className="state">{t('loading')}</p> : <p className="state">{t('err.not_found')}</p> }}</Load>
}
function Editor({ m, cars, reload }: { m: Row; cars: Row[]; reload: () => void }) {
  const { t, toast } = useApp(), nav = useNavigate(), { busy, run } = useAction(), locked = !!m.activated_at, file = useRef<HTMLInputElement>(null)
  const [data, setData] = useState<ArrayBuffer | null>(null), [conf, setConf] = useState<Fit>(m.conf), [length, setLength] = useState(String(m.conf.length)), [stage, setStage] = useState<Stage | null>(null), [view, setView] = useState<View>('all'), [part, setPart] = useState<Part | null>(null), [color, setColor] = useState<string>(m.color), [aim, setAim] = useState(false), [hit, setHit] = useState<Hit | null>(null), [bad, setBad] = useState(false)
  useEffect(() => { fetch(`/api/check/3d/${m.id}.glb`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error()))).then(setData).catch(() => setBad(true)) }, [m.id])
  const change = (over: Partial<Fit>) => setConf((c) => ({ ...c, ...over })), names = stage?.names ?? [], mats = stage?.mats ?? []
  const onHit = useCallback((h: Hit) => { setHit(h); if (aim && part && !locked) { setConf((c) => ({ ...c, spots: { ...c.spots, [part]: { at: h.at, out: h.out } } })); setAim(false) } }, [aim, part, locked])
  const link = (p: Part, name: string) => setConf((c) => { const parts = { ...c.parts }, spots = { ...c.spots }; if (name) parts[p] = name; else delete parts[p]; delete spots[p]; return { ...c, parts, spots, open: name ? c.open : c.open.filter((x) => x !== p) } })
  // 표시 자리는 돌리고 크기를 맞춘 값이라, 방향을 바꾸면 비우고 길이를 바꾸면 같은 비율로 옮긴다
  const resize = () => { const n = Number(length); if (n >= 2 && n <= 8 && n !== conf.length) { const k = n / conf.length; change({ length: n, spots: Object.fromEntries(Object.entries(conf.spots).map(([p, s]) => [p, { ...s!, at: s!.at.map((x) => x * k) as [number, number, number] }])) }) } else setLength(String(conf.length)) }
  const act = (a: 'on' | 'off' | 'copy') => run(async () => { const r = await api('POST', `/admin/check/3d/${m.id}/${a}`); toast(t('ok.saved')); if (a === 'copy') nav('/check/showrooms/model/' + r.id); reload() })
  // 이름 없는 조각보다 사람이 붙인 이름을 먼저 고른다
  const hitName = hit && (hit.names.find((x) => !/^(mesh|object|node|group)?_?\d*$/i.test(x)) ?? hit.names[0])
  const linked = Object.keys(conf.parts).length, dirty = flat(conf) !== flat(m.conf)
  return <><H title={`${m.name} v${m.version}`}><Btn kind="line" onClick={() => nav('/check/showrooms?tab=models')}>{t('sa.t_models')}</Btn></H>
    <div className="split saact"><p><b className={'sastate ' + (m.status === 'active' ? 'ready' : 'wait')}>{t(`sa.m_${m.status}`)}</b> {t('sa.file_v', { mb: (m.info.size / 1e6).toFixed(1), f: m.info.faces.toLocaleString('vi-VN') })}</p>
      <span>{m.status === 'active' ? <Btn kind="line" busy={busy} onClick={() => confirm(t('sa.off_ask')) && act('off')}>{t('sa.off')}</Btn> : <Btn busy={busy} onClick={() => (dirty ? toast(t('sa.save_first'), true) : confirm(t('sa.on_ask')) && act('on'))}>{t('sa.on')}</Btn>}{locked ? <Btn kind="line" busy={busy} onClick={() => act('copy')}>{t('sa.copy')}</Btn> : <><Btn kind="line" busy={busy} onClick={() => file.current?.click()}>{t('sa.swap')}</Btn><Btn kind="line" busy={busy} onClick={() => confirm(t('sa.drop_ask')) && run(async () => { await api('DELETE', '/admin/check/3d/' + m.id); nav('/check/showrooms?tab=models') })}>{t('delete')}</Btn></>}</span></div>
    <input ref={file} type="file" accept=".glb" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => { await upGlb(`/admin/check/3d/${m.id}/file`, f); toast(t('ok.saved')); reload() }) }} />
    {locked && <p className="note">{t('sa.locked')}</p>}{m.lack.length > 0 && m.status !== 'active' && <p className="note warn">{t('sa.need', { v: m.lack.map((x: string) => t(`sa.lack_${x}`)).join(', ') })}</p>}{m.info.size > 4e6 && <p className="note">{t('sa.heavy')}</p>}
    <div className="samodel"><div className="sticky">{data ? <Look data={data} conf={conf} color={color} view={view} focus={part} onReady={setStage} onHit={onHit} /> : <p className="state">{t(bad ? 'sa.load_bad' : 'loading')}</p>}
      <div className="chips">{VIEWS.filter((v) => v !== 'faults').map((v) => <button key={v} type="button" className="chip" aria-pressed={!part && view === v} onClick={() => { setPart(null); setView(v) }}>{t(`sr.v_${v}`)}</button>)}</div>
      <p className="note">{aim && part ? t('sa.aim_now', { v: t(`sr.p_${part}`) }) : hit ? t('sa.hit', { v: hitName || '-' }) : t('sa.hit_how')}</p>
      {hit && part && !aim && !locked && hitName && conf.parts[part] !== hitName && <Btn kind="line" onClick={() => link(part, hitName)}>{t('sa.hit_link', { p: t(`sr.p_${part}`), v: hitName })}</Btn>}</div>
      <div><fieldset className="panel" disabled={locked}><h2>{t('sa.fit')}</h2><p className="note">{t('sa.fit_how')}</p><div className="chips" role="group" aria-label={t('sa.turn')}>{[0, 90, 180, 270].map((n) => <button key={n} type="button" className="chip" aria-pressed={conf.turn === n} onClick={() => change({ turn: n, spots: {} })}>{n}°</button>)}</div>
        <label>{t('sa.length')}<input type="number" inputMode="decimal" step="0.01" min={2} max={8} value={length} onChange={(e) => setLength(e.target.value)} onBlur={resize} /></label>{stage && <p className="small muted">{t('sa.size', { l: stage.size[0].toFixed(2), w: stage.size[2].toFixed(2), h: stage.size[1].toFixed(2) })}</p>}
        <label>{t('sa.paint')}<select value={conf.paint} onChange={(e) => change({ paint: e.target.value })}><option value="">{t('sa.paint_none')}</option>{[...new Set([...mats, conf.paint])].filter(Boolean).map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
        {conf.paint && <div className="chips" role="group" aria-label={t('sa.try')}>{COLORS.map((c) => <button key={c} type="button" className="chip" aria-pressed={color === c} onClick={() => setColor(c)}>{t(`sr.c_${c}`)}</button>)}</div>}</fieldset>
      <fieldset className="panel" disabled={locked}><div className="split"><h2>{t('sa.link')} <small>{linked}/{PARTS.length}</small></h2><Btn kind="line" onClick={() => { const g = guessParts(names), found = Object.keys(g).filter((p) => !conf.parts[p as Part]).length; change({ parts: { ...g, ...conf.parts } }); toast(t('sa.guessed', { n: found })) }}>{t('sa.guess')}</Btn></div><p className="note">{t('sa.link_how')}</p>
        <ul className="salinks">{PARTS.map((p) => <li key={p} className={part === p ? 'on' : ''}><button type="button" className="link" aria-pressed={part === p} onClick={() => { setAim(false); setPart(part === p ? null : p) }}>{t(`sr.p_${p}`)}</button><select aria-label={t(`sr.p_${p}`)} value={conf.parts[p] ?? ''} onChange={(e) => { link(p, e.target.value); setPart(p) }}><option value="">{t('sa.unlinked')}</option>{[...new Set([...names, conf.parts[p] ?? ''])].filter(Boolean).map((x) => <option key={x} value={x}>{x}</option>)}</select>
          <span className="sub"><button type="button" className="link" aria-pressed={aim && part === p} onClick={() => { setPart(p); setAim(true) }}>{t(conf.spots[p] ? 'sa.aim_again' : 'sa.aim')}</button>{conf.spots[p] && <button type="button" className="link" onClick={() => change({ spots: Object.fromEntries(Object.entries(conf.spots).filter(([k]) => k !== p)) })}>{t('sa.aim_auto')}</button>}{(OPENABLE as readonly string[]).includes(p) && conf.parts[p] && <label className="check"><input type="checkbox" checked={conf.open.includes(p)} onChange={(e) => change({ open: e.target.checked ? [...conf.open, p] : conf.open.filter((x) => x !== p) })} />{t('sa.opens_part')}</label>}</span></li>)}</ul></fieldset>
      <div className="panel"><h2>{t('sa.about')}</h2><Form submit={t('save')} init={{ ...m, car: m.make ? `${m.make}|${m.model}` : '' }} fields={[
        ...(locked ? [] : [{ k: 'name', label: t('sa.name'), req: true }, { k: 'car', label: t('sa.for'), type: 'select' as const, hint: t('sa.for_hint'), opts: cars.map((c): [string, string] => [`${c.make}|${c.model}`, `${c.make} ${c.model}`]) }, { k: 'generation', label: t('sa.gen') }, { k: 'year_from', label: t('sa.from'), type: 'int' as const, half: true }, { k: 'year_to', label: t('sa.to'), type: 'int' as const, half: true },
          { k: 'body', label: t('sa.body'), type: 'select' as const, req: true, half: true, opts: BODIES.map((b): [string, string] => [b, t(`sa.b_${b}`)]) }, { k: 'color', label: t('sa.color'), type: 'select' as const, req: true, half: true, opts: COLORS.map((c): [string, string] => [c, t(`sr.c_${c}`)]) }, { k: 'image_id', label: t('sa.image'), type: 'photo' as const, kind: 'check_3d_image' }]),
        { k: 'license_name', label: t('sa.lic_name'), hint: t('sa.lic_hint') }, { k: 'license_url', label: t('sa.lic_url') }, { k: 'license_until', label: t('sa.lic_until'), type: 'date', hint: t('sa.lic_until_hint') }, { k: 'commercial', label: t('sa.lic_ok'), type: 'check' },
      ]} onSubmit={async ({ car, ...v }) => { const w: Row = { ...m, ...v }, [make, model] = (car === undefined ? `${m.make}|${m.model}` : car || '|').split('|'); await api('PUT', '/admin/check/3d/' + m.id, { ...Object.fromEntries(['name', 'body', 'color', 'commercial', 'image_id', 'license_until', 'year_from', 'year_to'].map((k) => [k, w[k] ?? null])), ...Object.fromEntries(['generation', 'license_name', 'license_url'].map((k) => [k, w[k] ?? ''])), make, model, conf }); toast(t('ok.saved')); reload() }} /></div></div></div></>
}
