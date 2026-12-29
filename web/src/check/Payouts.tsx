// 전문가 정산: 다음에 받을 돈, 예약별 지급 상태, 입금 내역. 계좌는 내 정보에서 정한다
import { useState, type ReactNode } from 'react'
import { BANKS } from '../../../shared/banks.ts'
import { api, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Form, Load } from '../ui.tsx'
import { Lock } from 'lucide-react'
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
  if (q.error?.code === 'no_expert') return <Page title={t('cpo.title')} back={false}><div className="apply"><p className="note">{t('cp.before_bank')}</p><Link className="btn line wide" to="/profile/bank">{t('cpo.bank_set')}</Link></div></Page>
  return <Page title={t('cpo.title')} back={false}><Load q={q}>{(d) => {
    // 예약 한 건마다 한 줄. 되돌린 지급의 예약은 다시 지급 전으로 돌아와 있다
    const jobs: Row[] = [...d.waiting, ...d.history.filter((p: Row) => !p.reversed_at).flatMap((p: Row) => p.items.map((i: Row) => ({ ...i, state: 'paid', paid_at: p.at })))].map((j) => ({ ...j, kind: kindOf(j.state) }))
    const list = jobs.filter((j) => kind === 'all' || j.kind === kind).sort((a, b) => b.slot_start.localeCompare(a.slot_start))
    return <>
      <section className="payday"><p>{t('cpo.next', { date: date(d.next.date, { long: true }) })}</p><strong>{money(d.next.amount)}</strong>{d.debit > 0 && <p className="muted">{t('cpo.debit_left', { v: money(d.debit) })}</p>}</section>
      {d.bank.state !== 'ok' && <div className={'next' + (d.bank.state === 'waiting' ? ' calm' : '')}><b>{t(`cpo.my_${d.bank.state}`)}</b>{d.bank.note && <span>{d.bank.note}</span>}{d.bank.state !== 'waiting' && <Link className="btn" to="/profile/bank">{t('cpo.bank_set')}</Link>}</div>}
      <section><h2>{t('cpo.jobs')}</h2><Seg label={t('cpo.jobs')} on={kind} flip={(k) => setSp(k === 'all' ? {} : { tab: k }, { replace: true })} list={KINDS.map((k) => [k, t(k === 'all' ? 'all' : `cpo.f_${k}`), k === 'all' ? jobs.length : jobs.filter((j) => j.kind === k).length])} />
        {list.length ? <><p className="split psum"><span>{t('cpo.f_sum', { n: list.length })}</span><b>{money(list.reduce((n, j) => n + j.amount, 0))}</b></p>
          <div className="rows">{list.map((j) => <Link key={j.id} className="job" to={`/bookings/${j.id}`}><span className="grow"><b>{carName(j)}</b><span className="small muted">{j.code}, {date(j.slot_start)}</span><span className="small">{t(`cpo.s_${j.state}`, { at: date(j.paid_at ?? j.ready_at) })}</span>{j.reason && <span className="small muted">{t('cpo.custom')} {j.reason}</span>}</span><span className="end"><i className={`paytag ${j.kind}`}>{t(`cpo.f_${j.kind}`)}</i><b>{money(j.amount)}</b>{j.payday && <span className="small muted">{t('cpo.on', { at: date(j.payday) })}</span>}</span></Link>)}</div></> : <p className="state">{t('cpo.f_none')}</p>}</section>
      {['all', 'paid'].includes(kind) && <section><h2>{t('cpo.batches')}</h2>{d.history.length ? <><ul className="entries bare">{d.history.map((p: Row) => <li key={p.id} className={p.reversed_at ? 'struck' : ''}><div className="split"><span>{date(p.at)}</span><b>{money(p.net)}</b></div>{p.bank_ref && <small>{t('cka.bank_ref')} {p.bank_ref}</small>}
        {p.net !== p.gross && <small>{t('cpo.gross')} {money(p.gross)}{p.offset_amount > 0 && `, ${t('cpo.debit')} ${money(p.offset_amount)}`}{p.deduction > 0 && `, ${t('cpo.deduction')} ${money(p.deduction)} (${p.deduction_reason})`}</small>}
        {p.reversed_at && <small className="bad-text">{t('cpo.reversed', { at: date(p.reversed_at) })} {p.unreturned && `${t('cpo.unreturned')} `}{p.reverse_reason}</small>}<details><summary>{t('cpo.included', { n: p.items.length })}</summary><ul className="plain">{p.items.map((i: Row) => <li key={i.id} className="split"><Link className="link" to={`/bookings/${i.id}`}>{i.code}, {carName(i)}</Link><span>{money(i.amount)}</span></li>)}</ul></details></li>)}</ul>
        <div className="csvrow"><input type="month" aria-label={t('f.month')} value={m} max={now} onChange={(e) => e.target.value && setM(e.target.value)} /><a className="btn line" href={`/api/check/pro/payouts.csv?month=${m}`}>{t('cpo.csv')}</a></div></> : <p className="muted">{t('cpo.no_history')}</p>}</section>}
    </>
  }}</Load></Page>
}
/** 예약 상세의 지급 상태 */
export function PayLine({ pay }: { pay: Row | null }) {
  const { t, money, date } = useApp()
  if (!pay) return null
  return <p className="note"><b>{t('cpo.box')} {money(pay.amount)}</b><br />{pay.payout ? t('cpo.s_paid', { at: date(pay.payout.at) }) : t(`cpo.s_${pay.state}`, { at: date(pay.ready_at) })}{pay.custom && <><br />{t('cpo.custom')} {pay.reason}</>}</p>
}
