// 대출·보험 상담 신청
import { HandCoins } from 'lucide-react'
import { useState } from 'react'
import { CONSULT_KINDS, CONSULT_TERMS } from '../../../shared/check.ts'
import { api, useAction, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Sheet, Status } from '../ui.tsx'

const LIVE = ['received', 'contacted', 'forwarded']
export function Consults({ id, open, list, reload }: { id: string; open: boolean; list: Row[]; reload: () => void }) {
  const { t, date, toast } = useApp()
  const [ask, setAsk] = useState(false), [to, setTo] = useState<Row | null>(null)
  const { busy, run } = useAction()
  const left = CONSULT_KINDS.filter((k) => !list.some((c) => c.kind === k && LIVE.includes(c.status)))
  if (!list.length && !open) return null
  const answer = async (answer: 'yes' | 'no', share_report = false) => { await api('POST', `/check/consults/${to!.id}/partner`, { answer, partner_id: to!.partner_id, share_report, version: CONSULT_TERMS }); setTo(null); toast(t('ok.saved')); reload() }
  return <section><h2 className="ih"><HandCoins size={24} strokeWidth={1.9} aria-hidden />{t('cs.title')}</h2>
    {list.map((c) => <div className="creview" key={c.id}><div className="between"><b>{t(`cs.k_${c.kind}`)}</b><Status s={c.status} ns="css" /></div><p className="small muted">{date(c.created_at, { time: true })}</p>
      {c.partner_name && LIVE.includes(c.status) && (c.partner_answer ? <p>{t(`cs.said_${c.partner_answer}`, { name: c.partner_name })}</p> : <><p>{t('cs.partner_ask', { name: c.partner_name })}</p><Btn onClick={() => setTo(c)}>{t('cs.partner_see')}</Btn></>)}
      {(LIVE.includes(c.status) || (c.status === 'closed' && c.forwarded_at)) && <div className="actions"><button type="button" className="link" disabled={busy} onClick={() => confirm(t(c.forwarded_at ? 'cs.cancel_sent' : 'cs.cancel_ask')) && run(async () => { await api('POST', `/check/consults/${c.id}/cancel`); reload() }, t('cs.cancelled'))}>{t('cs.cancel')}</button></div>}</div>)}
    {open && left.length > 0 && <><p>{t('cs.what')}</p><Btn kind="line" onClick={() => setAsk(true)}>{t('cs.ask')}</Btn></>}
    {ask && <Sheet title={t('cs.ask')} onClose={() => setAsk(false)}><p>{t('cs.what')}</p><Form submit={t('cs.send')} init={{ kind: left[0] }} fields={[{ k: 'kind', label: t('cs.kind'), type: 'select', req: true, opts: left.map((k) => [k, t(`cs.k_${k}`)]) }, { k: 'call_time', label: t('cs.call_time'), hint: t('cs.call_time_hint') }, { k: 'note', label: t('cs.note'), type: 'area', hint: t('cs.note_hint') }, { k: 'terms', label: '', view: () => <p className="note pre">{t('cs.terms')}</p> }, { k: 'agree', label: t('cs.agree'), type: 'check', req: true }]}
      onSubmit={async ({ kind, call_time, note, agree }) => { await api('POST', `/check/bookings/${id}/consult`, { kind, call_time: call_time ?? '', note: note ?? '', agree, version: CONSULT_TERMS }); setAsk(false); toast(t('cs.sent')); reload() }} /></Sheet>}
    {to && <Sheet title={t('cs.partner_title')} onClose={() => setTo(null)}><p className="pre">{t('cs.partner_terms', { name: to.partner_name })}</p><Form submit={t('cs.yes')} fields={[{ k: 'share_report', label: t('cs.share_report'), type: 'check' }]} onSubmit={(v) => answer('yes', !!v.share_report)} /><button type="button" className="link" disabled={busy} onClick={() => run(() => answer('no'))}>{t('cs.no')}</button></Sheet>}
  </section>
}
