import { useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useNavigationType } from 'react-router'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Files, Form, Load, Sheet, Status, Timeline } from '../ui.tsx'
import { H, secure, Table } from './ui.tsx'
import { AiPanel, ConsultAdmin, Stats } from './more.tsx'
import { Checklists, Reviews, Storage } from './quality.tsx'
import { Payouts } from './payouts.tsx'
import { CLASS_MARK } from '../../../shared/check.ts'
import { BODIES } from '../../../shared/showroom.ts'
import { Showrooms } from './showrooms.tsx'
import { Experts } from './experts.tsx'
import { BookingCards, Bookings, BookingSheet } from './bookings.tsx'
import { Members } from './members.tsx'
import { Performance } from './performance.tsx'
import { Visits } from './visits.tsx'
import { ThisMonth } from './summary.tsx'
import { People } from './people.tsx'
import { Terms } from './terms.tsx'
import { ModelEdit } from './model3d.tsx'

let kept = 0
function Todo() {
  const { t } = useApp()
  const q = useApi('/admin/check/todo'), s = useApi('/admin/settings'), p = useApi('/admin/check/prices')
  const links = { experts: '/check/experts?status=applied,reviewing', payments: '/check/bookings?todo=payments', refunds: '/check/bookings?todo=refunds', overdue: '/check/bookings?todo=overdue', report_late: '/check/bookings?todo=report_late', disputes: '/check/bookings?todo=disputes', reviews: '/check/reviews?status=reported', payouts: '/check/payouts', accounts: '/check/payouts', suspended_with_bookings: '/check/bookings?todo=suspended_with_bookings', consults: '/check/consults?status=todo', consults_withdrawn: '/check/consults?status=withdrawn', translations: '/check/settings', analyses: '/check/settings', ai_limit: '/check/settings' }
  const recent = useApi<Row[]>('/admin/check/bookings'), ready = !!q.data && !!recent.data, pop = useNavigationType() === 'POP'
  // 최근 예약을 보고 돌아오면 보던 자리로 간다
  useEffect(() => { if (!ready) return; if (pop && kept) scrollTo(0, kept); kept = 0 }, [ready])
  return <><H title={t('cka.todo')} /><Load q={q}>{(d) => { const has = Object.entries(links).filter(([k]) => d[k]), none = Object.entries(links).filter(([k]) => !d[k]), one = ([k, to]: [string, string]) => <Link key={k} to={to} className={d[k] ? 'has' : ''}><b>{d[k]}</b><span>{t(`cka.t_${k}`)}</span></Link>
    return <><h2>{t('an.todo_now')}</h2>{has.length ? <div className="todo">{has.map(one)}</div> : <p className="todo none">{t('an.todo_none')}</p>}{none.length > 0 && <details className="todos"><summary>{t('an.todo_rest', { n: none.length })}</summary><div className="todo">{none.map(one)}</div></details>}</> }}</Load>
    {s.data && p.data && !s.data.check_open && <div className="note warn"><b>{t('cka.closed')}</b><ul className="plain">{!s.data.check_bank && <li>{t('cka.need_bank')} <Link className="link" to="/check/settings">{t('cka.settings')}</Link></li>}{!p.data.classes.some((c: Row) => c.price) && <li>{t('cka.need_price')} <Link className="link" to="/check/prices">{t('cka.prices')}</Link></li>}<li>{t('cka.need_open')} <Link className="link" to="/check/settings">{t('cka.settings')}</Link></li></ul></div>}
    <People /><ThisMonth />
    <div className="split"><h2>{t('cka.recent')}</h2><Link className="link" to="/check/bookings">{t('ck.see_all')}</Link></div><Load q={recent} empty={<p>{t('empty.data')}</p>}>{(d: Row[]) => <BookingCards rows={d.slice(0, 8)} leave={() => { kept = scrollY }} />}</Load></>
}
function Prices() {
  const { t, L, money, date, toast } = useApp()
  const q = useApi('/admin/check/prices')
  const [all, setAll] = useState(false), [cls, setCls] = useState<Row | null>(null), [m, setM] = useState<Row | null>(null), [term, setTerm] = useState('')
  const saved = () => { setCls(null); setM(null); toast(t('ok.saved')); q.reload() }
  return <><H title={t('cka.prices')} /><Load q={q}>{(d) => <>
    <div className="panel promo"><div className="split"><h2>{t('cka.promo')}</h2><span className={'status ' + (d.promo.live ? 'ok' : 'off')}>{t(d.promo.live ? 'cka.promo_live' : 'cka.promo_off')}</span></div><p className="muted">{t(d.promo.live ? 'cka.promo_live_d' : 'cka.promo_off_d')}{d.promo.live && d.promo.until && ` ${t('ck.promo_until', { date: date(d.promo.until) })}`}</p>
      <Form key={`${d.promo.on}${d.promo.until}`} submit={t('save')} init={d.promo} fields={[{ k: 'on', label: t('cka.promo_on'), type: 'check', hint: t('cka.promo_on_hint') }, { k: 'until', label: t('cka.promo_until'), type: 'date', hint: t('cka.promo_until_hint') }]} onSubmit={async (v) => { await secure('PUT', '/admin/check/promo', { on: v.on, until: v.until || null }); saved() }} /></div>
    <h2>{t('ck.class_prices')}</h2><p className="lead">{t('cka.prices_how')}</p><Table kind="slim"><thead><tr><th>{t('cka.class')}</th><th className="n">{t('ck.regular')}</th><th className="n">{t('ck.deal')}</th><th /></tr></thead><tbody>{d.classes.map((c: Row) => <tr key={c.code}><td>{CLASS_MARK[c.code]} {L(c, 'name')}</td>{c.price ? <><td className="n">{d.promo.live ? <del className="muted">{money(c.regular_price ?? c.price)}</del> : <b>{money(c.regular_price ?? c.price)}</b>}</td><td className="n">{d.promo.live ? <b>{money(c.price)}</b> : <span className="muted">{money(c.price)}</span>}</td></> : <><td className="n"><span className="warn-text">{t('cka.no_price')}</span></td><td className="n">-</td></>}<td><button type="button" className="link" onClick={() => setCls(c)}>{t('edit')}</button></td></tr>)}</tbody></Table>
    <div className="split"><h2>{t('cka.models')}</h2><Btn kind="line" onClick={() => setM({ class: 'mid', ev: false, active: true })}>{t('add')}</Btn></div><div className="filters"><input type="search" aria-label={t('search')} placeholder={t('search')} value={term} onChange={(e) => setTerm(e.target.value)} /></div>
    <Table kind="short models"><thead><tr><th>{t('f.make')}</th><th>{t('f.model')}</th><th>{t('cka.class')}</th><th>{t('cka.ev')}</th><th>{t('f.active')}</th><th /></tr></thead><tbody>{d.models.filter((x: Row) => `${x.make} ${x.model}`.toLowerCase().includes(term.toLowerCase())).slice(0, all || term ? 999 : 40).map((x: Row) => <tr key={x.id} className={x.active ? '' : 'ended'}><td>{x.make}</td><td>{x.model}</td><td>{L(d.classes.find((c: Row) => c.code === x.class), 'name')}</td><td>{x.ev ? t('yes') : ''}</td><td>{t(x.active ? 'yes' : 'no')}</td><td><button type="button" className="link" onClick={() => setM(x)}>{t('edit')}</button></td></tr>)}</tbody></Table>{!all && !term && d.models.length > 40 && <Btn kind="line" onClick={() => setAll(true)}>{t('ck.see_all')} ({d.models.length})</Btn>}
    {cls && <Sheet title={L(cls, 'name')} onClose={() => setCls(null)}><Form submit={t('save')} init={cls} fields={[{ k: 'regular_price', label: t('ck.regular'), type: 'money', hint: t('cka.regular_hint') }, { k: 'price', label: t('ck.deal'), type: 'money', hint: t('cka.price_hint') }]} onSubmit={async (v) => { await secure('PUT', `/admin/check/classes/${cls.code}`, v); saved() }} /></Sheet>}
    {m && <Sheet title={t(m.id ? 'edit' : 'add')} onClose={() => setM(null)}><Form submit={t('save')} init={m} fields={[{ k: 'make', label: t('f.make'), req: true, half: true }, { k: 'model', label: t('f.model'), req: true, half: true }, { k: 'class', label: t('cka.class'), type: 'select', req: true, opts: d.classes.map((c: Row) => [c.code, L(c, 'name')]) }, { k: 'body', label: t('sa.body'), type: 'select', hint: t('sa.body_hint'), opts: BODIES.map((x) => [x, t(`sa.b_${x}`)]) }, { k: 'ev', label: t('cka.ev'), type: 'check' }, { k: 'active', label: t('f.active'), type: 'check' }]} onSubmit={async (v) => { await api(m.id ? 'PUT' : 'POST', '/admin/check/models' + (m.id ? `/${m.id}` : ''), v); saved() }} /></Sheet>}
  </>}</Load></>
}
function CheckSettings() {
  const part = (k: string) => ({ k: 'h_' + k, label: '', view: () => <h2 className="fpart">{t(`an.${k}`)}</h2> })
  const { t, me, toast } = useApp()
  const q = useApi('/admin/settings')
  return <><H title={t('cka.settings')} /><Load q={q}>{(d) => <div className="panel"><Form submit={t('save')} init={{ ...d, ...d.check_bank }} fields={[
    part('s_open'), { k: 'check_open', label: t('cka.open'), type: 'check', hint: t('cka.open_hint') },
    part('s_fee'), { k: 'check_commission_rate', label: t('cp.fee') + ' (%)', type: 'num', min: 0, max: 100, req: true, hint: t('cka.rate_hint') }, { k: 'check_contract_price', label: t('cka.contract_price'), type: 'money', hint: t('cka.contract_hint') }, { k: 'check_cancel_fee', label: t('cka.cancel_fee'), type: 'money', req: true, hint: t('cka.cancel_fee_hint') }, { k: 'check_travel_max', label: t('cka.travel_max'), type: 'money', req: true, hint: t('cka.travel_max_hint') },
    part('s_bank'), { k: 'bin', label: t('cka.bin'), hint: t('cka.bin_hint') }, { k: 'bank', label: t('cka.bank') }, { k: 'account', label: t('cka.account'), half: true }, { k: 'name', label: t('cka.holder'), half: true },
    part('s_pay'), { k: 'check_payout_weekday', label: t('cpo.weekday'), type: 'select', req: true, hint: t('cpo.weekday_hint'), opts: [0,1,2,3,4,5,6].map((x) => [x, t(`wd.${x}`)]) },
    part('s_report'), { k: 'check_report_hours', label: t('ckq.hours'), type: 'int', req: true, min: 1, max: 240, hint: t('ckq.hours_hint') }, { k: 'check_dispute_days', label: t('ckq.dispute_days'), type: 'int', req: true, min: 1, max: 60, half: true }, { k: 'check_call_days', label: t('ckq.call_days'), type: 'int', req: true, min: 1, max: 60, half: true },
    part('s_share'), { k: 'check_share_open', label: t('csh.on'), type: 'check', hint: t('csh.on_hint') }, { k: 'check_share_days', label: t('csh.days'), type: 'select', req: true, hint: t('csh.days_hint'), opts: [1, 7, 30].map((n) => [n, t('sh.day_n', { n })]) },
    part('s_ai'), { k: 'check_consult_open', label: t('csa.open'), type: 'check', hint: t('csa.open_hint') }, { k: 'check_ai_open', label: t('cai.open'), type: 'check', hint: t('cai.open_hint') }, { k: 'check_ai_monthly', label: t('cai.monthly'), type: 'int', req: true, min: 0, max: 100000, hint: t('cai.monthly_hint') }, { k: 'check_ai_questions', label: t('cai.questions'), type: 'int', req: true, min: 0, max: 100, hint: t('cai.questions_hint') },
  ]} onSubmit={async ({ bin, bank, account, name, ...v }) => { await secure('PUT', '/admin/settings', { ...v, check_bank: bin || bank || account || name ? { bin, bank, account, name } : null }); toast(t('ok.saved')); q.reload() }} />{me!.role !== 'super_admin' && <p className="note">{t('set.super_only')}</p>}</div>}</Load><AiPanel /><Storage /></>
}
export function CheckAdmin() {
  return <Routes><Route path="/" element={<Todo />} /><Route path="/bookings" element={<Bookings />} /><Route path="/experts" element={<Experts />} /><Route path="/payouts" element={<Payouts />} /><Route path="/reviews" element={<Reviews />} /><Route path="/checklist" element={<Checklists />} /><Route path="/prices" element={<Prices />} /><Route path="/consults" element={<ConsultAdmin />} /><Route path="/stats" element={<Stats detail={(id, close, reload) => <BookingSheet key={id} id={id} close={close} reload={reload} />} />} /><Route path="/performance" element={<Performance />} /><Route path="/members" element={<Members />} /><Route path="/visits" element={<Visits />} /><Route path="/showrooms" element={<Showrooms />} /><Route path="/showrooms/model/:id" element={<ModelEdit />} /><Route path="/terms" element={<Terms />} /><Route path="/settings" element={<CheckSettings />} /><Route path="*" element={<Navigate to="/check" replace />} /></Routes>
}
