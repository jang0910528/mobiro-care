// 전문가 정산: 다음에 받을 돈, 예약별 지급 상태, 입금 내역. 계좌는 내 정보에서 정한다
import { useState, type ReactNode } from 'react'
import { BANKS } from '../../../shared/banks.ts'
import { api, useApi, useApp, type Row } from '../lib.tsx'
import { BellLink, Page } from '../shell.tsx'
import { Form, Load } from '../ui.tsx'
import { Banknote, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Clock, Download, Landmark, Lock, Wallet } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { readDraft, saveDraft } from './draft.ts'
import { carName } from './Bookings.tsx'
import { MakeLogo } from './Brand.tsx'
import { Seg } from './parts.tsx'
import { inPeriod, PeriodPick } from '../period.tsx'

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
  const kind = KINDS.find((k) => k === sp.get('tab')) ?? 'all', span = { from: sp.get('from') ?? '', to: sp.get('to') ?? '' }, put = (o: Record<string, string>) => setSp((p) => { for (const [k, v] of Object.entries(o)) if (v) p.set(k, v); else p.delete(k); return p }, { replace: true })
  if (q.error?.code === 'no_expert') return <Page title={t('cp.pay_title')} back={false} action={<BellLink />}><div className="apply"><p className="note">{t('cp.before_bank')}</p><Link className="btn line wide" to="/profile/bank">{t('cpo.bank_set')}</Link></div></Page>
  return <Page title={t('cp.pay_title')} back={false} action={<BellLink />}><Load q={q}>{(d) => {
    // 예약 한 건마다 한 줄. 되돌린 지급의 예약은 다시 지급 전으로 돌아와 있다
    const jobs: Row[] = [...d.waiting, ...d.history.filter((p: Row) => !p.reversed_at).flatMap((p: Row) => p.items.map((i: Row) => ({ ...i, state: 'paid', paid_at: p.at })))].map((j) => ({ ...j, kind: kindOf(j.state) })).filter((j) => inPeriod(j.slot_start, span)), sent: Row[] = d.history.filter((p: Row) => inPeriod(p.at, span))
    const list = jobs.filter((j) => kind === 'all' || j.kind === kind).sort((a, b) => b.slot_start.localeCompare(a.slot_start))
    const b = d.bank
    return <>
      <section className="payday"><div className="pcard"><div className="pnext"><i className="pico"><Wallet size={24} aria-hidden /></i><div><p>{t('cp.pay_due')}</p><strong>{money(d.next.amount)}</strong><p>{t('cp.pay_day')} <b>{date(d.next.date, { long: true })}</b></p>{d.debit > 0 && <p className="small muted">{t('cpo.debit_left', { v: money(d.debit) })}</p>}</div></div>
        {b.account && <Link className="pacct" to="/profile/bank"><Landmark size={19} aria-hidden /><span>{BANKS[b.bin]} ****{b.account.slice(-4)}</span><small className={`acct ${b.state}`}>{t(`cp.acct_${b.state}`)}</small><ChevronRight size={18} aria-hidden /></Link>}</div></section>
      {/* 인증 대기는 계좌 옆 이름표로 충분하다. 전문가가 할 일이 있을 때만 따로 알린다 */}
      {['none', 'rejected'].includes(b.state) && <div className="next"><b>{t(`cpo.my_${b.state}`)}</b>{b.note && <span>{b.note}</span>}<Link className="btn" to="/profile/bank">{t('cpo.bank_set')}</Link></div>}
      <section><h2>{t('cpo.jobs')}</h2><div className="pspan"><PeriodPick {...span} put={(p) => put(p)} keys={['month', 'last']} /></div>{(span.from || span.to) && <p className="small muted pspanhow">{t('cpo.span_how')}</p>}<Seg label={t('cpo.jobs')} on={kind} flip={(k) => put({ tab: k === 'all' ? '' : k })} list={KINDS.map((k) => [k, t(k === 'all' ? 'all' : `cpo.f_${k}`), k === 'all' ? jobs.length : jobs.filter((j) => j.kind === k).length])} />
        {list.length ? <><p className="psum"><span>{t('cpo.f_sum', { n: list.length })}</span><b>{money(list.reduce((n, j) => n + j.amount, 0))}</b></p>
          <div className="prows">{list.map((j) => <PayCard key={j.id} j={j} />)}</div></> : <div className="pempty pnone"><ReceiptArt /><b>{t(span.from || span.to ? 'cpo.span_none' : 'cpo.f_none')}</b>{!span.from && !span.to && <p>{t('cpo.f_none_d')}</p>}</div>}</section>
      {['all', 'paid'].includes(kind) && <section><h2>{t('cpo.batches')}</h2>{d.history.length ? <>{!sent.length && <p className="muted">{t('cpo.span_none_paid')}</p>}<ul className="prows pdeps">{sent.map((p: Row) => <li key={p.id} className={p.reversed_at ? 'back' : ''}><div className="pdep"><i className="pico"><Banknote size={22} aria-hidden /></i><div><span className="split"><span>{date(p.at)}</span><b className="pmoney">{money(p.net)}</b></span>{p.bank_ref && <small className="muted">{t('cka.bank_ref')} {p.bank_ref}</small>}</div></div>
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
  return <Link className="job pjob" to={`/bookings/${j.id}`}><span className="mpic"><MakeLogo make={j.vehicle.make} /></span><span className="grow"><span className="split"><i className={`paytag ${j.kind}`}>{t(`cpo.f_${j.kind}`)}</i><b className="pmoney">{money(j.amount)}</b></span><b>{carName(j)}</b><span className="small muted">{date(j.slot_start)} · {j.code}</span>{j.reason && <span className="small muted">{t('cpo.custom')} {j.reason}</span>}</span>
    <span className={`wnote ${j.kind}`}><I size={19} aria-hidden /><span>{t(`cpo.s_${j.state}`, { at: date(j.paid_at ?? j.ready_at) })}{j.payday && <b>{t('cpo.on', { at: date(j.payday) })}</b>}</span><ChevronRight size={18} aria-hidden /></span></Link>
}
/** 정산 건이 없을 때의 영수증과 동전 그림. 장식이라 읽지 않는다 */
const ReceiptArt = () => <svg className="receiptart" viewBox="0 0 200 140" aria-hidden>
  <circle cx="100" cy="74" r="62" fill="#eef3ff" /><path d="M64 22h66v92l-8.250-6-8.250 6-8.250-6-8.250 6-8.250-6-8.250 6-8.250-6-8.250 6z" fill="#fff" stroke="#8fabfa" strokeWidth="3" strokeLinejoin="round" />
  <path d="M77 42h26M77 56h40M77 70h40M77 84h22" stroke="#c3d2fd" strokeWidth="5" strokeLinecap="round" /><circle cx="134" cy="98" r="22" fill="#315ff5" stroke="#fff" strokeWidth="4" /><path d="m125 98 6.500 6.500 12-13" fill="none" stroke="#fff" strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round" />
  <ellipse cx="54" cy="116" rx="17" ry="6" fill="#ffd58a" stroke="#f2ae3c" strokeWidth="2" /><ellipse cx="54" cy="108" rx="17" ry="6" fill="#ffe3b0" stroke="#f2ae3c" strokeWidth="2" /><path d="M160 34v10M155 39h10M38 46v8M34 50h8" stroke="#8fabfa" strokeWidth="3" strokeLinecap="round" />
</svg>
/** 예약 상세의 최종 지급금액. off는 취소되어 끝난 예약이고, 확인이 끝나지 않은 금액은 숫자로 보이지 않는다 */
export function PayLine({ pay, off }: { pay: Row | null; off?: boolean }) {
  const { t, money, date } = useApp()
  const open = !pay || ['disputed', 'revising'].includes(pay.state)
  const line = off && pay?.amount === 0 ? t('cp.off_zero') : pay ? pay.payout ? t('cpo.s_paid', { at: date(pay.payout.at) }) : t(`cpo.s_${pay.state}`, { at: date(pay.ready_at) }) : ''
  return <><p className="paybox"><span>{t('cp.final')}</span><b>{open ? t('cp.pay_checking') : money(pay.amount)}</b></p>{line && <p className="ehint">{line}{pay?.payday && ` · ${t('cpo.on', { at: date(pay.payday) })}`}</p>}{pay && pay.travel > 0 && <p className="ehint">{t('ks.travel', { v: money(pay.travel) })}{pay.reason && `, ${pay.reason}`}</p>}{pay?.custom && <p className="ehint">{t('cpo.custom')} {pay.reason}</p>}</>
}
