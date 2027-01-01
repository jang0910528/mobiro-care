// CHECK 전문가 정산: 지급하기, 지급 기록, 월별 돈 맞추기
import QR from 'qrcode'
import { useEffect, useState } from 'react'
import { carTitle, payday, vietQr } from '../../../shared/check.ts'
import { ChoosePeriod, More, usePut } from './filters.tsx'
import { useSearchParams } from 'react-router'
import { ApiError, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Load, Sheet, type F } from '../ui.tsx'
import { H, secure, Table, Subs } from './ui.tsx'

const carOf = (v: Row) => [carTitle(v), v.year].filter(Boolean).join(' ')
export function Payouts() {
  const { t, money, date } = useApp()
  const [tab, setTab] = useState<'due' | 'history' | 'money'>('due'), [sp, setSp] = useSearchParams(), [id, setId] = useState(sp.get('expert') ?? '')
  const q = useApi('/admin/check/payouts')
  return <><H title={t('cpo.title')} /><Subs label={t('cpo.title')} now={tab} go={setTab} list={(['due', 'history', 'money'] as const).map((k) => [k, t(`cpo.tab_${k}`)] as const)} />
    {tab === 'due' && <Load q={q}>{(d) => <><p className="lead">{t('cpo.how', { day: t(`wd.${d.weekday}`), date: date(payday(new Date(Date.now() - 864e5), d.weekday)) })}</p>
      {d.experts.length ? <Table><thead><tr><th>{t('actor.expert')}</th><th>{t('cpo.account')}</th><th className="n">{t('cpo.count')}</th><th className="n">{t('cpo.gross')}</th><th className="n">{t('cpo.debit')}</th><th className="n">{t('cpo.later')}</th><th /></tr></thead><tbody>{d.experts.map((e: Row) => <tr key={e.id}><td>{e.name}{e.is_test && <small className="muted"> {t('test')}</small>}{e.due && <small className="warn-text"> {t('cpo.due')}</small>}</td><td className={e.bank === 'ok' ? '' : 'warn-text'}>{t(`cpo.b_${e.bank}`)}</td><td className="n">{e.count}</td><td className="n">{money(e.total)}</td><td className="n">{e.debit ? money(e.debit) : '-'}</td><td className="n">{e.waiting ? money(e.waiting_total) : '-'}</td><td><button type="button" className="link" onClick={() => setId(e.id)}>{t('open_detail')}</button></td></tr>)}</tbody></Table> : <p className="state">{t('cpo.none')}</p>}</>}</Load>}
    {tab === 'history' && <History />}{tab === 'money' && <Money />}
    {id && <Expert id={id} close={() => { setId(''); if (sp.has('expert')) setSp({}, { replace: true }) }} reload={q.reload} />}</>
}
export function BankCheck({ id, bank, old, done }: { id: string; bank: Row; old: string; done: () => void }) {
  const { t, toast } = useApp()
  const [no, setNo] = useState(false)
  const put = async (ok: boolean, note = '') => { await secure('POST', `/admin/check/experts/${id}/bank-check`, { ok, note, bin: bank.bin, account: bank.account, holder: bank.holder }); toast(t('ok.saved')); setNo(false); done() }
  return <><h3>{t('cpo.account')}</h3><p className={bank.state === 'ok' ? '' : 'warn-text'}>{t(`cpo.b_${bank.state}`)}{bank.note && `: ${bank.note}`}</p>
    {bank.account ? <dl className="info"><div className="pair"><dt>{t('cka.bank')}</dt><dd>{bank.bank}</dd></div><div className="pair"><dt>{t('cka.account')}</dt><dd>{bank.account}</dd></div><div className="pair"><dt>{t('cka.holder')}</dt><dd>{bank.holder}</dd></div></dl> : old && <p className="note">{t('cpo.old_bank', { v: old })}</p>}
    {bank.account && bank.state !== 'ok' && <Form submit={t('cpo.bank_ok')} fields={[]} onSubmit={() => put(true)}>{() => <p className="muted">{t('cpo.bank_how')}</p>}</Form>}
    {bank.account && bank.state !== 'rejected' && (no ? <Form submit={t('cpo.bank_no')} fields={[{ k: 'note', label: t('f.reason'), req: true, hint: t('cpo.seen') }]} onSubmit={(v) => put(false, v.note)} /> : <button type="button" className="link" onClick={() => setNo(true)}>{t('cpo.bank_no')}</button>)}</>
}
function Expert({ id, close, reload }: { id: string; close: () => void; reload: () => void }) {
  const { t, date } = useApp()
  const q = useApi(`/admin/check/payouts/${id}`)
  const done = () => { q.reload(); reload() }
  // 은행 앱에 다녀온 사이 다른 관리자가 지급했거나 계좌가 바뀌었을 수 있다
  useEffect(() => { const on = () => { if (document.visibilityState === 'visible') q.reload() }; addEventListener('focus', on); document.addEventListener('visibilitychange', on); return () => { removeEventListener('focus', on); document.removeEventListener('visibilitychange', on) } }, [q.reload])
  return <Sheet title={t('cpo.pay_title')} onClose={close}><Load q={q}>{(d) => {
    const ready = d.jobs.filter((j: Row) => j.state === 'ready'), wait = d.jobs.filter((j: Row) => j.state !== 'ready')
    return <><h3>{d.expert.name} {d.expert.phone && <a href={`tel:${d.expert.phone}`}>{d.expert.phone}</a>}</h3>
      <BankCheck id={id} bank={d.bank} old={d.old_bank} done={done} />
      {/* 금액이나 계좌가 달라지면 고른 내용을 버리고 새 값으로 다시 시작한다 */}
      {ready.length > 0 && <Pay key={JSON.stringify([ready.map((j: Row) => [j.id, j.amount]), d.debit, d.bank])} id={id} ready={ready} debit={d.debit} bank={d.bank} done={done} />}
      {wait.length > 0 && <><h3>{t('cpo.later')}</h3><Jobs jobs={wait} /></>}
      <Debits id={id} debit={d.debit} list={d.debits} done={done} />
      <h3>{t('cpo.tab_history')}</h3>{d.payouts.length ? <List list={d.payouts} done={done} /> : <p className="muted">{t('none')}</p>}</>
  }}</Load></Sheet>
}
const Jobs = ({ jobs }: { jobs: Row[] }) => {
  const { t, money, date } = useApp()
  return <ul className="entries bare">{jobs.map((j) => <li key={j.id}><div className="split"><span>{j.code}, {carOf(j.vehicle)}</span><b>{money(j.amount)}</b></div><small>{t(`cpo.s_${j.state}`, { at: date(j.ready_at) })}</small></li>)}</ul>
}
function Pay({ id, ready, debit, bank, done }: { id: string; ready: Row[]; debit: number; bank: Row; done: () => void }) {
  const { t, money, date, toast } = useApp()
  const [off, setOff] = useState<string[]>([])
  const items = ready.filter((j) => !off.includes(j.id)), gross = items.reduce((n, j) => n + j.amount, 0), offset = Math.min(gross, debit), left = gross - offset
  const send = async (v: Row) => {
    const net = left - (v.deduction ?? 0)
    try {
      await secure('POST', `/admin/check/payouts/${id}`, { items: items.map((j) => ({ id: j.id, amount: j.amount })), offset, deduction: v.deduction ?? 0, deduction_reason: v.deduction_reason ?? '', bin: bank.bin ?? undefined, account: bank.account ?? undefined, holder: bank.holder ?? undefined, bank_ref: net > 0 ? v.bank_ref : '', note: v.note })
    } catch (e) { if (e instanceof ApiError && ['payout_changed', 'bank_unconfirmed'].includes(e.code)) { toast(t(`err.${e.code}`), true); done(); return } throw e }
    toast(t('cpo.paid')); done()
  }
  const fields: F[] = [{ k: 'deduction', label: t('cpo.deduction'), type: 'money', hint: t('cpo.deduction_hint') }, { k: 'deduction_reason', label: t('cpo.deduction_reason'), req: true, show: (v) => v.deduction > 0 },
    { k: 'sum', label: '', view: (v) => {
      const net = left - (Number(v.deduction) || 0)
      return <><table className="ledger"><tbody><tr><th>{t('cpo.gross')} ({items.length})</th><td>{money(gross)}</td></tr>{offset > 0 && <tr><th>{t('cpo.debit')}</th><td>-{money(offset)}</td></tr>}{Number(v.deduction) > 0 && <tr><th>{t('cpo.deduction')}</th><td>-{money(v.deduction)}</td></tr>}<tr className="sum"><th>{t('cpo.net')}</th><td>{money(net)}</td></tr></tbody></table>
        {net > 0 ? <Transfer bank={bank} amount={net} /> : <p className="note">{t(net < 0 ? 'err.deduction_exceeds' : 'cpo.zero')}</p>}</> } },
    { k: 'bank_ref', label: t('cka.bank_ref'), req: true, hint: t('cka.bank_ref_hint'), show: (v) => left - (Number(v.deduction) || 0) > 0 }, { k: 'note', label: t('f.notes') }]
  return <><h3>{t('cpo.pick')}</h3><ul className="entries bare">{ready.map((j) => <li key={j.id}><label className="check"><input type="checkbox" checked={!off.includes(j.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== j.id) : [...off, j.id])} /><span className="grow"><span className="split"><span>{j.code}, {carOf(j.vehicle)}</span><b>{money(j.amount)}</b></span><small>{date(j.slot_start)}, {t(`cst.${j.status}`)}{j.kept < j.total && `, ${t('cpo.kept', { v: money(j.kept) })}`}{j.custom && `, ${t('cpo.custom')} ${j.reason}`}</small></span></label></li>)}</ul>
    {items.length > 0 && (bank.state === 'ok' || left === 0 ? <div className="next calm"><Form submit={t('cpo.do')} fields={fields} onSubmit={send} /></div> : <p className="note warn">{t('err.bank_unconfirmed')}</p>)}</>
}
/** 은행 앱으로 찍으면 계좌와 금액이 채워지는 QR */
function Transfer({ bank, amount }: { bank: Row; amount: number }) {
  const { t, money } = useApp()
  const [img, setImg] = useState('')
  const qr = vietQr({ bin: bank.bin, account: bank.account, amount, memo: 'MOBIRO CHECK' })
  useEffect(() => { let on = true; QR.toDataURL(qr, { margin: 2, width: 400 }).then((x) => on && setImg(x), () => on && setImg('')); return () => { on = false } }, [qr])
  return <figure className="payqr">{img && <img src={img} alt={t('cpo.qr')} width={200} height={200} />}<figcaption><b>{money(amount)}</b><br />{bank.bank} {bank.account}<br />{bank.holder}<br /><span className="muted">{t('cpo.qr')}</span></figcaption></figure>
}
function Debits({ id, debit, list, done }: { id: string; debit: number; list: Row[]; done: () => void }) {
  const { t, money, date, toast } = useApp()
  const [act, setAct] = useState<'' | 'add' | 'less'>('')
  return <><h3>{t('cpo.debit')}</h3><p>{debit ? t('cpo.debit_left', { v: money(debit) }) : t('none')}</p>
    {list.length > 0 && <ul className="plain">{list.map((x, i) => <li key={i}>{date(x.at)} {money(x.amount)}, {x.reason}{x.actor && `, ${x.actor}`}</li>)}</ul>}
    <div className="actions"><button type="button" className="link" onClick={() => setAct(act === 'add' ? '' : 'add')}>{t('cpo.debit_add')}</button>{debit > 0 && <button type="button" className="link" onClick={() => setAct(act === 'less' ? '' : 'less')}>{t('cpo.debit_less')}</button>}</div>
    {act && <Form key={act} submit={t(act === 'add' ? 'cpo.debit_add' : 'cpo.debit_less')} fields={[{ k: 'amount', label: t('cpo.amount'), type: 'money', req: true, hint: t(act === 'add' ? 'cpo.debit_hint' : 'cpo.debit_less_hint', { v: money(debit) }) }, { k: 'sent', label: t('cpo.kind'), type: 'select', req: true, opts: [['', '-'], ['yes', t(act === 'add' ? 'cpo.sent_yes' : 'cpo.back_yes')], ['no', t(act === 'add' ? 'cpo.sent_no' : 'cpo.back_no')]] }, { k: 'reason', label: t('f.reason'), req: true, hint: t('cpo.seen') }]} onSubmit={async (v) => { await secure('POST', `/admin/check/experts/${id}/debit`, { amount: act === 'add' ? v.amount : -v.amount, reason: v.reason, sent: v.sent === 'yes' }); toast(t('ok.saved')); setAct(''); done() }} />}</>
}
/** 지급 기록. 거래번호를 잘못 넣었거나 송금이 반송되면 묶음 전체를 되돌린다 */
function List({ list, done, name }: { list: Row[]; done: () => void; name?: boolean }) {
  const { t, money, date, toast } = useApp()
  const [rev, setRev] = useState('')
  return <ul className="entries bare">{list.map((p) => <li key={p.id} className={p.reversed_at ? 'struck' : ''}><div className="split"><span>{name && <>{p.expert}{p.is_test && <small className="muted"> {t('test')}</small>}, </>}{date(p.at, { time: true })}</span><b>{money(p.net)}</b></div>
    <small>{p.bank_ref && `${p.bank_ref}, ${p.bank.bank} ${p.bank.account}`}{p.note && `, ${p.note}`}</small>{p.net !== p.gross && <small>{t('cpo.gross')} {money(p.gross)}{p.offset_amount > 0 && `, ${t('cpo.debit')} ${money(p.offset_amount)}`}{p.deduction > 0 && `, ${t('cpo.deduction')} ${money(p.deduction)} (${p.deduction_reason})`}</small>}
    <small>{p.items.map((i: Row) => `${i.code} ${money(i.amount)}`).join(', ')}</small>
    {p.reversed_at ? <small className="bad-text">{t('cpo.reversed', { at: date(p.reversed_at, { time: true }) })} {p.unreturned && `${t('cpo.unreturned')} `}{p.reverse_reason}</small> : <button type="button" className="link" onClick={() => setRev(rev === p.id ? '' : p.id)}>{t('cpo.reverse')}</button>}
    {rev === p.id && !p.reversed_at && <Form submit={t('cpo.reverse')} fields={[...(p.net > 0 ? [{ k: 'returned', label: t('cpo.returned'), type: 'select' as const, req: true, opts: [['', '-'], ['yes', t('cpo.returned_yes')], ['no', t('cpo.returned_no')]] as [string, string][] }] : []), { k: 'reason', label: t('f.reason'), req: true, hint: t('cpo.reverse_hint') }]} onSubmit={async (v) => { await secure('POST', `/admin/check/payouts/${p.id}/reverse`, { reason: v.reason, returned: v.returned !== 'no' }); toast(t('ok.saved')); setRev(''); done() }} />}</li>)}</ul>
}
function History() {
  const { t } = useApp()
  const [term, setTerm] = useState(''), [s, setS] = useState(''), [sp] = usePut()
  const q = useApi<Row[]>(`/admin/check/payouts/history?${new URLSearchParams({ q: s, from: sp.get('from') ?? '', to: sp.get('to') ?? '' })}`)
  return <><form className="filters" onSubmit={(e) => { e.preventDefault(); setS(term) }}><input type="search" placeholder={t('cpo.search')} aria-label={t('cpo.search')} value={term} onChange={(e) => setTerm(e.target.value)} /><Btn type="submit" kind="line">{t('search')}</Btn></form><More keys={[]}><ChoosePeriod /></More><Load q={q} empty={<p>{t('empty.data')}</p>}>{(d) => <List list={d} done={q.reload} name />}</Load></>
}
function Money() {
  const { t, money } = useApp()
  const now = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7)
  const [m, setM] = useState(now), [test, setTest] = useState(false)
  const arg = `month=${m}&test=${test ? 1 : 0}`, q = useApi(`/admin/check/money?${arg}`)
  const Lines = ({ rows }: { rows: [string, number, boolean?][] }) => <table className="ledger"><tbody>{rows.map(([k, v, sum]) => <tr key={k} className={sum ? 'sum' : ''}><th>{t(`cpo.m_${k}`)}</th><td>{money(v || 0)}</td></tr>)}</tbody></table>
  return <><div className="filters"><input type="month" aria-label={t('f.month')} value={m} max={now} onChange={(e) => e.target.value && setM(e.target.value)} /><label className="chip"><input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />{t('cpo.test_only')}</label><a className="btn line" href={`/api/admin/check/money.csv?${arg}`}>CSV</a></div>
    <Load q={q}>{(d) => <div className="moneys"><section><h2>{t('cpo.m_month')}</h2><Lines rows={[['opening', d.opening], ['received', d.received], ['refunded', -d.refunded], ['paid', -d.paid], ['closing', d.closing, true]]} />{(d.deducted !== 0 || d.offset !== 0) && <p className="muted">{t('cpo.m_not_sent', { a: money(d.deducted), b: money(d.offset) })}</p>}</section>
      <section><h2>{t('cpo.m_now')}</h2><Lines rows={[['refunds', d.now.refunds], ['experts', d.now.experts], ['working', d.now.working], ['mobiro', d.now.mobiro], ...(d.now.owing ? [['owing', d.now.owing] as [string, number]] : []), ['balance', d.now.balance, true]]} />{d.now.deducted > 0 && <p className="muted">{t('cpo.m_tax', { v: money(d.now.deducted) })}</p>}<p className="note">{t('cpo.m_how')}</p></section></div>}</Load></>
}
/** 예약 상세의 전문가 지급액. 관리자가 사유를 적고 바꿀 수 있다 */
export function PayBox({ b, pay, done }: { b: Row; pay: Row; done: (p: Promise<unknown>) => Promise<void> }) {
  const { t, money, date } = useApp()
  const [edit, setEdit] = useState(false), trip = pay.travel_fee > 0 && !pay.payout
  const put = (amount: number | null, reason: string) => done(secure('POST', `/admin/check/bookings/${b.id}/pay`, { amount, reason })).then(() => setEdit(false))
  return <><h3>{t('cpo.box')}</h3><div className="split"><span>{pay.payout ? t('cpo.s_paid', { at: date(pay.payout.at) }) : t(`cpo.s_${pay.state}`, { at: date(pay.ready_at) })}{pay.custom && <small className="muted"> {t('cpo.custom')} {pay.reason}</small>}</span><b>{money(pay.amount)}</b></div>
    {pay.travel != null && <p className="muted">{t('ks.travel', { v: money(pay.travel) })}{pay.reason && `, ${pay.reason}`}</p>}
    {trip && <div className="next calm"><h3>{t('cpo.trip')}</h3><p className="muted">{t(pay.travel == null ? 'cpo.trip_how' : 'cpo.trip_set', { v: money(pay.travel ?? 0) })}</p><Form submit={t('cpo.trip_save')} init={{ amount: pay.travel ?? '' }} fields={[{ k: 'amount', label: t('cpo.trip_amount'), type: 'money', req: true, hint: t('cpo.trip_hint', { v: money(pay.travel_fee) }) }, { k: 'reason', label: t('f.reason'), req: true, hint: t('cpo.seen') }]} onSubmit={(v) => done(secure('POST', `/admin/check/bookings/${b.id}/travel-pay`, v))} /></div>}
    {pay.payout ? <p className="muted">{t('cpo.box_paid', { ref: pay.payout.bank_ref || '-' })}</p> : pay.state !== 'disputed' && pay.kept > 0 && <><button type="button" className="link" onClick={() => setEdit(!edit)}>{t('cpo.edit')}</button>
      {edit && <Form submit={t('save')} init={{ mode: 'set', amount: pay.amount }} fields={[...(pay.custom ? [{ k: 'mode', label: t('cpo.mode'), type: 'select' as const, req: true, opts: [['set', t('cpo.mode_set')], ['rule', t('cpo.mode_rule')]] as [string, string][] }] : []), { k: 'amount', label: t('cpo.amount'), type: 'money', req: true, hint: t('cka.will_refund_hint', { v: money(pay.kept) }), show: (v) => v.mode !== 'rule' }, { k: 'reason', label: t('f.reason'), req: true, hint: t('cpo.seen') }]} onSubmit={(v) => put(v.mode === 'rule' ? null : v.amount, v.reason)} />}</>}</>
}
