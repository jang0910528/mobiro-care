// 모비로 체크의 약관, 개인정보, 소식 받기 동의 문구. 저장할 때마다 새 버전이 되고 앞의 글도 남는다
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { PRO_DOCS } from '../../../shared/check.ts'
import { LANG_NAME, type Lang } from '../../../shared/lang.ts'
import { api, ApiError, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, LegalText, Load, Sheet } from '../ui.tsx'
import { H, secure, Table } from './ui.tsx'
import './terms.css'

const LS: Lang[] = ['ko', 'vi', 'en']
type Edit = { from: string; texts: Record<Lang, { agree: string; body: string }> }
/** 화면에 보이는 버전 이름. 처음 글이 버전 1이다 */
export const label = (t: (k: string, p?: Row) => string, x: string) => t('tm.version_n', { n: x.startsWith('check-') ? x.slice(6) : 1 })
const same = (a: Edit, d: Row) => LS.every((l) => a.texts[l].agree === d.texts[l].agree && a.texts[l].body === d.texts[l].body)

/** 서약 명단: 누가 언제 어느 버전에 서약했는지. 이름을 누르면 그 전문가의 상세로 간다 */
function Pledges() {
  const { t, date } = useApp(), q = useApi<Row[]>('/admin/check/pledges'), [on, setOn] = useState<'all' | 'yes' | 'no'>('all')
  return <><h2>{t('pl.h')}</h2><Load q={q}>{(all: Row[]) => {
    const of = { all, yes: all.filter((x) => x.at), no: all.filter((x) => !x.at) }, rows = of[on]
    return <><div className="satabs" role="tablist" aria-label={t('pl.h')}>{(['all', 'yes', 'no'] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={on === k} onClick={() => setOn(k)}>{t(`pl.${k}`, { n: of[k].length })}</button>)}</div>
      {rows.length ? <Table><thead><tr>{['name', 'id', 'at', 'version', 'state'].map((k) => <th key={k}>{t(`pl.${k}`)}</th>)}</tr></thead><tbody>{rows.map((x) => <tr key={x.user_id}><td><Link className="link" to={`/check/experts?${x.expert_id ? 'id=' + x.expert_id : 'member=' + x.user_id}`}>{x.name}</Link>{x.is_test && <small className="muted"> {t('test')}</small>}</td><td><span className="plid" title={x.user_id}>{x.user_id.slice(0, 8)}</span></td><td>{x.at ? date(x.at, { time: true }) : <span className="status warn">{t('pl.none')}</span>}</td><td>{x.version ? label(t, x.version) : '-'}</td><td>{x.status === 'unfinished' ? t('cx.n_unfinished') : t('ss.' + x.status)}</td></tr>)}</tbody></Table> : <p className="muted">{t('pl.empty')}</p>}</>
  }}</Load></>
}
function Editor({ d, edit, set, saved }: { d: Row; edit?: Edit; set: (e?: Edit) => void; saved: () => Promise<unknown> }) {
  const { t, lang: ui, me, date, toast } = useApp()
  const [lang, setLang] = useState<Lang>(ui === 'ko' ? 'ko' : 'vi'), [show, setShow] = useState(false), [old, setOld] = useState<Row | null>(null), [busy, setBusy] = useState(false), [bad, setBad] = useState('')
  const own = me!.role === 'super_admin', v: Edit = edit ?? { from: d.version, texts: d.texts }, dirty = !!edit && !same(edit, d), cur = v.texts[lang]
  const put = (o: Partial<Edit>) => { setBad(''); set({ ...v, ...o }) }, text = (o: Partial<{ agree: string; body: string }>) => put({ texts: { ...v.texts, [lang]: { ...cur, ...o } } })
  const changed = LS.filter((l) => v.texts[l].agree !== d.texts[l].agree || v.texts[l].body !== d.texts[l].body)
  const save = async () => {
    const short = LS.find((l) => v.texts[l].agree.trim().length < 2 || v.texts[l].body.trim().length < 20)
    if (short) { setLang(short); return setBad(t('tm.short', { lang: LANG_NAME[short] })) }
    // 한 언어만 고치면 손님마다 다른 약관을 보게 되므로 한 번 더 묻는다
    if (changed.length && changed.length < LS.length && !confirm(t('tm.only', { langs: changed.map((l) => LANG_NAME[l]).join(', ') }))) return
    setBusy(true); setBad('')
    try { await secure('PUT', `/admin/check/terms/${d.doc}`, v); await saved(); set(undefined); toast(t('tm.saved')) } catch (e) { if (!(e instanceof ApiError)) throw e; if (e.code !== 'cancelled') setBad(t('err.' + e.code)) } finally { setBusy(false) }
  }
  return <>
    <form className="panel tmform" onSubmit={(e) => { e.preventDefault(); save() }}>
      <div className="split"><h2>{t(d.doc === 'marketing' ? 'tm.g_both' : d.doc.startsWith('pro_') ? 'tm.g_pro' : d.doc === 'booking' ? 'tm.g_booking' : 'tm.g_customer')} {t('legal.' + d.doc)}</h2><span className="muted">{label(t, d.version)}</span></div>
      <p className="muted">{t(`tm.where_${d.doc}`)}</p>
      <div className="satabs" role="tablist" aria-label={t('f.lang')}>{LS.map((l) => <button key={l} type="button" role="tab" aria-selected={l === lang} onClick={() => setLang(l)}>{LANG_NAME[l]}{changed.includes(l) && <i className="tmdot" aria-label={t('tm.edited')} />}</button>)}</div>
      <label className="field"><span>{t('tm.agree')}</span><input type="text" maxLength={120} readOnly={!own} value={cur.agree} onChange={(e) => text({ agree: e.target.value })} /><small>{t('tm.agree_how')}</small></label>
      <div className="field"><div className="split"><label htmlFor="tmbody">{t('tm.body')}</label><button type="button" className="link" onClick={() => setShow(true)}>{t('tm.preview')}</button></div>
        <textarea id="tmbody" rows={18} maxLength={30000} readOnly={!own} value={cur.body} onChange={(e) => text({ body: e.target.value })} aria-describedby="tmhow" /><small id="tmhow">{t('tm.body_how')}</small></div>
      {bad && <p className="error" role="alert">{bad}</p>}
      {own ? <div className="tmact"><Btn type="submit" busy={busy} disabled={!dirty}>{t('save')}</Btn>{dirty && <button type="button" className="link" onClick={() => { setBad(''); set(undefined) }}>{t('tm.undo')}</button>}</div> : <p className="note">{t('set.super_only')}</p>}
    </form>
    <h2>{t('tm.history')}</h2><p className="muted tmhow">{t('tm.history_how')}</p>
    <Table><thead><tr>{['tm.version', 'tm.at', 'tm.by', 'tm.agreed'].map((k) => <th key={k}>{t(k)}</th>)}<th /></tr></thead><tbody>{d.history.map((h: Row, i: number) => <tr key={h.version}><td>{label(t, h.version)}{i === 0 && <small className="muted"> {t('tm.now')}</small>}</td><td>{h.version.startsWith('check-') ? date(h.created_at, { time: true }) : t('tm.first')}</td><td>{h.by ?? '-'}</td><td>{t('tm.people', { n: h.agreed })}</td><td><button type="button" className="link" onClick={async () => setOld({ ...h, texts: await api('GET', `/admin/check/terms/${d.doc}/${h.version}`) })}>{t('consent.see')}</button></td></tr>)}</tbody></Table>
    {d.doc === 'pro_pledge' && <Pledges />}
    {show && <Sheet title={t('tm.preview')} onClose={() => setShow(false)}><LegalText body={cur.body} /></Sheet>}
    {old && <Sheet title={`${t('legal.' + d.doc)}, ${label(t, old.version)}`} onClose={() => setOld(null)}><p><b>{old.texts[lang].agree}</b> <span className="muted">{LANG_NAME[lang]}</span></p><LegalText body={old.texts[lang].body} />{own && old.version !== d.version && <Btn onClick={() => { put({ texts: old.texts }); setOld(null); scrollTo(0, 0); toast(t('tm.loaded')) }}>{t('tm.load')}</Btn>}</Sheet>}
  </>
}
export function Terms() {
  const { t } = useApp(), q = useApi<Row[]>('/admin/check/terms'), [sp, setSp] = useSearchParams(), [edits, setEdits] = useState<Record<string, Edit | undefined>>({})
  const dirty = !!q.data?.some((d) => edits[d.doc] && !same(edits[d.doc]!, d))
  // 저장하지 않고 창을 닫거나 새로 열면 브라우저가 한 번 묻는다
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f) }, [dirty])
  return <><H title={t('tm.title')} /><p className="lead">{t('tm.lead')}</p><Load q={q}>{(all: Row[]) => {
    const d = all.find((x) => x.doc === sp.get('doc')) ?? all[0]
    return <><div className="tmgroups">{([['tm.g_customer', ['terms', 'privacy']], ['tm.g_booking', ['booking']], ['tm.g_pro', PRO_DOCS], ['tm.g_both', ['marketing']]] as const).map(([g, ks]) => <div key={g} className="tmgroup"><h2>{t(g)}</h2><div className="tmdocs">{all.filter((x) => (ks as readonly string[]).includes(x.doc)).map((x) => <button key={x.doc} type="button" aria-current={x === d} onClick={() => setSp({ doc: x.doc }, { replace: true })}><b>{t('legal.' + x.doc)}</b><small>{label(t, x.version)}{edits[x.doc] && !same(edits[x.doc]!, x) ? `, ${t('tm.edited')}` : ''}</small></button>)}</div></div>)}</div>
      <Editor key={d.doc} d={d} edit={edits[d.doc]} set={(e) => setEdits((o) => ({ ...o, [d.doc]: e }))} saved={async () => q.reload()} /></>
  }}</Load></>
}
