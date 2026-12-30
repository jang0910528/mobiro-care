// 리포트 PDF와 공유 링크, 링크로 받은 사람의 화면
import { Download, Send } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { BASE, api, ApiError, fileUrl, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Form, Load, Sheet } from '../ui.tsx'
import { ReportView } from './Report.tsx'

export function ReportTools({ id, edition }: { id: string; edition: number }) {
  const { t, lang, toast } = useApp()
  const [open, setOpen] = useState(false)
  const { busy, run } = useAction()
  const pdf = async () => {
    const r = await fetch(`${BASE}/api/check/bookings/${id}/report.pdf?lang=${lang}&edition=${edition}`).catch(() => { throw new ApiError('network') })
    if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error ?? 'server_error')
    const a = document.createElement('a'), u = URL.createObjectURL(await r.blob())
    a.href = u; a.download = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'mobiro-check.pdf'; a.click()
    setTimeout(() => URL.revokeObjectURL(u), 60_000)
    toast(t('sh.pdf_done'))
  }
  return <div className="tools"><Btn kind="line" busy={busy} onClick={() => run(pdf)}><Download size={18} aria-hidden /> {t('sh.pdf')}</Btn><Btn kind="line" onClick={() => setOpen(true)}><Send size={18} aria-hidden /> {t('sh.share')}</Btn>{open && <ShareSheet id={id} close={() => setOpen(false)} />}</div>
}
function ShareSheet({ id, close }: { id: string; close: () => void }) {
  const { t, date, toast } = useApp()
  const q = useApi<Row[]>(`/check/bookings/${id}/shares`), pre = useApi(`/check/bookings/${id}/share-preview`)
  const [off, setOff] = useState<Set<string>>(new Set())
  const { busy, run } = useAction()
  const copy = (token: string) => navigator.clipboard.writeText(`${location.origin}${BASE}/s/${token}`).then(() => toast(t('ck.copied')), () => toast(t('ck.copy_failed'), true))
  // 휴대전화의 공유 창을 연다. 창이 없는 브라우저에서는 링크를 복사한다
  const zalo = async (token: string) => {
    const url = `${location.origin}${BASE}/s/${token}`
    if (navigator.share) try { return await navigator.share({ title: `MOBIRO CHECK ${t('cr.title')}`, url }) } catch (e) { if ((e as Error).name === 'AbortError') return }
    await navigator.clipboard.writeText(url).then(() => toast(t('sh.zalo_copied')), () => toast(t('ck.copy_failed'), true))
  }
  return <Sheet title={t('sh.share')} onClose={close}><p>{t('sh.how')}</p>
    <Load q={q}>{(d: Row[]) => <>
      {d.length > 0 && <><h3>{t('sh.open_links')}</h3><p className="small muted">{t('sh.zalo_how')}</p><ul className="plain links">{d.map((s) => <li key={s.id}><input readOnly value={`${location.origin}${BASE}/s/${s.token}`} aria-label={t('sh.link')} onFocus={(e) => e.target.select()} /><p className="small muted">{t('sh.until', { at: date(s.expires_at, { time: true }) })}, {t('sh.photo_n', { n: s.photos })}</p>{s.stale && <p className="note warn">{t('sh.stale')}</p>}<div className="actions"><Btn onClick={() => zalo(s.token)}><Send size={18} aria-hidden /> {t('sh.zalo')}</Btn><button type="button" className="link" onClick={() => copy(s.token)}>{t('ck.copy')}</button><button type="button" className="link" disabled={busy} onClick={() => run(async () => { await api('DELETE', `/check/bookings/${id}/shares/${s.id}`); q.reload() }, t('sh.cancelled'))}>{t('sh.cancel')}</button></div></li>)}</ul></>}
      <h3>{t('sh.new')}</h3>
      <Load q={pre}>{(p) => { const c = p.report.content, notes = c.sections.flatMap((s: Row) => s.items).filter((i: Row) => i.note); return <Form submit={t('sh.make')} init={{ days: 7 }} fields={[{ k: 'days', label: t('sh.days'), type: 'select', req: true, opts: [1, 7, 30].map((n) => [n, t('sh.day_n', { n })]) }]}
        onSubmit={async (v) => { const s = await api('POST', `/check/bookings/${id}/shares`, { days: Number(v.days), photos: p.photos.filter((x: string) => !off.has(x)) }); q.reload(); await copy(s.token) }}>{() => <>
        <p className="note">{t('sh.hidden')}</p>
        <details><summary>{t('sh.see_text')}</summary><p className="pre">{c.summary}</p>{p.report.reason && <p className="pre small">{p.report.reason}</p>}{notes.map((i: Row) => <p key={i.code} className="pre small">{i.note}</p>)}{p.translation && <><p className="small muted">{t('cai.tr')}</p>{[p.translation.texts.summary, p.translation.texts.reason, ...Object.values<string>(p.translation.texts.notes)].filter(Boolean).map((x: string, n: number) => <p key={n} className="pre small">{x}</p>)}</>}</details>
        {p.photos.length > 0 && <fieldset className="picks"><legend>{t('sh.photos')}</legend><p className="note warn">{t('sh.photos_note')}</p><div className="carshots">{p.photos.map((x: string, n: number) => <label key={x}><img src={fileUrl(x)} alt="" loading="lazy" /><span><input type="checkbox" aria-label={t('sh.pick', { n: n + 1 })} checked={!off.has(x)} onChange={(e) => setOff((o) => { const s = new Set(o); e.target.checked ? s.delete(x) : s.add(x); return s })} /> {t('sh.show')}</span></label>)}</div></fieldset>}</>}</Form> }}</Load></>}</Load></Sheet>
}
/** 링크를 받은 사람. 로그인하지 않는다 */
export function Shared() {
  const { token } = useParams()
  const { t, date } = useApp()
  const q = useApi(`/check/shared/${token}`)
  return <Page title={t('cr.title')} sub="" back={false}>{q.data && <p className="sample">{t('sh.banner', { name: q.data.expert, at: date(q.data.expires_at, { time: true }) })}</p>}
    <ReportView q={q} src={(x) => `${BASE}/api/check/shared/${token}/photos/${x}`} foot={<section><p>{t('sh.about')}</p><Link className="btn line" to="/">MOBIRO CHECK</Link></section>} /></Page>
}
