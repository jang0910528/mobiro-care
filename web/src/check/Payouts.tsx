// 전문가 정산: 다음에 받을 돈, 기다리는 예약과 이유, 받은 내역, 계좌
import { useState } from 'react'
import { BANKS } from '../../../shared/banks.ts'
import { api, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Form, Load, Sheet } from '../ui.tsx'
import { Lock } from 'lucide-react'
import { Link } from 'react-router'
import { readDraft, saveDraft } from './draft.ts'
import { carName } from './Bookings.tsx'

function BankForm({ prev, save }: { prev: Row; save: (v: { bin: string; account: string; holder: string }) => Promise<unknown> }) {
  const { t } = useApp()
  return <Form submit={t('save')} init={prev} fields={[{ k: 'bin', label: t('cka.bank'), type: 'select', req: true, opts: [['', '-'], ...Object.entries(BANKS).sort((a, b) => a[1].localeCompare(b[1]))].slice(prev.bin ? 1 : 0) as [string, string][] }, { k: 'account', label: t('cka.account'), req: true, pattern: '[0-9A-Za-z\\s.\\-]{4,30}' }, { k: 'holder', label: t('cka.holder'), req: true, hint: t('cpo.holder_hint') }]} onSubmit={(v) => save({ bin: v.bin, account: v.account.replace(/[\s.-]/g, ''), holder: v.holder })} />
}
export function Payouts() {
  const { t, me, money, date, toast } = useApp()
  const q = useApi('/check/pro/payouts')
  const [bank, setBank] = useState(false), now = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7), [m, setM] = useState(now)
  // 신청하기 전에는 받을 계좌만 미리 적어 둔다. 신청서를 낼 때 함께 보낸다
  if (q.error?.code === 'no_expert') return <Page title={t('cpo.title')} back={false}><div className="apply"><p className="note">{t('cp.before_bank')}</p><div className="aform"><article><h2>{t('cpo.account')}<span className="abadge grey"><Lock size={15} aria-hidden />{t('cp.docs_only')}</span></h2><p className="small muted">{t('cpo.bank_note')}</p><BankForm prev={readDraft(me!.id).bank ?? {}} save={async (v) => { saveDraft(me!.id, { bank: v }); toast(t('cp.kept')) }} /></article></div></div></Page>
  return <Page title={t('cpo.title')} back={false}><Load q={q}>{(d) => <>
    <section className="payday"><p>{t('cpo.next', { date: date(d.next.date, { long: true }) })}</p><strong>{money(d.next.amount)}</strong>{d.debit > 0 && <p className="muted">{t('cpo.debit_left', { v: money(d.debit) })}</p>}</section>
    {d.bank.state !== 'ok' && <div className={'next' + (d.bank.state === 'waiting' ? ' calm' : '')}><b>{t(`cpo.my_${d.bank.state}`)}</b>{d.bank.note && <span>{d.bank.note}</span>}{d.bank.state !== 'waiting' && <button type="button" className="btn" onClick={() => setBank(true)}>{t('cpo.bank_set')}</button>}</div>}
    <section><h2>{t('cpo.waiting')}</h2>{d.waiting.length ? <div className="rows">{d.waiting.map((j: Row) => <Link key={j.id} className="job" to={`/bookings/${j.id}`}><span className="grow"><b>{carName(j)}</b><span className="small muted">{j.code}, {date(j.slot_start)}</span><span className="small">{t(`cpo.s_${j.state}`, { at: date(j.ready_at) })}</span>{j.reason && <span className="small muted">{t('cpo.custom')} {j.reason}</span>}</span><span className="end"><b>{money(j.amount)}</b>{j.payday && <span className="small muted">{t('cpo.on', { at: date(j.payday) })}</span>}</span></Link>)}</div> : <p className="muted">{t('cpo.no_waiting')}</p>}</section>
    <section><h2>{t('cpo.received')}</h2>{d.history.length ? <><ul className="entries bare">{d.history.map((p: Row) => <li key={p.id} className={p.reversed_at ? 'struck' : ''}><div className="split"><span>{date(p.at)}</span><b>{money(p.net)}</b></div>{p.bank_ref && <small>{t('cka.bank_ref')} {p.bank_ref}</small>}
      {p.net !== p.gross && <small>{t('cpo.gross')} {money(p.gross)}{p.offset_amount > 0 && `, ${t('cpo.debit')} ${money(p.offset_amount)}`}{p.deduction > 0 && `, ${t('cpo.deduction')} ${money(p.deduction)} (${p.deduction_reason})`}</small>}
      {p.reversed_at && <small className="bad-text">{t('cpo.reversed', { at: date(p.reversed_at) })} {p.unreturned && `${t('cpo.unreturned')} `}{p.reverse_reason}</small>}<details><summary>{t('cpo.included', { n: p.items.length })}</summary><ul className="plain">{p.items.map((i: Row) => <li key={i.id} className="split"><Link className="link" to={`/bookings/${i.id}`}>{i.code}, {carName(i)}</Link><span>{money(i.amount)}</span></li>)}</ul></details></li>)}</ul>
      <div className="csvrow"><input type="month" aria-label={t('f.month')} value={m} max={now} onChange={(e) => e.target.value && setM(e.target.value)} /><a className="btn line" href={`/api/check/pro/payouts.csv?month=${m}`}>{t('cpo.csv')}</a></div></> : <p className="muted">{t('cpo.no_history')}</p>}</section>
    <section><h2>{t('cpo.account')}</h2>{d.bank.account ? <p>{d.bank.bank}, {d.bank.account}, {d.bank.holder}</p> : d.old_bank && <p className="note">{t('cpo.old_bank', { v: d.old_bank })}</p>}{d.bank.account && <button type="button" className="link" onClick={() => setBank(true)}>{t('cpo.bank_change')}</button>}</section>
    {bank && <Sheet title={t('cpo.account')} onClose={() => setBank(false)}><p className="muted">{t('cpo.bank_note')}</p><BankForm prev={d.bank} save={async (v) => { await api('PUT', '/check/pro/bank', v); toast(t('ok.saved')); setBank(false); q.reload() }} /></Sheet>}
  </>}</Load></Page>
}
/** 예약 상세의 지급 상태 */
export function PayLine({ pay }: { pay: Row | null }) {
  const { t, money, date } = useApp()
  if (!pay) return null
  return <p className="note"><b>{t('cpo.box')} {money(pay.amount)}</b><br />{pay.payout ? t('cpo.s_paid', { at: date(pay.payout.at) }) : t(`cpo.s_${pay.state}`, { at: date(pay.ready_at) })}{pay.custom && <><br />{t('cpo.custom')} {pay.reason}</>}</p>
}
