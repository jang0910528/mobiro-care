// CHECK 통계, 상담 신청, AI 사용
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { carTitle, CONSULT_KINDS } from '../../../shared/check.ts'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { LANGS, LANG_NAME } from '../../../shared/lang.ts'
import { Btn, Form, Load, Sheet, Status } from '../ui.tsx'
import { Summary, useAsked, type Asked, type Detail } from './summary.tsx'
import { H, Table } from './ui.tsx'

const COUNTS = ['requested', 'confirmed', 'completed', 'cancelled_customer', 'cancelled_expert', 'cancelled_other', 'no_show', 'completion'], MONEY = ['paid', 'refunded', 'expert_share', 'mobiro_share', 'pending']
const COLS: Record<string, string[]> = { region: [...COUNTS, ...MONEY], model: ['requested', 'completed', 'grades', 'defects'] }
export function Stats({ detail }: { detail: Detail }) {
  const { t } = useApp(), [f, put] = useAsked()
  return <><H title={t('ckst.title')} /><Summary f={f} put={put} detail={detail} parts={<Parts f={f} />} /></>
}
/** 지역별, 차종별 표. 신청한 날로 센다. 전문가별은 전문가 실적 화면에 있다 */
function Parts({ f }: { f: Asked }) {
  const { t, L, lang, money } = useApp(), [by, setBy] = useState('region'), s = new URLSearchParams({ by, ...f }).toString(), q = useApi(`/admin/check/stats?${s}`)
  const cell = (r: Row, k: string) => {
    if (k === 'pending') return money(r.refund_due + r.working)
    if (MONEY.includes(k)) return money(r[k])
    if (k === 'grades') return r.grades && Object.entries(r.grades).filter(([, n]) => n).map(([g, n]) => `${g === 'hold' ? t('ckst.hold') : g} ${n}`).join(', ')
    if (k === 'defects') return r.defects?.map((d: Row) => `${d[`name_${lang}`]} ${d.n}`).join(', ')
    return r[k] == null ? '-' : k === 'completion' ? `${r[k]}%` : r[k].toLocaleString('vi-VN')
  }
  const line = (r: Row, name: string) => <>{<th scope="row">{name}</th>}{COLS[by].map((k) => <td key={k} className={['grades', 'defects'].includes(k) ? 'wide' : 'n'}>{cell(r, k)}</td>)}</>
  return <><div className="split"><h2>{t('ks.v_parts')}</h2><div className="kact"><select aria-label={t('ckst.by')} value={by} onChange={(e) => setBy(e.target.value)}>{['region', 'model'].map((x) => <option key={x} value={x}>{t(`ckst.by_${x}`)}</option>)}</select><a className="link" href={`/api/admin/check/stats.csv?${s}`} download>{t('csv')}</a></div></div>
    <Load q={q}>{(d) => d.rows.length ? <Table kind="stats"><thead><tr><th>{t(`ckst.by_${by}`)}</th>{COLS[by].map((k) => <th key={k} className={['grades', 'defects'].includes(k) ? '' : 'n'}>{t(`ckst.${k}`)}</th>)}</tr></thead><tbody>{d.rows.map((r: Row) => <tr key={r.id}>{line(r, r.name ?? L(r, 'name'))}</tr>)}</tbody>{by !== 'model' && <tfoot><tr>{line(d.total, t('ckst.total'))}</tr></tfoot>}</Table> : <p className="state">{t('empty.data')}</p>}</Load>
    <details className="khow"><summary>{t('ks.how_title')}</summary><p>{t('ckst.how')}</p></details></>
}

export function ConsultAdmin() {
  const { t, date } = useApp()
  const [sp, setSp] = useSearchParams(), status = sp.get('status') ?? ''
  const q = useApi<Row[]>(`/admin/check/consults?status=${status}`)
  const [id, setId] = useState(''), [partners, setPartners] = useState(false)
  return <><H title={t('csa.title')}><Btn kind="line" onClick={() => setPartners(true)}>{t('csa.partners')}</Btn></H>
    <div className="filters"><select aria-label={t('f.status')} value={status} onChange={(e) => setSp(e.target.value ? { status: e.target.value } : {})}><option value="">{t('all')}</option>{['todo', 'withdrawn'].map((x) => <option key={x} value={x}>{t(`csa.f_${x}`)}</option>)}{['received', 'contacted', 'forwarded', 'closed', 'cancelled'].map((x) => <option key={x} value={x}>{t(`css.${x}`)}</option>)}</select></div>
    <Load q={q} empty={<p>{t('empty.data')}</p>}>{(d: Row[]) => <Table><thead><tr>{['cs.kind', 'c.name', 'csa.booking', 'f.status', 'csa.partner', 'c.created_at'].map((k) => <th key={k}>{t(k)}</th>)}<th /></tr></thead><tbody>{d.map((c) => <tr key={c.id}><td>{t(`cs.k_${c.kind}`)}{c.is_test && <small className="muted"> {t('test')}</small>}</td><td>{c.customer}</td><td>{c.code} {c.vehicle.model}</td><td><Status s={c.status} ns="css" />{c.tell && <small className="warn-text"> {t('csa.f_withdrawn')}</small>}</td><td>{c.partner_name ? `${c.partner_name}, ${t(`csa.a_${c.partner_answer ?? 'wait'}`)}` : '-'}</td><td>{date(c.created_at)}</td><td><button type="button" className="link" onClick={() => setId(c.id)}>{t('open_detail')}</button></td></tr>)}</tbody></Table>}</Load>
    {id && <One id={id} close={() => { setId(''); q.reload() }} />}{partners && <Partners close={() => setPartners(false)} />}</>
}
function One({ id, close }: { id: string; close: () => void }) {
  const { t, date, toast } = useApp()
  const q = useApi(`/admin/check/consults/${id}`), p = useApi<Row[]>('/admin/check/partners')
  const { busy, run } = useAction()
  const act = async (action: string, more: Row = {}) => { await api('POST', `/admin/check/consults/${id}`, { action, ...more }); toast(t('ok.saved')); q.reload() }
  return <Sheet title={t('csa.title')} onClose={close}><Load q={q}>{(c) => {
    const live = ['received', 'contacted', 'forwarded'].includes(c.status), fit = (p.data ?? []).filter((x) => x.active && x.kinds.includes(c.kind)), B = (a: string, kind = 'line') => <Btn kind={kind} busy={busy} onClick={() => (a !== 'forwarded' || confirm(t('csa.forward_ask', { name: c.partner_name }))) && run(() => act(a))}>{t(`csa.${a}`)}</Btn>
    return <><h3>{t(`cs.k_${c.kind}`)}, {c.customer}</h3><Status s={c.status} ns="css" />
      <dl className="info">{([['f.phone', <a href={`tel:${c.phone}`}>{c.phone}</a>], ['csa.booking', `${c.code}, ${carTitle(c.vehicle)}${c.vehicle.year ? ' ' + c.vehicle.year : ''}`], ['cs.call_time', c.call_time], ['cs.note', c.note && <span className="pre">{c.note}</span>], ['csa.consent', `${date(c.consented_at, { time: true })} (${c.consent_version})`], ['csa.partner', c.partner_name && `${c.partner_name}, ${t(`csa.a_${c.partner_answer ?? 'wait'}`)}`], ['csa.report', c.partner_answer === 'yes' && t(c.share_report ? 'csa.report_yes' : 'csa.report_no')], ['csa.forwarded_at', c.forwarded_at && date(c.forwarded_at, { time: true })]] as [string, React.ReactNode][]).filter(([, v]) => v).map(([k, v]) => <div className="pair" key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl>
      {c.purged_at && <p className="note">{t('csa.purged')}</p>}
      {c.status === 'cancelled' && c.forwarded_at && !c.withdraw_told_at && <div className="next"><b>{t('csa.tell', { name: c.partner_name })}</b>{B('told', '')}</div>}
      {c.status === 'cancelled' && c.partner_answer === 'yes' && !c.forwarded_at && <div className="next calm"><p>{t('csa.late', { name: c.partner_name })}</p>{B('forwarded')}</div>}
      {live && !c.forwarded_at && <><h3>{t('csa.partner')}</h3><p className="note">{t('csa.partner_how')}</p>{fit.length ? <Form submit={t('csa.ask_partner')} fields={[{ k: 'partner_id', label: t('csa.partner'), type: 'select', req: true, opts: fit.map((x) => [x.id, x.name]) }]} onSubmit={(v) => act('ask_partner', v)} /> : <p className="muted">{t('csa.no_partner')}</p>}{c.partner_answer === 'yes' && B('forwarded', '')}</>}
      {!c.purged_at && <><h3>{t('csa.memo')}</h3><Form submit={t('save')} init={{ admin_note: c.admin_note }} fields={[{ k: 'admin_note', label: t('csa.memo'), type: 'area' }]} onSubmit={(v) => act('note', { admin_note: v.admin_note ?? '' })} /></>}
      {live && <div className="two">{c.status === 'received' && B('contacted')}{B('closed')}</div>}</>
  }}</Load></Sheet>
}
function Partners({ close }: { close: () => void }) {
  const { t, toast } = useApp()
  const q = useApi<Row[]>('/admin/check/partners')
  const [e, setE] = useState<Row | null>(null)
  return <Sheet title={t('csa.partners')} onClose={close}><p className="note">{t('csa.partners_how')}</p><Load q={q} empty={<p>{t('empty.data')}</p>}>{(d: Row[]) => <ul className="plain">{d.map((p) => <li key={p.id}><b>{p.name}</b> {p.kinds.map((k: string) => t(`cs.k_${k}`)).join(', ')}{!p.active && ` (${t('csa.off')})`} <button type="button" className="link" onClick={() => setE(p)}>{t('edit')}</button></li>)}</ul>}</Load>
    <h3>{t(e ? 'edit' : 'csa.add')}</h3><Form key={e?.id ?? 'new'} submit={t('save')} init={e ?? { active: true, kinds: [] }} fields={[{ k: 'name', label: t('csa.partner_name'), req: true, hint: t('csa.partner_name_hint') }, { k: 'kinds', label: t('cs.kind'), type: 'multi', req: true, opts: CONSULT_KINDS.map((k) => [k, t(`cs.k_${k}`)]) }, { k: 'active', label: t('csa.active'), type: 'check' }]}
      onSubmit={async ({ name, kinds, active }) => { await api(e ? 'PUT' : 'POST', `/admin/check/partners${e ? '/' + e.id : ''}`, { name, kinds, active: !!active }); setE(null); toast(t('ok.saved')); q.reload() }} /></Sheet>
}

export function AiPanel() {
  const { t } = useApp()
  const q = useApi('/admin/check/ai')
  return <section className="panel" id="ai"><h2>{t('cai.title')}</h2><Load q={q}>{(s) => <>{!s.ready && <p className="note warn">{t('cai.no_key')}</p>}<p>{t('cai.used', { n: s.used, max: s.limit })}{s.cost != null && ` ${t('cai.cost', { v: s.cost.toFixed(2) })}`}</p>{s.kinds.length > 0 && <ul className="plain">{s.kinds.map((k: Row) => <li key={k.kind}><b>{t(`cai.k_${k.kind}`)}</b>: {t('cai.row', { a: k.today, b: k.n, c: k.failed })}</li>)}</ul>}{s.chat.cars > 0 && <p>{t('cai.chats', { n: s.chat.cars, v: (s.chat.n / s.chat.cars).toFixed(1) })}</p>}{s.ready && s.open && s.used >= s.limit && <p className="note warn">{t('cai.full')}</p>}
    {s.failed.length > 0 && <><h3>{t('cai.failed')}</h3><ul className="plain">{s.failed.map((f: Row) => <li key={f.booking_id + f.edition}><Link className="link" to={`/check/bookings?q=${f.code}`}>{f.code}</Link> {f.vehicle.make} {f.vehicle.model}, {t('cr.edition', { n: f.edition })}</li>)}</ul><p className="note">{t('cai.failed_how')}</p></>}{s.unmade.length > 0 && <><h3>{t('cai.unmade')}</h3><ul className="plain">{s.unmade.map((f: Row) => <li key={f.booking_id + f.lang}><Link className="link" to={`/check/bookings?q=${f.code}`}>{f.code}</Link> {f.vehicle.make} {f.vehicle.model}, {LANG_NAME[f.lang as 'vi']}</li>)}</ul><p className="note">{t('cai.unmade_how')}</p></>}</>}</Load></section>
}
/** 리포트 위에서 자동 번역을 다시 하거나 숨긴다 */
export function Translation({ id, d, reload }: { id: string; d: Row; reload: () => void }) {
  const { t } = useApp()
  const { busy, run } = useAction(), s = d.translation_state, ai = useApi('/admin/check/ai')
  const act = (action: string) => run(async () => { await api('POST', `/admin/check/bookings/${id}/translation`, { edition: d.report.edition, action }); reload() }, t('ok.saved'))
  return <div className="next calm"><p><b>{t('cai.tr')}</b></p><p>{t(s ? (s.hidden ? 'cai.tr_hidden' : `cai.tr_${s.status}`) : 'cai.tr_none')}{s?.dropped > 0 && ` ${t('cai.dropped', { n: s.dropped })}`}</p><div className="actions">{s && s.status !== 'waiting' && <button type="button" className="link" disabled={busy} onClick={() => act(s.hidden ? 'show' : 'hide')}>{t(s.hidden ? 'cai.show' : 'cai.hide')}</button>}{ai.data?.ready && ai.data.open && s?.status !== 'waiting' && <button type="button" className="link" disabled={busy} onClick={() => act('retry')}>{t(s ? 'cai.retry' : 'cai.make')}</button>}</div></div>
}
/** 쇼룸의 AI 분석을 언어마다 다시 만들거나 숨긴다 */
export function Analyses({ id, d, reload }: { id: string; d: Row; reload: () => void }) {
  const { t } = useApp(), { busy, run } = useAction(), ai = useApi('/admin/check/ai'), on = ai.data?.ready && ai.data.open
  const act = (lang: string, action: string) => run(async () => { await api('POST', `/admin/check/bookings/${id}/analysis`, { edition: d.report.edition, lang, action }); reload() }, t('ok.saved'))
  return <div className="next calm analyses"><p><b>{t('sr.ai')}</b></p><ul className="plain">{LANGS.map((l) => { const a = d.analyses.find((x: Row) => x.lang === l), k = a ? (a.hidden ? 'hidden' : a.status) : 'none'
    return <li key={l}>{LANG_NAME[l]}: {t(`cai.an_${k}`)}{a?.status === 'done' && <> <button type="button" className="link" disabled={busy} onClick={() => act(l, a.hidden ? 'show' : 'hide')}>{t(a.hidden ? 'cai.an_show' : 'cai.an_hide')}</button></>}{on && a?.status !== 'waiting' && <> <button type="button" className="link" disabled={busy} onClick={() => act(l, 'retry')}>{t(a ? 'cai.an_retry' : 'cai.an_make')}</button></>}</li> })}</ul></div>
}
