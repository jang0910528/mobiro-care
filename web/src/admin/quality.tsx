// CHECK 품질 관리: 리포트와 문제 제기, 후기, 체크리스트 판, 사진 용량
import { useState } from 'react'
import { CONFIRM_DAYS, payFor } from '../../../shared/check.ts'
import { BASE_PHOTOS, REVIEW_KEYWORDS, REVIEW_PHOTOS, REVIEW_SOURCES, WEIGHTS, type Checklist, type Section } from '../../../shared/inspection.ts'
import { ReviewPics } from '../check/ReviewPics.tsx'
import { DisputeView, ReportView } from '../check/Report.tsx'
import { api, ApiError, isoDay, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Load, Sheet, Stars, Status } from '../ui.tsx'
import { Analyses, Translation } from './more.tsx'
import { Choose, ChooseExpert, More, usePut } from './filters.tsx'
import { Box } from './parts.tsx'
import { H, secure, Table } from './ui.tsx'

/** 예약 상세의 리포트와 문제 제기 */
export function Quality({ b, dispute, review, net, done }: { b: Row; dispute: Row | null; review: Row | null; net: number; done: (p: Promise<unknown>) => Promise<void> }) {
  const { t, date, money } = useApp()
  const [open, setOpen] = useState(false), [ask, setAsk] = useState(false)
  const at = `/admin/check/bookings/${b.id}`, held = net - b.refund_due
  return <>
    {b.started_at && <Box title={t('cr.title')}><ul className="plain"><li>{t('ck.started', { at: date(b.started_at, { time: true }) })}</li>{b.published_at ? <li>{t('ckq.published', { at: date(b.published_at, { time: true }) })}</li> : b.report_due && <li>{t('ci.due', { at: date(b.report_due, { time: true }) })}</li>}{b.revise_requested_at && <li className="warn-text">{t('ckq.asked')} {b.revise_note}</li>}{b.revising_at && <li>{t('ckq.revising')}</li>}</ul>
    {b.published_at && <div className="actions"><button type="button" className="link" onClick={() => setOpen(true)}>{t('cr.open')}</button>{b.status === 'completed' && !b.revise_requested_at && <button type="button" className="link" onClick={() => setAsk(!ask)}>{t('ckq.ask')}</button>}</div>}
    {ask && <Form submit={t('ckq.ask')} fields={[{ k: 'note', label: t('ckq.ask_note'), type: 'area', req: true, hint: t('ckq.ask_hint') }]} onSubmit={async (v) => { await done(api('POST', `${at}/request-revision`, v)); setAsk(false) }} />}</Box>}
    {dispute && <Box title={t('cd.title')}><DisputeView d={dispute} />{b.status === 'disputed' && <p className="note">{t(!b.dispute_answered ? 'ckq.no_reply' : dispute.unsolved_at ? 'ckq.unsolved' : 'ckq.wait_customer', { n: CONFIRM_DAYS })}</p>}</Box>}
    {b.status === 'disputed' && <Box title={t('ckq.decide')} kind="xnow"><Form submit={t('ckq.decide_do')} init={{ custom: b.pay_override != null, pay: b.pay_override }} fields={[
      { k: 'outcome', label: t('ckq.outcome'), type: 'select', req: true, opts: ['keep', 'revise', 'refund'].map((x) => [x, t(`ckq.o_${x}`)]) },
      { k: 'refund', label: t('cka.will_refund'), type: 'money', req: true, hint: t('ckq.refund_hint', { v: money(held) }), show: (v) => v.outcome === 'refund' }, { k: 'custom', label: t('cpo.edit'), type: 'check', hint: t('cpo.edit_hint') }, { k: 'pay', label: t('cpo.amount'), type: 'money', req: true, show: (v) => v.custom }, { k: 'note', label: t('ckq.note'), type: 'area', req: true, hint: t('ckq.note_hint') }]}
      onSubmit={({ custom, pay, ...v }) => done(secure('POST', `${at}/resolve`, { ...v, refund: v.refund ?? 0, pay: custom ? pay : null }))}>{(v) => {
        const kept = Math.max(0, Math.min(held - (v.outcome === 'refund' ? Number(v.refund) || 0 : 0), b.total))
        return <table className="ledger"><tbody><tr><th>{t('cpo.kept_now')}</th><td>{money(kept)}</td></tr><tr className="sum"><th>{t('cpo.box')}</th><td>{money(payFor({ share: b.share, total: b.total, kept, override: v.custom ? Number(v.pay) || 0 : null }))}</td></tr></tbody></table>
      }}</Form></Box>}
    {review && <Box title={t('cv.title')}><Stars value={review.rating} /><p className="pre">{review.body}</p><ReviewPics ids={review.photos} />{review.edited_at && <p className="small muted">{t('cv.edited')}</p>}</Box>}
    {open && <AdminReport id={b.id} close={() => setOpen(false)} />}
  </>
}
function AdminReport({ id, close }: { id: string; close: () => void }) {
  const { t } = useApp()
  const [edition, setEdition] = useState(0)
  const q = useApi(`/admin/check/bookings/${id}/report${edition ? `?edition=${edition}` : ''}`)
  return <Sheet title={t('cr.title')} onClose={close}><ReportView q={q} onEdition={setEdition} head={(d) => <><Translation id={id} d={d} reload={q.reload} /><Analyses id={id} d={d} reload={q.reload} /></>} /></Sheet>
}
export function Reviews() {
  const { t, date, toast } = useApp()
  const [sp, ask] = usePut(), status = sp.get('status') ?? '', q = useApi<Row[]>(`/admin/check/reviews?${sp}`)
  const [r, setR] = useState<Row | null>(null), [form, setForm] = useState<Row | null>(null)
  const put = async (id: string, hidden: boolean, reason = '') => { await api('POST', `/admin/check/reviews/${id}`, { hidden, reason }); toast(t('ok.saved')); setR(null); q.reload() }
  const { busy, run } = useAction()
  return <><H title={t('ckq.reviews')}><Btn onClick={() => setForm({})}>{t('ckq.rv_add')}</Btn></H><form className="filters"><select aria-label={t('f.status')} value={status} onChange={(e) => ask({ status: e.target.value })}><option value="">{t('all')}</option>{['reported', 'visible', 'hidden'].map((x) => <option key={x} value={x}>{t(`ckq.r_${x}`)}</option>)}</select></form>
    <More keys={['rating', 'expert']}><Choose k="rating" name={t('cv.stars')} list={[5, 4, 3, 2, 1].map((n) => [String(n), t('cv.star_n', { n })] as const)} /><ChooseExpert /></More>
    <Load q={q} empty={<p>{t(sp.size ? 'af.none' : 'empty.data')}</p>}>{(d: Row[]) => <ul className="entries bare">{d.map((x) => <li key={x.id}><div className="split"><span><Stars value={x.rating} /> {[x.customer, x.expert && `${t('actor.expert')} ${x.expert}`, x.code ?? `${x.manual.make} ${x.manual.model}`].filter(Boolean).join(', ')}</span><Status s={x.status} ns="ckqr" /></div>{x.manual && <p className="bymobiro">{t('ckq.rv_by', { s: t(`ckq.src_${x.manual.source}`) })}</p>}<p className="pre">{x.body}</p><ReviewPics ids={x.photos} />{x.reply && <p className="note pre">{t('cv.expert_said')} {x.reply}</p>}{x.report_reason && <p className="note warn">{t('ckq.report_reason')} {x.report_reason}</p>}{x.hide_reason && <p className="note">{t('ckq.hide_reason')} {x.hide_reason}</p>}<small>{date(x.created_at, { time: !x.manual })}{x.edited_at && ` · ${t('cv.edited')}`}</small>
      <div className="actions">{x.manual && <button type="button" className="link" onClick={() => setForm(x)}>{t('edit')}</button>}{x.status !== 'hidden' && <button type="button" className="link" onClick={() => setR(x)}>{t('ckq.hide')}</button>}{x.status !== 'visible' && <button type="button" className="link" disabled={busy} onClick={() => run(() => put(x.id, false))}>{t(x.status === 'hidden' ? 'ckq.show' : 'ckq.keep')}</button>}</div></li>)}</ul>}</Load>
    {r && <Sheet title={t('ckq.hide')} onClose={() => setR(null)}><Form submit={t('ckq.hide')} fields={[{ k: 'reason', label: t('f.reason'), type: 'area', req: true, hint: t('ckq.hide_hint') }]} onSubmit={(v) => put(r.id, true, v.reason)} /></Sheet>}
    {form && <AddReview r={form} close={() => setForm(null)} done={() => { setForm(null); toast(t('ckq.rv_ok')); q.reload() }} />}</>
}
/** 앱 밖에서 받은 후기를 올리거나 고친다 */
function AddReview({ r, close, done }: { r: Row; close: () => void; done: () => void }) {
  const { t } = useApp(), cat = useApi('/check/catalog'), people = useApi<Row[]>('/admin/check/experts?status=approved,suspended'), m: Row = r.manual ?? {}
  return <Sheet title={t(r.id ? 'ckq.rv_edit' : 'ckq.rv_add')} onClose={close}><p className="note">{t('ckq.rv_how')}</p><Load q={cat}>{(c) => <Load q={people} empty={null}>{(ps: Row[]) => {
    const makes = [...new Set<string>([...c.models.map((x: Row) => x.make), ...(m.make ? [m.make] : [])])]
    return <Form submit={t(r.id ? 'ckq.rv_save' : 'ckq.rv_do')} init={{ make: '', source: '', ...m, rating: r.rating ?? '', expert_id: r.expert_id, keywords: r.keywords, body: r.body, photos: r.photos, confirmed: !!r.id, date: r.created_at ? new Date(r.created_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) : isoDay() }} fields={[
      { k: 'name', label: t('ckq.rv_name'), req: true, hint: t('ckq.rv_name_d') },
      { k: 'make', label: t('ckq.rv_make'), type: 'select', req: true, half: true, opts: makes.map((x) => [x, x]) }, { k: 'model', label: t('ckq.rv_model'), req: true, half: true }, { k: 'year', label: t('f.year'), type: 'int', half: true, min: 1980, max: 2100 },
      { k: 'expert_id', label: t('actor.expert'), type: 'select', opts: ps.filter((e) => !e.is_test).map((e) => [e.id, e.name]), hint: t('ckq.rv_expert_d') },
      { k: 'rating', label: t('cv.stars'), type: 'select', req: true, half: true, opts: [5, 4, 3, 2, 1].map((n) => [n, t('cv.star_n', { n })]) }, { k: 'date', label: t('ckq.rv_date'), type: 'date', req: true, half: true, max: isoDay() },
      { k: 'keywords', label: t('cv.keywords'), type: 'multi', opts: REVIEW_KEYWORDS.map((k) => [k, t(`cv.k_${k}`)]) }, { k: 'body', label: t('cv.body'), type: 'area', req: true },
      { k: 'photos', label: t('cv.photos'), type: 'files', kind: 'check_review', max: REVIEW_PHOTOS, hint: t('cv.photos_d', { n: REVIEW_PHOTOS }) },
      { k: 'source', label: t('ckq.rv_source'), type: 'select', req: true, opts: REVIEW_SOURCES.map((x) => [x, t(`ckq.src_${x}`)]) },
      { k: 'confirmed', label: t('ckq.rv_sure'), type: 'check', req: true }]} onSubmit={async (v) => { await (r.id ? api('PUT', `/admin/check/reviews/${r.id}`, v) : api('POST', '/admin/check/reviews', v)); done() }} />
  }}</Load>}</Load></Sheet>
}
export function Checklists() {
  const { t, date, toast } = useApp()
  const q = useApi<Row[]>('/admin/check/checklists')
  const [v, setV] = useState<number | null>(null)
  const { busy, run } = useAction()
  if (v) return <Editor key={v} version={v} close={() => { setV(null); q.reload() }} />
  return <><H title={t('ckq.checklist')} /><p className="lead">{t('ckq.checklist_how')}</p><Load q={q}>{(d: Row[]) => <>
    <Table><thead><tr><th>{t('ckq.version')}</th><th>{t('f.status')}</th><th>{t('ckq.reviewed_by')}</th><th>{t('ckq.applied')}</th><th /></tr></thead><tbody>{d.map((x) => <tr key={x.version}><td>{t('cr.edition', { n: x.version })}</td><td><Status s={x.status} ns="ckqs" /></td><td>{x.reviewed_by ? `${x.reviewed_by}${x.reviewed_on ? `, ${date(x.reviewed_on)}` : ''}` : <span className="warn-text">{t('ckq.not_reviewed')}</span>}</td><td>{x.applied_at ? date(x.applied_at) : '-'}</td><td><button type="button" className="link" onClick={() => setV(x.version)}>{t(x.status === 'draft' ? 'edit' : 'open_detail')}</button></td></tr>)}</tbody></Table>
    {!d.some((x) => x.status === 'draft') && <Btn busy={busy} onClick={() => run(async () => { const r = await api('POST', '/admin/check/checklists'); toast(t('ckq.draft_made')); setV(r.version) })}>{t('ckq.new')}</Btn>}</>}</Load></>
}
function Editor({ version, close }: { version: number; close: () => void }) {
  const { t } = useApp()
  const q = useApi(`/admin/check/checklists/${version}`)
  return <><H title={t('ckq.edit_title', { n: version })} /><button type="button" className="link" onClick={close}>{t('ckq.back')}</button><Load q={q}>{(d) => <Draft d={d} close={close} />}</Load></>
}
function Draft({ d, close }: { d: Row; close: () => void }) {
  const { t, toast } = useApp()
  const [c, setC] = useState<Checklist>(d.content), [meta, setMeta] = useState({ reviewed_by: d.reviewed_by ?? '', reviewed_on: d.reviewed_on ?? '' }), [dirty, setDirty] = useState(false)
  const { busy, run } = useAction()
  const ro = d.status !== 'draft'
  const put = (n: number, patch: Partial<Section>) => { setDirty(true); setC({ sections: c.sections.map((s, i) => (i === n ? { ...s, ...patch } : s)) }) }
  const item = (n: number, k: number, patch: Row) => put(n, { items: c.sections[n].items.map((x, i) => (i === k ? { ...x, ...patch } : x)) })
  // 새 코드는 쓰던 코드와 겹치지 않게 만든다. 코드가 같아야 지난 판과 비교할 수 있다
  const fresh = (base: string, used: string[]) => { let i = used.length + 1; while (used.includes(base + i)) i++; return base + i }
  const save = async () => {
    await api('PUT', `/admin/check/checklists/${d.version}`, { content: c, reviewed_by: meta.reviewed_by, reviewed_on: meta.reviewed_on || null })
    setDirty(false)
  }
  const inp = (v: string, on: (x: string) => void, label: string, max: number) => <input value={v} maxLength={max} readOnly={ro} aria-label={label} placeholder={label} onChange={(e) => on(e.target.value)} />
  return <div className="editor">
    {ro && <p className="note">{t('ckq.readonly')}</p>}
    {c.sections.map((s, n) => <details key={s.code}><summary>{s.name_ko} <span className="muted small">{t('ckq.count', { n: s.items.length })}{s.power !== 'all' && `, ${t(`ckq.p_${s.power}`)}`}</span></summary>
      <div className="two">{inp(s.name_ko, (x) => put(n, { name_ko: x }), t('ckq.name_ko'), 60)}{inp(s.name_vi, (x) => put(n, { name_vi: x }), t('ckq.name_vi'), 80)}</div>
      <h4>{t('ckq.items')}</h4>
      {s.items.map((i, k) => <fieldset key={i.code} disabled={ro}><legend>{k + 1}</legend>
        <div className="two">{inp(i.name_ko, (x) => item(n, k, { name_ko: x }), t('ckq.name_ko'), 80)}{inp(i.name_vi, (x) => item(n, k, { name_vi: x }), t('ckq.name_vi'), 120)}{inp(i.how_ko, (x) => item(n, k, { how_ko: x }), t('ckq.how_ko'), 200)}{inp(i.how_vi, (x) => item(n, k, { how_vi: x }), t('ckq.how_vi'), 240)}</div>
        <div className="line"><select aria-label={t('ckq.weight')} value={i.weight} onChange={(e) => item(n, k, { weight: e.target.value })}>{WEIGHTS.map((w) => <option key={w} value={w}>{t(`cr.w_${w}`)}</option>)}</select><label className="check"><input type="checkbox" checked={i.na} onChange={(e) => item(n, k, { na: e.target.checked })} /><span>{t('ckq.na')}</span></label>{!ro && <button type="button" className="link" onClick={() => put(n, { items: s.items.filter((_, x) => x !== k) })}>{t('remove')}</button>}</div></fieldset>)}
      {!ro && <Btn kind="line" onClick={() => put(n, { items: [...s.items, { code: fresh(s.code.replace(/\d+$/, ''), c.sections.flatMap((x) => x.items.map((y) => y.code))), weight: 'normal', na: false, name_ko: '', name_vi: '', how_ko: '', how_vi: '' }] })}>{t('ckq.add_item')}</Btn>}
      <h4>{t('ckq.phrases')}</h4>{s.phrases.map((p, k) => <div className="line phr" key={p.code}>{inp(p.ko, (x) => put(n, { phrases: s.phrases.map((y, i) => (i === k ? { ...y, ko: x } : y)) }), t('ckq.name_ko'), 60)}{inp(p.vi, (x) => put(n, { phrases: s.phrases.map((y, i) => (i === k ? { ...y, vi: x } : y)) }), t('ckq.name_vi'), 80)}{!ro && <button type="button" className="link" onClick={() => put(n, { phrases: s.phrases.filter((_, x) => x !== k) })}>{t('remove')}</button>}</div>)}
      {!ro && <Btn kind="line" onClick={() => put(n, { phrases: [...s.phrases, { code: fresh('p', s.phrases.map((x) => x.code)), ko: '', vi: '' }] })}>{t('ckq.add_phrase')}</Btn>}
    </details>)}
    <p className="note">{t('ckq.photos_fixed', { n: BASE_PHOTOS.length })}</p>
    {!ro && <><h2>{t('ckq.review')}</h2><p className="muted">{t('ckq.review_how')}</p><div className="two"><label className="field">{t('ckq.reviewed_by')}<input value={meta.reviewed_by} maxLength={80} onChange={(e) => { setMeta({ ...meta, reviewed_by: e.target.value }); setDirty(true) }} /></label><label className="field">{t('ckq.reviewed_on')}<input type="date" value={meta.reviewed_on} onChange={(e) => { setMeta({ ...meta, reviewed_on: e.target.value }); setDirty(true) }} /></label></div>
      <div className="two"><Btn kind="line" busy={busy} onClick={() => run(save, t('ok.saved'))}>{t('ckq.save')}</Btn><Btn busy={busy} onClick={() => run(async () => { if (dirty) await save(); if (!confirm(t('ckq.apply_ask'))) throw new ApiError('cancelled'); await api('POST', `/admin/check/checklists/${d.version}/apply`); toast(t('ckq.applied_ok')); close() })}>{t('ckq.apply')}</Btn></div></>}
  </div>
}
export function Storage() {
  const { t } = useApp()
  const q = useApi('/admin/check/storage'), gb = (n: number) => n < 1e9 ? `${Math.ceil(n / 1e6)} MB` : `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} GB`
  return <section className="panel"><h2>{t('ckq.storage')}</h2><Load q={q}>{(s) => <><p>{t('ckq.storage_d', { n: s.photos, v: gb(s.bytes), all: gb(s.all_bytes) })}</p><p className={s.free / s.total < 0.15 ? 'note warn' : ''}>{t('ckq.free', { v: gb(s.free), all: gb(s.total) })}</p></>}</Load></section>
}
