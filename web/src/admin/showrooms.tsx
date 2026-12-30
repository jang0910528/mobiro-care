// AI 3D 쇼룸 관리: 쇼룸 목록, 3D 모델, 예시 쇼룸, 이용 통계
import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { carTitle } from '../../../shared/check.ts'
import { COLORS, GEARS } from '../../../shared/showroom.ts'
import ko from '../../../shared/i18n/ko.json'
import vi from '../../../shared/i18n/vi.json'
import en from '../../../shared/i18n/en.json'
import { api, isoDay, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Load, Sheet } from '../ui.tsx'
import { AiPanel } from './more.tsx'
import { H } from './ui.tsx'
import './showrooms.css'

const Room = lazy(() => import('../check/showroom/Showroom.tsx').then((m) => ({ default: m.AdminRoom })))
const TABS = ['list', 'models', 'example', 'stats'] as const
export function Showrooms() {
  const { t } = useApp(), [sp, setSp] = useSearchParams(), tab = TABS.find((x) => x === sp.get('tab')) ?? 'list'
  return <><H title={t('sa.title')} /><div className="satabs" role="tablist">{TABS.map((x) => <button key={x} type="button" role="tab" aria-selected={x === tab} onClick={() => setSp(x === 'list' ? {} : { tab: x })}>{t(`sa.t_${x}`)}</button>)}</div>
    {tab === 'list' ? <List /> : tab === 'models' ? <Models /> : tab === 'example' ? <Example /> : <Usage />}</>
}
const State = ({ s }: { s: string }) => { const { t } = useApp(); return <b className={'sastate ' + s}>{t(`sa.s_${s}`)}</b> }
/** 고객이 보는 그대로 덮어 보인다. 이용 통계에는 세지 않는다 */
function Preview({ d, close }: { d: Row; close: () => void }) {
  const { t } = useApp()
  return <Sheet title={t('sa.preview')} onClose={close}><div className="app sapreview"><Suspense fallback={<p className="state">{t('loading')}</p>}><Room d={d} /></Suspense></div></Sheet>
}

function List() {
  const { t, date } = useApp(), [sp, setSp] = useSearchParams(), [term, setTerm] = useState(sp.get('q') ?? ''), state = sp.get('state') ?? '', q = useApi<Row[]>(`/admin/check/showrooms?${new URLSearchParams({ q: sp.get('q') ?? '', state })}`), [id, setId] = useState('')
  const go = (over: Row) => setSp(Object.fromEntries(Object.entries({ q: sp.get('q') ?? '', state, ...over }).filter(([, v]) => v)) as Record<string, string>)
  return <><p className="lead">{t('sa.list_how')}</p><form className="filters" onSubmit={(e) => { e.preventDefault(); go({ q: term.trim() }) }}><input type="search" aria-label={t('search')} placeholder={t('sa.find')} value={term} onChange={(e) => setTerm(e.target.value)} /><select aria-label={t('sa.state')} value={state} onChange={(e) => go({ state: e.target.value })}><option value="">{t('all')}</option>{['ready', 'wait', 'failed'].map((s) => <option key={s} value={s}>{t(`sa.s_${s}`)}</option>)}</select></form>
    <Load q={q} empty={<p>{t('sa.list_none')}</p>}>{(d: Row[]) => <div className="scroll"><table className="grid"><thead><tr><th>{t('csa.booking')}</th><th>{t('sa.car')}</th><th>{t('sa.state')}</th><th>{t('sa.model')}</th><th className="n">{t('sa.opens')}</th><th className="n">{t('sa.shares')}</th><th>{t('sa.updated')}</th><th /></tr></thead><tbody>{d.map((r) => <tr key={r.id}><td>{r.code}{r.is_test && <small className="muted"> {t('test')}</small>}<br /><small>{r.customer}</small></td><td>{carTitle(r.vehicle)} {r.vehicle.year}<br /><small>{r.expert}</small></td><td><State s={r.state} /></td><td>{r.model_name ? `${r.model_name} v${r.model_version}` : t('sa.base')}</td><td className="n">{r.opens}</td><td className="n">{r.shares}</td><td>{r.updated_at && date(r.updated_at)}</td><td>{r.edition ? <button type="button" className="link" onClick={() => setId(r.id)}>{t('sa.open')}</button> : <Link className="link" to={`/check/bookings?q=${r.code}`}>{t('csa.booking')}</Link>}</td></tr>)}</tbody></table></div>}</Load>
    {id && <One id={id} close={() => { setId(''); q.reload() }} />}</>
}
function One({ id, close }: { id: string; close: () => void }) {
  const { t, L, date, toast } = useApp(), q = useApi(`/admin/check/showrooms/${id}`), models = useApi<Row[]>('/admin/check/3d'), [see, setSee] = useState(false)
  return <Sheet title={t('sa.t_list')} onClose={close}><Load q={q}>{(d) => { const m = d.showroom.model as Row | null, best = d.best as Row | null, v = d.report.content.inspected_vehicle
    return <><h3>{carTitle(v)} {v.year}, {d.booking.code}</h3><Btn onClick={() => setSee(true)}>{t('sa.preview')}</Btn>
      <dl className="info">{([['sa.state', d.loads.failed && !d.loads.ready ? t('sa.s_failed') : t('sa.s_ready')], ['sa.edition', `${t('cr.edition', { n: d.report.edition })}, ${date(d.report.at, { time: true })}`], ['sa.model', m ? `${m.name} v${m.version}` : t('sa.base')], ['sa.photos', d.photos], ['sa.map', t('sa.map_v', { n: d.map.linked, p: d.map.paper })], ['sa.opens', d.loads.opens], ['sa.loads', t('sa.loads_v', { n: d.loads.ready, f: d.loads.failed })], ['sa.shares', d.shares.filter((s: Row) => s.state === 'open').length], ['sa.ai', t('sa.ai_none')]] as [string, ReactNode][]).map(([k, x]) => <div key={k}><dt>{t(k)}</dt><dd>{x}</dd></div>)}</dl>
      {d.map.loose.length > 0 && <p className="note warn">{t('sa.loose', { v: d.map.loose.map((i: Row) => L(i, 'name')).join(', ') })}</p>}
      {d.loads.failed > 0 && <p className="note">{t('sa.failed_how')}</p>}
      <Link className="link" to={`/check/bookings?q=${d.booking.code}`}>{t('sa.to_booking')}</Link>
      <h3>{t('sa.change')}</h3><p className="note">{t('sa.change_how')}{best && best.id !== m?.id && <> <b>{t('sa.best', { v: `${best.name} v${best.version}` })}</b></>}</p>
      {models.data && <Form key={m?.id ?? ''} submit={t('sa.change')} init={{ model_id: m?.id ?? 'base' }} fields={[{ k: 'model_id', label: t('sa.model'), type: 'select', req: true, opts: [['base', t('sa.base')], ...models.data.filter((x) => x.status === 'active' || x.id === m?.id).map((x): [string, string] => [x.id, `${x.name} v${x.version}`])] }, { k: 'reason', label: t('f.reason') }]} onSubmit={async (x) => { await api('PUT', `/admin/check/showrooms/${id}/model`, { model_id: x.model_id === 'base' ? null : x.model_id, reason: x.reason ?? '' }); toast(t('ok.saved')); q.reload() }} />}
      {see && <Preview d={d} close={() => setSee(false)} />}</> }}</Load></Sheet>
}

export const upGlb = (path: string, file: File) => { const f = new FormData(); f.append('file', file, file.name); return api('POST', path, f) }
function Models() {
  const { t } = useApp(), q = useApi<Row[]>('/admin/check/3d'), nav = useNavigate(), { busy, run } = useAction(), pick = useRef<HTMLInputElement>(null)
  return <><p className="lead">{t('sa.models_how')}</p><div className="split"><span className="muted">{t('sa.glb_rule')}</span><Btn busy={busy} onClick={() => pick.current?.click()}>{t('sa.upload')}</Btn></div>
    <input ref={pick} type="file" accept=".glb" hidden data-glb onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => { const r = await upGlb('/admin/check/3d', f); nav('/check/showrooms/model/' + r.id) }) }} />
    <Load q={q}>{(d: Row[]) => <div className="scroll"><table className="grid"><thead><tr><th>{t('sa.name')}</th><th>{t('sa.for')}</th><th>{t('sa.body')}</th><th>{t('f.status')}</th><th>{t('sa.license')}</th><th className="n">{t('sa.used')}</th><th /></tr></thead><tbody>
      <tr><td><b>{t('sa.base')}</b></td><td>{t('sa.base_for')}</td><td>{t('sa.b_sedan')}</td><td><b className="sastate ready">{t('sa.m_active')}</b></td><td>{t('sa.base_license')}</td><td /><td /></tr>
      {d.map((m) => <tr key={m.id} className={m.status === 'off' ? 'ended' : ''}><td><b>{m.name}</b> v{m.version}<br /><small>{m.generation}</small></td><td>{m.make ? `${m.make} ${m.model}` : t('sa.any')}{(m.year_from || m.year_to) && <><br /><small>{m.year_from ?? ''} ~ {m.year_to ?? ''}</small></>}</td><td>{t(`sa.b_${m.body}`)}</td><td><b className={'sastate ' + (m.status === 'active' ? 'ready' : 'wait')}>{t(`sa.m_${m.status}`)}</b></td><td>{m.lack.length ? <span className="warn-text">{m.lack.map((x: string) => t(`sa.lack_${x}`)).join(', ')}</span> : m.license_until ? t('sa.until', { at: m.license_until }) : m.license_name}</td><td className="n">{m.used}</td><td><Link className="link" to={`/check/showrooms/model/${m.id}`}>{t('edit')}</Link></td></tr>)}</tbody></table></div>}</Load></>
}

const blank = (code: string) => ({ code, answer: 'caution', note_vi: '', note_ko: '', cost_min: null, cost_max: null, spot: null, photo: null })
function Example() {
  const { t, L, toast } = useApp(), q = useApi('/admin/check/example'), cat = useApi('/admin/check/prices'), pub = useApi('/check/example'), [edit, setEdit] = useState<Row | null>(null), [see, setSee] = useState(false), { busy, run } = useAction()
  const save = async (v: Row) => { await api('PUT', '/admin/check/example', v); toast(t('ok.saved')); setEdit(null); q.reload(); pub.reload() }
  return <><p className="lead">{t('sa.ex_how')}</p><Load q={q}>{({ value: x, own, result, items }) => { const by = new Map<string, Row>(items.map((i: Row) => [i.code, i])), taken = new Set(x.findings.map((f: Row) => f.code))
    return <><div className="panel"><div className="split"><h2>{x.make} {x.model} {x.year}</h2><span>{pub.data && <Btn kind="line" onClick={() => setSee(true)}>{t('sa.preview')}</Btn>}{own && <Btn kind="line" busy={busy} onClick={() => confirm(t('sa.ex_reset_ask')) && run(async () => { await api('DELETE', '/admin/check/example'); toast(t('ok.saved')); q.reload(); pub.reload() })}>{t('sa.ex_reset')}</Btn>}</span></div>
      <p>{t('sa.ex_grade', { s: result.score ?? '-', g: result.grade === 'hold' ? t('ckst.hold') : result.grade })}</p>
      {cat.data && <Form key={JSON.stringify(x)} submit={t('save')} init={{ ...x, car: `${x.make}|${x.model}` }} fields={[
        { k: 'car', label: t('sa.car'), type: 'select', req: true, hint: t('sa.ex_car_hint'), opts: cat.data.models.filter((m: Row) => !m.ev).map((m: Row) => [`${m.make}|${m.model}`, `${m.make} ${m.model}`]) }, { k: 'year', label: t('f.year'), type: 'int', req: true, min: 1980, max: 2100, half: true }, { k: 'mileage', label: t('sa.km'), type: 'int', req: true, half: true },
        { k: 'gear', label: t('sa.gear'), type: 'select', req: true, half: true, opts: GEARS.map((g) => [g, t(`sr.gear_${g}`)]) }, { k: 'color', label: t('sr.paint'), type: 'select', req: true, half: true, opts: COLORS.map((c) => [c, t(`sr.c_${c}`)]) }, { k: 'price', label: t('sr.price'), type: 'money' },
        { k: 'summary_vi', label: t('sa.summary') + ' (VI)', type: 'area', req: true }, { k: 'summary_ko', label: t('sa.summary') + ' (KO)', type: 'area', req: true }, { k: 'photo', label: t('sa.ex_photo'), type: 'photo', kind: 'check_3d_image', hint: t('sa.ex_photo_hint') }, { k: 'banner', label: t('sa.ex_banner'), type: 'photo', kind: 'check_3d_image', hint: t('sa.ex_banner_hint') },
      ]} onSubmit={({ car, ...v }) => { const [make, model] = car.split('|'); return save({ ...v, make, model, findings: x.findings }) }} />}</div>
      <div className="split"><h2>{t('sa.ex_finds')} <small>{x.findings.length}</small></h2><Btn kind="line" onClick={() => setEdit({ fresh: true })}>{t('add')}</Btn></div><p className="note">{t('sa.ex_finds_how')}</p>
      <div className="scroll"><table className="grid"><thead><tr><th>{t('sa.item')}</th><th>{t('f.status')}</th><th>{t('sa.note')}</th><th /></tr></thead><tbody>{x.findings.map((f: Row) => <tr key={f.code}><td>{L(by.get(f.code), 'name') || f.code}</td><td>{t(`cr.a_${f.answer}`)}</td><td>{f.note_ko || f.note_vi}</td><td><button type="button" className="link" onClick={() => setEdit(f)}>{t('edit')}</button> <button type="button" className="link" disabled={busy} onClick={() => run(() => save({ ...x, findings: x.findings.filter((y: Row) => y !== f) }))}>{t('delete')}</button></td></tr>)}</tbody></table></div>
      <Words />
      {edit && <Sheet title={t('sa.ex_finds')} onClose={() => setEdit(null)}><Form submit={t('save')} init={edit.fresh ? blank('') : edit} fields={[...(edit.fresh ? [{ k: 'code', label: t('sa.item'), type: 'select' as const, req: true, opts: items.filter((i: Row) => !taken.has(i.code)).map((i: Row): [string, string] => [i.code, `${L(i, 'section')}: ${L(i, 'name')}`]) }] : []),
        { k: 'answer', label: t('f.status'), type: 'select', req: true, opts: ['caution', 'defect', 'unknown', 'na'].map((a) => [a, t(`cr.a_${a}`)]) }, { k: 'note_vi', label: t('sa.note') + ' (VI)', type: 'area' }, { k: 'note_ko', label: t('sa.note') + ' (KO)', type: 'area' }, { k: 'cost_min', label: t('sa.cost_min'), type: 'money', half: true }, { k: 'cost_max', label: t('sa.cost_max'), type: 'money', half: true },
        ...((by.get(edit.code)?.parts.length ?? 0) > 1 ? [{ k: 'spot', label: t('sa.spot'), type: 'select' as const, opts: by.get(edit.code)!.parts.map((p: string): [string, string] => [p, t(`sr.p_${p}`)]) }] : []), { k: 'photo', label: t('sa.shot'), type: 'photo', kind: 'check_3d_image' }]}
        onSubmit={(v) => { const { fresh: _, ...was } = edit, next = { ...blank(''), ...was, ...v, note_vi: v.note_vi ?? '', note_ko: v.note_ko ?? '' }; return save({ ...x, findings: edit.fresh ? [...x.findings, next] : x.findings.map((y: Row) => (y.code === edit.code ? next : y)) }) }} /></Sheet>}</> }}</Load>
    {see && pub.data && <Preview d={{ ...pub.data, preview: true }} close={() => setSee(false)} />}</>
}
/** 체험 배너, AI 분석 예시, 추천 질문과 답. 번역 화면과 같은 곳에 저장한다 */
const WORDS: [string, string[]][] = [['sa.w_banner', ['sr.b_title', 'sr.b_d', 'sr.b_go']], ['sa.w_ai', ['sr.ai_lead', ...['good1', 'good2', 'good3', 'before1', 'before2', 'before3', 'bad1', 'bad2', 'bad3', 'safe1', 'after1', 'after2', 'deal1', 'miss1'].map((k) => 'sr.ai_' + k)]], ['sa.w_ask', Array.from({ length: 9 }, (_, n) => [`sr.q${n + 1}`, `sr.a${n + 1}`]).flat()]]
function Words() {
  const { t, boot, toast } = useApp(), over = useRef(new Map<string, string>(boot.translations.map((x: Row) => [`${x.lang}:${x.key}`, x.value]))), { run } = useAction(), base = { ko, vi, en } as Record<string, Record<string, string>>
  const save = (key: string, lang: string, text: string) => { const id = `${lang}:${key}`, v = text === base[lang][key] ? '' : text; if (v !== (over.current.get(id) ?? '')) run(async () => { await api('PUT', '/admin/translations', { key, lang, value: v }); over.current.set(id, v); toast(t('ok.saved')) }) }
  return <><h2>{t('sa.words')}</h2><p className="note">{t('sa.words_how', { v: '{v}' })}</p>{WORDS.map(([k, keys]) => <details key={k} className="panel sawords"><summary>{t(k)}</summary>{keys.map((key) => <fieldset key={key}><legend>{base.ko[key]}</legend>{(['vi', 'en', 'ko'] as const).map((l) => <textarea key={l} rows={2} lang={l} aria-label={`${base.ko[key]} (${l.toUpperCase()})`} defaultValue={over.current.get(`${l}:${key}`) || base[l][key]} onBlur={(e) => save(key, l, e.target.value.trim())} />)}</fieldset>)}</details>)}</>
}

function Usage() {
  const { t, lang } = useApp(), [f, set] = useState({ from: isoDay(-29), to: isoDay(), test: '0' }), q = useApi(f.from && f.to ? `/admin/check/showroom-stats?${new URLSearchParams(f)}` : null)
  const n = (x: number) => x.toLocaleString(lang === 'ko' ? 'ko-KR' : 'vi-VN'), rate = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '-')
  return <><div className="filters"><input type="date" aria-label={t('ckst.from')} value={f.from} max={f.to} onChange={(e) => set({ ...f, from: e.target.value })} /><span aria-hidden>~</span><input type="date" aria-label={t('ckst.to')} value={f.to} min={f.from} onChange={(e) => set({ ...f, to: e.target.value })} /><label className="chip"><input type="checkbox" checked={f.test === '1'} onChange={(e) => set({ ...f, test: e.target.checked ? '1' : '0' })} />{t('cpo.test_only')}</label></div><p className="note">{t('sa.stats_how')}</p>
    <Load q={q}>{(d) => <><div className="scroll"><table className="grid slim sastats"><thead><tr><th>{t('sa.what')}</th><th className="n">{t('sa.value')}</th><th>{t('sa.basis')}</th></tr></thead><tbody>{([
      ['click', rate(d.trial, d.home), [d.home, d.trial]], ['book', rate(d.booked, d.trial), [d.trial, d.booked]], ['view', rate(d.viewed, d.published), [d.published, d.viewed]], ['stay', d.stay == null ? '-' : t('sa.stay_v', { m: Math.floor(d.stay / 60), s: d.stay % 60 }), [d.visits]], ['faults', rate(d.faults, d.visits), [d.visits, d.faults]],
      ['share', rate(d.shared, d.published), [d.published, d.shared]], ['came', n(d.shared_visits), []], ['fail', rate(d.failed, d.ready + d.failed), [d.ready + d.failed, d.failed]], ['load', d.load_ms == null ? '-' : t('sa.sec', { n: (d.load_ms / 1000).toFixed(1) }), [d.ready]],
    ] as [string, string, number[]][]).map(([k, v, [a, b]]) => <tr key={k}><th scope="row">{t(`sa.k_${k}`)}</th><td className="n"><b>{v}</b></td><td>{t(`sa.h_${k}`, { a: n(a ?? 0), b: n(b ?? 0) })}</td></tr>)}</tbody></table></div>
      <h2>{t('sa.parts')}</h2>{d.parts.length ? <div className="scroll"><table className="grid slim"><thead><tr><th>{t('sa.part')}</th><th className="n">{t('sa.clicks')}</th></tr></thead><tbody>{d.parts.map((p: Row) => <tr key={p.part}><td>{t(`sr.p_${p.part}`)}</td><td className="n">{n(p.n)}</td></tr>)}</tbody></table></div> : <p className="muted">{t('empty.data')}</p>}
      <h2>{t('sa.cars')}</h2><p className="note">{t('sa.cars_how')}</p>{d.cars.length ? <div className="scroll"><table className="grid slim"><thead><tr><th>{t('sa.car')}</th><th className="n">{t('sa.asked')}</th><th className="n">{t('sa.finished')}</th><th>{t('sa.own')}</th></tr></thead><tbody>{d.cars.map((c: Row) => <tr key={c.make + c.model}><td>{c.make} {c.model}</td><td className="n">{n(c.requested)}</td><td className="n">{n(c.completed)}</td><td>{t(c.own ? 'yes' : 'no')}</td></tr>)}</tbody></table></div> : <p className="muted">{t('empty.data')}</p>}</>}</Load>
    <h2>{t('sa.ai_ops')}</h2><p className="note">{t('sa.ai_ops_how')} <Link className="link" to="/check/settings">{t('cka.settings')}</Link></p><AiPanel /></>
}
