import { Bell, ChevronRight, Download, FileCheck, FileText, Headset, LockKeyhole, Megaphone, UserRound, UserRoundCog, Wrench, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { api, fileUrl, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Lang, LangRow, LegalText, useDraft, Load, Sheet, Status } from '../ui.tsx'
import { Page } from '../shell.tsx'
import { PhotoPick } from '../check/PhotoPick.tsx'
import { leaveSafely } from '../check/store.ts'
import { BOOKING_DOCS } from '../../../shared/check.ts'

export function Me() {
  const { t, me, refresh, toast, service } = useApp()
  const care = service !== 'check'
  const [sheet, setSheet] = useState('')
  const { busy, run } = useAction()
  const nav = useNavigate()
  const save = async (v: Row) => { await api('PATCH', '/me', v); await refresh(); setSheet(''); toast(t('ok.saved')) }
  const item = (I: LucideIcon, label: string, go: string | (() => void), out?: 'page' | 'file') => {
    const inside = <><i aria-hidden><I size={22} strokeWidth={1.9} /></i><span>{label}</span><ChevronRight size={20} aria-hidden /></>
    return typeof go !== 'string' ? <button type="button" onClick={go}>{inside}</button> : out ? <a href={go} download={out === 'file' || undefined}>{inside}</a> : <Link to={go}>{inside}</Link>
  }
  const face = <span className="meface" aria-hidden><UserRound size={34} strokeWidth={1.8} /></span>
  return <Page title={t('nav.me')} back={false}><div className="mine">
    <section className="mecard">{care ? face : <PhotoPick kind="user_photo" has={!!me!.photo} save={async (photo) => { await api('PATCH', '/me', { photo }); await refresh() }}>{me!.photo ? <img src={fileUrl(me!.photo)} alt="" /> : face}</PhotoPick>}<div><h2>{me!.name}</h2><p className="muted">{me!.phone ?? me!.email ?? me!.contactPhone}</p>{!care && me!.photo && <button type="button" className="link" disabled={busy} onClick={() => run(async () => { await api('PATCH', '/me', { photo: null }); await refresh() })}>{t('me.photo_del')}</button>}</div>{care && <Lang />}</section>{!care && <LangRow />}
    <h2>{t('me.g_account')}</h2>
    <div className="menu icons">{!care && item(FileCheck, t('ck.reports'), '/reports')}{item(UserRoundCog, t('me.profile'), () => setSheet('name'))}{item(LockKeyhole, t(me!.hasPassword ? 'me.password' : 'me.email_login'), () => setSheet('email'))}{item(Bell, t('notifications'), '/notifications')}{item(Download, t('me.export'), '/api/me/export', 'file')}</div>
    <h2>{t('me.g_help')}</h2>
    <div className="menu icons">{item(Headset, t('support'), '/support')}{care && item(Megaphone, t('notices'), '/notices')}{item(FileText, t('legal'), '/legal')}{item(Wrench, t(care ? 'me.partner' : 'ck.for_experts'), (care ? '/partner' : '/expert'), 'page')}</div></div>
    <section className="foot"><Btn kind="line" busy={busy} onClick={async () => { if (care || await leaveSafely(t)) run(async () => { await api('POST', '/auth/logout'); await refresh(); nav('/') }) }}>{t('logout')}</Btn><button type="button" className="link" onClick={() => setSheet('leave')}>{t('me.leave')}</button></section>
    {sheet === 'name' && <Sheet title={t('me.profile')} onClose={() => setSheet('')}><Form submit={t('save')} init={{ ...me!, contact_phone: me!.contactPhone ?? '' }} fields={[{ k: 'name', label: t('f.name'), req: true }, ...(!care && !me!.phone ? [{ k: 'contact_phone', label: t('cp.wel_phone'), type: 'tel' as const, req: true, auto: 'tel' }] : []), { k: 'marketing', label: t('consent.marketing'), type: 'check' }]} onSubmit={save} /></Sheet>}
    {sheet === 'email' && <Sheet title={t(me!.hasPassword ? 'me.password' : 'me.email_login')} onClose={() => setSheet('')}><Form submit={t('save')} init={{ email: me!.email }} fields={[{ k: 'email', label: t('f.email'), type: 'email', req: true, auto: 'username' }, ...(me!.hasPassword ? [{ k: 'currentPassword', label: t('f.current_password'), type: 'password' as const, req: true, auto: 'current-password' }] : []), { k: 'password', label: t('f.new_password'), type: 'password', req: true, auto: 'new-password', hint: t('password_hint') }]} onSubmit={save} /></Sheet>}
    {sheet === 'leave' && <Sheet title={t('me.leave')} onClose={() => setSheet('')}><p>{t('me.leave_note')}</p><Btn busy={busy} kind="danger" className="wide" onClick={() => run(async () => { await api('DELETE', '/me'); await refresh(); nav('/') }, t('ok.left'))}>{t('me.leave')}</Btn></Sheet>}
  </Page>
}
export function Support() {
  const { t, date, toast, service } = useApp()
  const [sp] = useSearchParams()
  const q = useApi<Row[]>('/inquiries')
  const [n, setN] = useState(0)
  return <Page title={t('support')}><div className="pad"><p className="lead">{t(service === 'check' ? 'ck.support_how' : 'support.how')}</p><Form key={n} submit={t('support.send')} init={{ ref_code: sp.get('ref') ?? '' }} fields={[{ k: 'ref_code', label: t('support.code'), hint: t('support.code_hint') }, { k: 'body', label: t('support.body'), type: 'area', req: true }]} onSubmit={async (v) => { await api('POST', '/inquiries', v); toast(t('ok.sent')); setN(n + 1); q.reload() }} /></div>
    <section><h2>{t('support.mine')}</h2><Load q={q} empty={<p>{t('empty.inquiries')}</p>}>{(d) => <div className="reviews">{d.map((i: Row) => <article key={i.id}><header><Status s={i.status} ns="iq" />{i.ref_code && <b>{i.ref_code}</b>}<time className="muted">{date(i.created_at)}</time></header><p>{i.body}</p>{i.reply && <blockquote>{i.reply}</blockquote>}</article>)}</div>}</Load></section></Page>
}
export function Notices() {
  const { t, L, date } = useApp()
  const q = useApi('/home?region=1')
  return <Page title={t('notices')}><Load q={q}>{(d) => d.notices.length ? <div className="reviews pad">{d.notices.map((n: Row) => <article key={n.id}><h2>{L(n, 'title')}</h2><time className="muted">{date(n.created_at)}</time><p className="pre">{L(n, 'body')}</p></article>)}</div> : <p className="state">{t('empty.notices')}</p>}</Load></Page>
}
/** pro는 전문가용 글 */
export function Legal({ pro }: { pro?: boolean }) {
  const { t, service } = useApp(), isDraft = useDraft(), booking = useSearchParams()[0].get('for') === 'booking'
  return <Page title={t('legal')}><div className="pad prose">{service === 'check' ? [...(pro ? ['pro_terms', 'pro_privacy'] : ['terms', 'privacy', ...BOOKING_DOCS]), 'marketing'].map((k, i) => <details className="legalbox" key={k} open={booking ? k.startsWith('booking_') : !i}><summary>{t('legal.' + k)}</summary><LegalText body={t(`ck.legal_${k}_body`)} draft={isDraft(k)} /></details>) : <><p className="note warn">{t('legal.draft')}</p>{['terms', 'privacy'].map((k) => <section key={k}><h2>{t('legal.' + k)}</h2><p className="pre">{t('legal.' + k + '_body')}</p></section>)}</>}</div></Page>
}
