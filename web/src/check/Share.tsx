// 리포트 PDF와 공유 링크, 링크로 받은 사람의 화면
import { Download, QrCode, Send } from 'lucide-react'
import QR from 'qrcode'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, ApiError, fileUrl, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Form, Load, Sheet } from '../ui.tsx'
import { Report } from './Report.tsx'
import { Seg } from './parts.tsx'

const Room = lazy(() => import('./showroom/Showroom.tsx').then((m) => ({ default: m.SharedRoom })))

export function ReportTools({ id, edition }: { id: string; edition: number }) {
  const { t, lang, toast } = useApp(), [open, setOpen] = useState(false)
  const { busy, run } = useAction()
  const pdf = async () => {
    const r = await fetch(`/api/check/bookings/${id}/report.pdf?lang=${lang}&edition=${edition}`).catch(() => { throw new ApiError('network') })
    if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error ?? 'server_error')
    const a = document.createElement('a'), u = URL.createObjectURL(await r.blob())
    a.href = u; a.download = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'mobiro-check.pdf'; a.click()
    setTimeout(() => URL.revokeObjectURL(u), 60_000)
    toast(t('sh.pdf_done'))
  }
  // 공유 창은 .tools 밖에 둔다. 안에 두면 단추가 흰색으로 바뀐다
  return <><div className="tools"><Btn kind="line" busy={busy} onClick={() => run(pdf)}><Download size={18} aria-hidden /> {t('sh.pdf')}</Btn><Btn kind="line" onClick={() => setOpen(true)}><Send size={18} aria-hidden /> {t('sh.share')}</Btn></div>{open && <ShareSheet id={id} close={() => setOpen(false)} />}</>
}
/** 쇼룸에서 여는 공유 단추 */
export function ShareButton({ id }: { id: string }) {
  const { t } = useApp(), [open, setOpen] = useState(false)
  return <><button type="button" className="btn alt wide" onClick={() => setOpen(true)}><Send size={18} aria-hidden /> {t('sh.share')}</button>{open && <ShareSheet id={id} close={() => setOpen(false)} />}</>
}
function QrBox({ url }: { url: string }) {
  const { t } = useApp(), [img, setImg] = useState('')
  useEffect(() => { let live = true; QR.toDataURL(url, { margin: 2, width: 640 }).then((x) => live && setImg(x), () => {}); return () => { live = false } }, [url])
  return <div className="qrbox">{img && <img src={img} alt={t('sh.qr_alt')} />}<p className="small muted">{t('sh.qr_how')}</p>{img && <a className="link" href={img} download="mobiro-check-qr.png"><Download size={16} aria-hidden /> {t('sh.qr_save')}</a>}</div>
}
function ShareSheet({ id, close }: { id: string; close: () => void }) {
  const { t, date, toast } = useApp()
  const q = useApi<Row[]>(`/check/bookings/${id}/shares`), pre = useApi(`/check/bookings/${id}/share-preview`)
  // 사진은 고객이 보고 고른 것만 나간다. 처음에는 하나도 고르지 않는다
  const [on, setOn] = useState<Set<string>>(new Set()), [qr, setQr] = useState(''), [sure, setSure] = useState(''), list = useRef<HTMLHeadingElement>(null)
  const { busy, run } = useAction()
  const copy = (token: string, said = 'ck.copied') => navigator.clipboard.writeText(`${location.origin}/s/${token}`).then(() => toast(t(said)), () => toast(t('ck.copy_failed'), true))
  // 휴대전화의 공유 창을 연다. 창이 없는 브라우저에서는 링크를 복사한다
  const zalo = async (token: string) => {
    const url = `${location.origin}/s/${token}`
    if (navigator.share) try { return await navigator.share({ title: t('sh.send_title'), url }) } catch (e) { if ((e as Error).name === 'AbortError') return }
    await navigator.clipboard.writeText(url).then(() => toast(t('sh.zalo_copied')), () => toast(t('ck.copy_failed'), true))
  }
  return <Sheet title={t('sh.share')} onClose={close}><p>{t('sh.how')}</p>
    <Load q={q}>{(d: Row[]) => <>
      {d.length > 0 && <><h3 ref={list}>{t('sh.open_links')}</h3><p className="small muted">{t('sh.zalo_how')}</p><ul className="plain links">{d.map((s) => <li key={s.id}><input readOnly value={`${location.origin}/s/${s.token}`} aria-label={t('sh.link')} onFocus={(e) => e.target.select()} /><p className="small muted">{t('sh.until', { at: date(s.expires_at, { time: true }) })}, {t('sh.photo_n', { n: s.photos })}{s.views > 0 && `, ${t('sh.seen_n', { n: s.views })}`}</p>{s.stale && <p className="note warn">{t('sh.stale')}</p>}<div className="actions"><Btn onClick={() => zalo(s.token)}><Send size={18} aria-hidden /> {t('sh.zalo')}</Btn><button type="button" className="link" onClick={() => copy(s.token)}>{t('ck.copy')}</button><button type="button" className="link" aria-expanded={qr === s.id} onClick={() => setQr(qr === s.id ? '' : s.id)}><QrCode size={16} aria-hidden /> {t(qr === s.id ? 'sh.qr_hide' : 'sh.qr')}</button><button type="button" className="link" onClick={() => setSure(s.id)}>{t('sh.renew')}</button><button type="button" className="link" disabled={busy} onClick={() => run(async () => { await api('DELETE', `/check/bookings/${id}/shares/${s.id}`); q.reload() }, t('sh.cancelled'))}>{t('sh.cancel')}</button></div>{sure === s.id && <div className="note warn sure"><p>{t('sh.renew_sure')}</p><div className="two"><Btn kind="line" onClick={() => setSure('')}>{t('close')}</Btn><Btn busy={busy} onClick={() => run(async () => { const x = await api('POST', `/check/bookings/${id}/shares/${s.id}/renew`); setSure(''); if (qr === s.id) setQr(x.id); q.reload(); await copy(x.token, 'sh.renewed') })}>{t('sh.renew')}</Btn></div></div>}{qr === s.id && <QrBox url={`${location.origin}/s/${s.token}`} />}</li>)}</ul></>}
      <h3>{t('sh.new')}</h3>
      <Load q={pre}>{(p) => { const c = p.report.content, notes = c.sections.flatMap((s: Row) => s.items).filter((i: Row) => i.note); return !p.open ? <p className="note warn">{t('sh.off')}</p> : <Form submit={t('sh.make')} init={{ days: p.days }} fields={[{ k: 'days', label: t('sh.days'), type: 'select', req: true, opts: [1, 7, 30].map((n) => [n, t('sh.day_n', { n })]) }]}
        onSubmit={async (v) => { const s = await api('POST', `/check/bookings/${id}/shares`, { days: Number(v.days), photos: p.photos.filter((x: string) => on.has(x)) }); setQr(s.id); q.reload(); await copy(s.token); setTimeout(() => list.current?.scrollIntoView({ block: 'start' }), 300) }}>{() => <>
        <p className="note">{t('sh.hidden')}</p>
        <details><summary>{t('sh.see_text')}</summary><p className="pre">{c.summary}</p>{p.report.reason && <p className="pre small">{p.report.reason}</p>}{notes.map((i: Row) => <p key={i.code} className="pre small">{i.note}</p>)}{p.translation && <><p className="small muted">{t('cai.tr')}</p>{[p.translation.texts.summary, p.translation.texts.reason, ...Object.values<string>(p.translation.texts.notes)].filter(Boolean).map((x: string, n: number) => <p key={n} className="pre small">{x}</p>)}</>}</details>
        {p.photos.length > 0 && <fieldset className="shpicks"><legend>{t('sh.photos')}</legend><p className="note warn">{t('sh.photos_note')}</p><button type="button" className="link" onClick={() => setOn(new Set(on.size === p.photos.length ? [] : p.photos))}>{t(on.size === p.photos.length ? 'sh.none' : 'sh.all')}</button><div className="carshots">{p.photos.map((x: string, n: number) => <div className="picked" key={x}><a href={fileUrl(x)} target="_blank" rel="noopener" aria-label={t('sh.zoom', { n: n + 1 })}><img src={fileUrl(x)} alt="" loading="lazy" /></a><label><span><input type="checkbox" aria-label={t('sh.pick', { n: n + 1 })} checked={on.has(x)} onChange={(e) => setOn((o) => { const s = new Set(o); e.target.checked ? s.add(x) : s.delete(x); return s })} /> {t('sh.show')}</span></label></div>)}</div></fieldset>}</>}</Form> }}</Load></>}</Load></Sheet>
}
/** 링크를 받은 사람. 로그인하지 않는다 */
export function Shared() {
  const { token } = useParams()
  const { t, date } = useApp()
  const q = useApi(`/check/shared/${token}`), [sp, setSp] = useSearchParams(), view = sp.get('view') === 'report' ? 'report' : 'room'
  const src = (x: string) => `/api/check/shared/${token}/photos/${x}`
  return <Page title={t(view === 'room' ? 'sr.title' : 'cr.title')} sub="" back={false}><Load q={q}>{(d) => <>
    <p className="sample">{t('sh.banner', { name: d.expert, at: date(d.expires_at, { time: true }) })}</p>
    <div className="shtabs"><Seg label={t('sh.tabs')} on={view} flip={(k) => { setSp(k === 'report' ? { view: k } : {}, { replace: true }); scrollTo(0, 0) }} list={[['room', t('sh.tab_room')], ['report', t('sh.tab_report')]] as const} /></div>
    {view === 'room' ? <Suspense fallback={<div className="state" />}><Room d={d} src={src} onReport={() => { setSp({ view: 'report' }); scrollTo(0, 0) }} /></Suspense> : <Report d={d} src={src} />}
    <section className="shfoot"><p>{t('sh.about')}</p><Link className="btn line" to="/">MOBIRO CHECK</Link></section></>}</Load></Page>
}
