// 전문가 정산: 다음에 받을 돈, 예약별 지급 상태, 입금 내역. 계좌는 내 정보에서 정한다
import { useState, type ReactNode } from 'react'
import { BANKS } from '../../../shared/banks.ts'
import { api, useApi, useApp, type Row } from '../lib.tsx'
import { BellLink, Page } from '../shell.tsx'
import { CarTile, Form, Load } from '../ui.tsx'
import { Banknote, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Clock, Download, Landmark, Lock, ReceiptText, Wallet } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { readDraft, saveDraft } from './draft.ts'
import { carName } from './Bookings.tsx'
import { Seg } from './parts.tsx'

function BankForm({ prev, save }: { prev: Row; save: (v: { bin: string; account: string; holder: string }) => Promise<unknown> }) {
  const { t } = useApp()
  return <Form submit={t('save')} init={prev} fields={[{ k: 'bin', label: t('cka.bank'), type: 'select', req: true, opts: [['', '-'], ...Object.entries(BANKS).sort((a, b) => a[1].localeCompare(b[1]))].slice(prev.bin ? 1 : 0) as [string, string][] }, { k: 'account', label: t('cka.account'), req: true, pattern: '[0-9A-Za-z\\s.\\-]{4,30}' }, { k: 'holder', label: t('cka.holder'), req: true, hint: t('cpo.holder_hint') }]} onSubmit={(v) => save({ bin: v.bin, account: v.account.replace(/[\s.-]/g, ''), holder: v.holder })} />
}
/** 내 정보 > 정산 계좌. 신청하기 전에는 적어 두었다가 신청서와 함께 보낸다 */
export function BankPage() {
  const { t, me, toast } = useApp()
  const q = useApi('/check/pro/payouts')
  const box = (prev: Row, save: Parameters<typeof BankForm>[0]['save'], top: ReactNode) => <div className="apply">{top}<div className="aform"><article><h2>{t('cpo.account')}<span className="abadge grey"><Lock size={15} aria-hidden />{t('cp.docs_only')}</span></h2><p className="small muted">{t('cpo.bank_note')}</p><BankForm prev={prev} save={save} /></article></div></div>
  return <Page title={t('cp.st_bank')}>{q.error?.code === 'no_expert'
    ? box(readDraft(me!.id).bank ?? {}, async (v) => { saveDraft(me!.id, { bank: v }); toast(t('cp.kept')) }, <p className="note">{t('cp.before_schedule')}</p>)
    : <Load q={q}>{({ bank, old_bank }) => box(bank, async (v) => { await api('PUT', '/check/pro/bank', v); toast(t('ok.saved')); q.reload() }, <>
      <div className={'next' + (['ok', 'waiting'].includes(bank.state) ? ' calm' : '')}><b>{t(`cpo.my_${bank.state}`)}</b>{bank.note && <span>{bank.note}</span>}{bank.account && <span>{bank.bank}, {bank.account}, {bank.holder}</span>}</div>
      {!bank.account && old_bank && <p className="note">{t('cpo.old_bank', { v: old_bank })}</p>}</>)}</Load>}</Page>
}
const KINDS = ['all', 'before', 'hold', 'paid'] as const
const kindOf = (state: string) => (state === 'paid' ? 'paid' : ['disputed', 'revising'].includes(state) ? 'hold' : 'before')
export function Payouts() {
  const { t, money, date } = useApp()
  const q = useApi('/check/pro/payouts')
  const [sp, setSp] = useSearchParams(), now = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7), [m, setM] = useState(now)
  const kind = KINDS.find((k) => k === sp.get('tab')) ?? 'all'
  if (q.error?.code === 'no_expert') return <Page title={t('cp.pay_title')} back={false} action={<BellLink />}><div className="apply"><p className="note">{t('cp.before_bank')}</p><Link className="btn line wide" to="/profile/bank">{t('cpo.bank_set')}</Link></div></Page>
  return <Page title={t('cp.pay_title')} back={false} action={<BellLink />}><Load q={q}>{(d) => {
    // 예약 한 건마다 한 줄. 되돌린 지급의 예약은 다시 지급 전으로 돌아와 있다
    const jobs: Row[] = [...d.waiting, ...d.history.filter((p: Row) => !p.reversed_at).flatMap((p: Row) => p.items.map((i: Row) => ({ ...i, state: 'paid', paid_at: p.at })))].map((j) => ({ ...j, kind: kindOf(j.state) }))
    const list = jobs.filter((j) => kind === 'all' || j.kind === kind).sort((a, b) => b.slot_start.localeCompare(a.slot_start))
    const b = d.bank
    return <>
      <section className="payday"><div className="pcard"><div className="pnext"><i className="pico"><Wallet size={24} aria-hidden /></i><div><p>{t('cpo.next', { date: date(d.next.date, { long: true }) })}</p><strong>{money(d.next.amount)}</strong>{d.debit > 0 && <p className="small muted">{t('cpo.debit_left', { v: money(d.debit) })}</p>}</div></div>
        {b.account && <Link className="pacct" to="/profile/bank"><Landmark size={19} aria-hidden /><span>{BANKS[b.bin]} ****{b.account.slice(-4)}</span><small className={b.state === 'ok' ? 'ok-text' : 'warn-text'}>{t(`cpo.b_${b.state}`)}</small><ChevronRight size={18} aria-hidden /></Link>}</div></section>
      {b.state !== 'ok' && <div className={'next' + (b.state === 'waiting' ? ' calm' : '')}><b>{t(`cpo.my_${b.state}`)}</b>{b.note && <span>{b.note}</span>}{b.state !== 'waiting' && <Link className="btn" to="/profile/bank">{t('cpo.bank_set')}</Link>}</div>}
      <section><h2>{t('cpo.jobs')}</h2><Seg label={t('cpo.jobs')} on={kind} flip={(k) => setSp(k === 'all' ? {} : { tab: k }, { replace: true })} list={KINDS.map((k) => [k, t(k === 'all' ? 'all' : `cpo.f_${k}`), k === 'all' ? jobs.length : jobs.filter((j) => j.kind === k).length])} />
        {list.length ? <><p className="psum"><span>{t('cpo.f_sum', { n: list.length })}</span><b>{money(list.reduce((n, j) => n + j.amount, 0))}</b></p>
          <div className="prows">{list.map((j) => <PayCard key={j.id} j={j} />)}</div></> : <div className="pempty pnone"><i className="pico"><ReceiptText size={30} aria-hidden /></i><b>{t('cpo.f_none')}</b><p>{t('cpo.f_none_d')}</p></div>}</section>
      {['all', 'paid'].includes(kind) && <section><h2>{t('cpo.batches')}</h2>{d.history.length ? <><ul className="prows pdeps">{d.history.map((p: Row) => <li key={p.id} className={p.reversed_at ? 'back' : ''}><div className="pdep"><i className="pico"><Banknote size={22} aria-hidden /></i><div><span className="split"><span>{date(p.at)}</span><b className="pmoney">{money(p.net)}</b></span>{p.bank_ref && <small className="muted">{t('cka.bank_ref')} {p.bank_ref}</small>}</div></div>
        {p.net !== p.gross && <dl><div><dt>{t('cpo.gross')}</dt><dd>{money(p.gross)}</dd></div>{p.offset_amount > 0 && <div><dt>{t('cpo.debit')}</dt><dd>-{money(p.offset_amount)}</dd></div>}{p.deduction > 0 && <div><dt>{t('cpo.deduction')} ({p.deduction_reason})</dt><dd>-{money(p.deduction)}</dd></div>}</dl>}
        {p.reversed_at && <p className="wnote hot"><CircleAlert size={19} aria-hidden /><span>{t('cpo.reversed', { at: date(p.reversed_at) })} {p.unreturned && `${t('cpo.unreturned')} `}{p.reverse_reason}</span></p>}<details><summary>{t('cpo.included', { n: p.items.length })}<ChevronDown size={19} aria-hidden /></summary><ul className="plain">{p.items.map((i: Row) => <li key={i.id} className="split"><Link className="link" to={`/bookings/${i.id}`}>{carName(i)} · {i.code}</Link><span>{money(i.amount)}</span></li>)}</ul></details></li>)}</ul>
        <div className="csvrow"><input type="month" aria-label={t('f.month')} value={m} max={now} onChange={(e) => e.target.value && setM(e.target.value)} /><a className="btn line" href={`/api/check/pro/payouts.csv?month=${m}`}><Download size={18} aria-hidden />{t('cpo.csv')}</a></div></> : <p className="muted">{t('cpo.no_history')}</p>}</section>}
    </>
  }}</Load></Page>
}
const ICON = { before: Clock, hold: CircleAlert, paid: CircleCheck }
/** 예약 한 건의 정산: 얼마를, 지금 어떤 상태이고 언제 받는지 */
function PayCard({ j }: { j: Row }) {
  const { t, money, date } = useApp()
  const I = ICON[j.kind as keyof typeof ICON]
  return <Link className="job pjob" to={`/bookings/${j.id}`}><CarTile /><span className="grow"><span className="split"><i className={`paytag ${j.kind}`}>{t(`cpo.f_${j.kind}`)}</i><b className="pmoney">{money(j.amount)}</b></span><b>{carName(j)}</b><span className="small muted">{date(j.slot_start)} · {j.code}</span>{j.reason && <span className="small muted">{t('cpo.custom')} {j.reason}</span>}</span>
    <span className={`wnote ${j.kind}`}><I size={19} aria-hidden /><span>{t(`cpo.s_${j.state}`, { at: date(j.paid_at ?? j.ready_at) })}{j.payday && <b>{t('cpo.on', { at: date(j.payday) })}</b>}</span><ChevronRight size={18} aria-hidden /></span></Link>
}
/** 예약 상세의 지급 상태 */
export function PayLine({ pay }: { pay: Row | null }) {
  const { t, money, date } = useApp()
  if (!pay) return null
  return <p className="note"><b>{t('cpo.box')} {money(pay.amount)}</b><br />{pay.payout ? t('cpo.s_paid', { at: date(pay.payout.at) }) : t(`cpo.s_${pay.state}`, { at: date(pay.ready_at) })}{pay.custom && <><br />{t('cpo.custom')} {pay.reason}</>}</p>
}
