import { Bell, LogOut } from 'lucide-react'
import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router'
import ko from '../../../shared/i18n/ko.json'
import vi from '../../../shared/i18n/vi.json'
import en from '../../../shared/i18n/en.json'
import { api, ApiError, AppProvider, isoDay, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Files, Form, ICON_NAMES, Lang, Load, Login, Notifications, Sheet, Status, Timeline, type F } from '../ui.tsx'
import { CheckAdmin } from './check.tsx'
import { Menu, MenuPage, Tabs } from './menu.tsx'
import { Join, Operators } from './operators.tsx'
import { PushCard, usePush } from '../push.tsx'
import { Elevate, H, secure, Table } from './ui.tsx'
import '../style.css'
import '../app.css'
import './admin.css'

/* ── 통계 ── */
function Bars({ data, k, fmt }: { data: Row[]; k: string; fmt: (n: number) => string }) {
  const { date, t } = useApp()
  const [on, setOn] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d[k]))
  const w = 600 / data.length
  return <figure className="chart"><div className="tip" aria-live="polite">{on != null ? <>{date(data[on].day)} <b>{fmt(data[on][k])}</b></> : <>{t('kpi.peak')} <b>{fmt(max === 1 && !data.some((d) => d[k]) ? 0 : max)}</b></>}</div>
    <svg viewBox="0 0 600 130" preserveAspectRatio="none" role="img" aria-label={t('kpi.table_below')} onMouseLeave={() => setOn(null)}><line x1="0" x2="600" y1="129" y2="129" className="axis" />{data.map((d, i) => { const h = (d[k] / max) * 120; return <g key={d.day} onMouseEnter={() => setOn(i)} onClick={() => setOn(i)}><rect x={i * w} width={w} y={0} height={130} fill="transparent" />{h > 0 && <rect x={i * w + 1} width={Math.max(1, w - 2)} y={129 - h} height={h} rx={Math.min(3, w / 4)} className={on === i ? 'mark on' : 'mark'} />}</g> })}</svg>
    <figcaption><span>{date(data[0]?.day)}</span><span>{date(data.at(-1)?.day)}</span></figcaption></figure>
}
function Dashboard() {
  const { t, money } = useApp()
  const [days, setDays] = useState(30)
  const [test, setTest] = useState(false)
  const q = useApi(`/admin/kpi?days=${days}${test ? '&test=1' : ''}`)
  return <><H title={t('an.dashboard')}><select aria-label={t('kpi.period')} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 365].map((n) => <option key={n} value={n}>{t('kpi.days', { n })}</option>)}</select><label className="check"><input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} /><span>{t('kpi.include_test')}</span></label></H>
    <Load q={q}>{(d) => { const top = d.funnel[0][1]; const a = d.attention; return <>
      <div className="todo">{([['shops', '/shops?status=applied,reviewing'], ['disputes', '/bookings?status=disputed'], ['commissions', '/commissions?status=disputed'], ['overdue_visits', '/bookings?status=confirmed'], ['missing_payments', '/bookings?status=completed'], ['inquiries', '/inquiries?status=open'], ['reviews', '/reviews?status=reported']] as const).map(([k, to]) => <Link key={k} to={to} className={a[k] ? 'has' : ''}><b>{a[k]}</b><span>{t('at.' + k)}</span></Link>)}</div>
      <div className="cols"><section><h2>{t('kpi.funnel')}</h2><p className="muted">{t('kpi.funnel_how')}</p><div className="funnel">{d.funnel.map(([k, n]: [string, number], i: number) => <div key={k}><span>{t('fn.' + k)}</span><span className="track2"><i style={{ width: `${top ? (n / top) * 100 : 0}%` }} /></span><b>{n}</b><small>{i && d.funnel[i - 1][1] ? `${Math.round((n / d.funnel[i - 1][1]) * 100)}%` : ''}</small></div>)}</div></section>
        <section><h2>{t('kpi.money')}</h2><dl className="ledgerlist"><div><dt>{t('kpi.gmv')}</dt><dd>{money(d.bookings.gmv)}</dd></div><div><dt>{t('kpi.avg')}</dt><dd>{money(d.bookings.avg_ticket)}</dd></div><div><dt>{t('kpi.accrued')}</dt><dd>{money(d.commission.accrued)}</dd></div><div className="strong"><dt>{t('kpi.collected')}</dt><dd>{money(d.commission.collected)}</dd></div><div><dt>{t('kpi.due')}</dt><dd>{money(d.commission.due)}</dd></div><div className={d.commission.overdue ? 'bad-text' : ''}><dt>{t('kpi.overdue')}</dt><dd>{money(d.commission.overdue)}</dd></div><div><dt>{t('kpi.disputed')}</dt><dd>{money(d.commission.disputed)}</dd></div></dl></section></div>
      <div className="cols"><section><h2>{t('kpi.daily_requests')}</h2><Bars data={d.daily} k="requested" fmt={(n) => String(n)} /></section><section><h2>{t('kpi.daily_gmv')}</h2><Bars data={d.daily} k="gmv" fmt={money} /></section></div>
      <details><summary>{t('kpi.table')}</summary><Table><thead><tr><th>{t('f.date')}</th><th className="n">{t('kpi.daily_requests')}</th><th className="n">{t('kpi.daily_gmv')}</th></tr></thead><tbody>{d.daily.map((r: Row) => <tr key={r.day}><td>{r.day}</td><td className="n">{r.requested}</td><td className="n">{money(r.gmv)}</td></tr>)}</tbody></Table></details>
      <h2>{t('kpi.rates')}</h2><Table><thead><tr><th>{t('kpi.metric')}</th><th className="n">%</th><th className="n">{t('kpi.numerator')}</th><th className="n">{t('kpi.denominator')}</th><th>{t('kpi.definition')}</th></tr></thead><tbody>{Object.entries(d.rates as Record<string, Row>).map(([k, r]) => <tr key={k}><td><b>{t('rt.' + k)}</b></td><td className="n"><b>{r.pct == null ? '-' : r.pct + '%'}</b></td><td className="n">{k === 'collection' ? money(r.n) : r.n}</td><td className="n">{k === 'collection' ? money(r.d) : r.d}</td><td className="muted">{t('rd.' + k)}</td></tr>)}</tbody></Table>
      <dl className="figures"><div><dt>{t('kpi.users')}</dt><dd>{d.users.total}</dd><small>+{d.users.new}</small></div><div><dt>DAU / MAU</dt><dd>{d.users.dau} / {d.users.mau}</dd></div><div><dt>{t('kpi.vehicles')}</dt><dd>{d.vehicles}</dd></div><div><dt>{t('kpi.shops')}</dt><dd>{d.shops.active} / {d.shops.total}</dd></div><div><dt>{t('kpi.requests')}</dt><dd>{d.requests.requests}</dd></div><div><dt>{t('kpi.bidders')}</dt><dd>{d.avg_bidders ?? '-'}</dd></div><div><dt>{t('kpi.first_bid')}</dt><dd>{d.requests.first_bid_min == null ? '-' : t('minutes', { n: d.requests.first_bid_min })}</dd></div></dl>
      <div className="cols"><section><h2>{t('kpi.top_shops')}</h2>{d.shops_top.length ? <table className="ledger"><tbody>{d.shops_top.map((s: Row) => <tr key={s.name}><th>{s.name}<small>{t('kpi.done_of', { n: s.closed, d: s.total })}</small></th><td>{money(s.sales)}</td></tr>)}</tbody></table> : <p className="state">{t('empty.data')}</p>}</section><section><h2>{t('kpi.sources')}</h2>{d.sources.length ? <table className="ledger"><tbody>{d.sources.map((s: Row) => <tr key={s.source}><th>{s.source}</th><td>{s.n}</td></tr>)}</tbody></table> : <p className="state">{t('empty.data')}</p>}</section></div>
    </> }}</Load></>
}

/* ── 목록 ── */
const LIST: Record<string, { title: string; cols: string[]; status?: [string, string[]]; Detail?: (p: { id: string; row: Row; close: () => void; reload: () => void }) => React.ReactNode }> = {
  shops: { title: 'an.shops', cols: ['name', 'region', 'status', 'trades', 'sales', 'unpaid', 'created_at'], status: ['ss', ['applied', 'reviewing', 'needs_info', 'approved', 'rejected', 'suspended']], Detail: ShopDetail },
  users: { title: 'an.users', cols: ['name', 'phone', 'email', 'role', 'status', 'vehicles', 'trades', 'created_at', 'last_active_at'], status: ['us', ['active', 'blocked', 'deleted']], Detail: UserDetail },
  bookings: { title: 'an.bookings', cols: ['code', 'title', 'customer', 'shop', 'status', 'risk', 'slot_start', 'price_approved', 'price_final'], status: ['st', ['requested', 'confirmed', 'checked_in', 'inspecting', 'awaiting_approval', 'in_repair', 'completed', 'paid', 'closed', 'cancelled', 'no_show', 'disputed']], Detail: BookingDetail },
  requests: { title: 'an.requests', cols: ['code', 'items', 'customer', 'region', 'status', 'bids', 'lowest', 'created_at', 'closes_at'], status: ['qs', ['open', 'selected', 'expired', 'cancelled']], Detail: RequestDetail },
  commissions: { title: 'an.commissions', cols: ['code', 'shop', 'price_final', 'rate', 'amount', 'status', 'due_date', 'dispute_note'], status: ['cm', ['due', 'paid', 'disputed', 'waived']], Detail: CommissionDetail },
  reviews: { title: 'reviews', cols: ['code', 'shop', 'overall', 'body', 'status', 'report_reason', 'created_at'], status: ['rs', ['visible', 'reported', 'hidden']], Detail: ReviewDetail },
  inquiries: { title: 'an.inquiries', cols: ['customer', 'ref_code', 'body', 'status', 'created_at'], status: ['iq', ['open', 'answered']], Detail: InquiryDetail },
  audit: { title: 'an.audit', cols: ['at', 'actor', 'action', 'target', 'detail', 'ip'] },
}
const MONEY = ['sales', 'unpaid', 'price_approved', 'price_final', 'lowest', 'amount', 'min_amount']
const NUM = [...MONEY, 'trades', 'vehicles', 'bids', 'overall', 'rate']
function Cell({ k, r, ns }: { k: string; r: Row; ns?: string }) {
  const { t, L, money, date } = useApp()
  const v = r[k]
  if (k === 'title') return <>{L(r, 'title')}</>
  if (k === 'status') return <Status s={v} ns={ns} />
  if (k === 'risk') return v ? <span className="status bad">{t('risk.' + v)}</span> : null
  if (k === 'role') return <>{t('role.' + v)}</>
  if (MONEY.includes(k)) return <>{money(v)}</>
  if (k === 'rate') return <>{v}%</>
  if (/(_at|^at|_start|_date)$/.test(k)) return <>{date(v, { time: k !== 'due_date' })}</>
  if (k === 'detail') return <code>{JSON.stringify(v).slice(0, 160)}</code>
  return <span className="cut">{v}</span>
}
function ListView({ name }: { name: string }) {
  const { t } = useApp()
  const c = LIST[name]
  const [sp, setSp] = useSearchParams()
  const [term, setTerm] = useState(sp.get('q') ?? '')
  const s = new URLSearchParams({ q: sp.get('q') ?? '', status: sp.get('status') ?? '' })
  const q = useApi<Row[]>(`/admin/list/${name}?${s}`)
  const [row, setRow] = useState<Row | null>(null)
  const put = (k: string, v: string) => setSp((o) => { const n = new URLSearchParams(o); v ? n.set(k, v) : n.delete(k); return n })
  const st = sp.get('status') ?? ''
  return <><H title={t(c.title)}><a className="btn line" href={`/api/admin/list/${name}?${s}&format=csv`} download>{t('csv')}</a></H>
    <form className="filters" onSubmit={(e) => { e.preventDefault(); put('q', term) }}><input type="search" placeholder={t('search')} aria-label={t('search')} value={term} onChange={(e) => setTerm(e.target.value)} />{c.status && <select aria-label={t('f.status')} value={st} onChange={(e) => put('status', e.target.value)}><option value="">{t('all')}</option>{st.includes(',') && <option value={st}>{st.split(',').map((x) => t(`${c.status![0]}.${x}`)).join(' + ')}</option>}{c.status[1].map((x) => <option key={x} value={x}>{t(`${c.status![0]}.${x}`)}</option>)}</select>}<Btn type="submit" kind="line">{t('search')}</Btn></form>
    <Load q={q} empty={<p>{t('empty.data')}</p>}>{(d) => <><Table><thead><tr>{c.cols.map((k) => <th key={k} className={NUM.includes(k) ? 'n' : ''}>{t('c.' + k)}</th>)}{c.Detail && <th />}</tr></thead><tbody>{d.map((r: Row) => <tr key={r.id}>{c.cols.map((k) => <td key={k} className={NUM.includes(k) ? 'n' : ''}><Cell k={k} r={r} ns={c.status?.[0]} />{k === c.cols[0] && r.is_test && <small className="muted"> {t('test')}</small>}</td>)}{c.Detail && <td><button type="button" className="link" onClick={() => setRow(r)}>{t('open_detail')}</button></td>}</tr>)}</tbody></Table>{d.length === 300 && <p className="muted">{t('list.limit')}</p>}</>}</Load>
    {row && c.Detail && <c.Detail id={row.id} row={row} close={() => setRow(null)} reload={q.reload} />}</>
}
type DP = { id: string; row: Row; close: () => void; reload: () => void }
const useSave = ({ close, reload }: DP) => { const { t, toast } = useApp(); return async (p: Promise<unknown>) => { await p; toast(t('ok.saved')); close(); reload() } }
function ShopDetail(p: DP) {
  const { t, L, boot, date, money } = useApp()
  const q = useApi(`/admin/shops/${p.id}`)
  const save = useSave(p)
  const { busy, run } = useAction()
  const flag = (k: string, v: boolean) => run(() => api('POST', `/admin/shops/${p.id}`, { [k]: v }), t('ok.saved')).then(() => { q.reload(); p.reload() })
  return <Sheet title={p.row.name} onClose={p.close}><Load q={q}>{({ shop: s, docs, photos, products, history }) => <>
    <Status s={s.status} ns="ss" /><dl className="info">{([['f.biz_no', s.biz_no], ['f.representative', s.representative], ['f.contact_name', s.contact_name], ['f.phone', s.phone], ['f.email', s.email], ['f.address', s.address], ['f.region', L(boot.regions.find((r: Row) => r.id === s.region_id), 'name')], ['f.equipment', s.equipment], ['f.mechanics', s.mechanics], ['f.bank_info', s.bank_info], ['c.created_at', date(s.created_at, { time: true })]] as const).filter((x) => x[1]).map(([k, v]) => <div key={k} className="pair"><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl>
    <h3>{t('shop.docs')}</h3>{docs.length ? <Files list={docs} /> : <p className="muted">{t('none')}</p>}<h3>{t('shop.photos')}</h3>{photos.length ? <Files list={photos} /> : <p className="muted">{t('none')}</p>}
    <div className="flags">{(['verified', 'recommended', 'restricted'] as const).map((k) => <label key={k} className="check"><input type="checkbox" disabled={busy} checked={s[k]} onChange={(e) => flag(k, e.target.checked)} /><span>{t('flag.' + k)}<small>{t('flag.' + k + '_how')}</small></span></label>)}</div>
    <h3>{t('shop.review')}</h3><Form submit={t('save')} init={{ status: s.status === 'approved' ? '' : 'approved' }} fields={[{ k: 'status', label: t('f.status'), type: 'select', req: true, opts: ['reviewing', 'approved', 'needs_info', 'rejected', 'suspended'].filter((x) => x !== s.status).map((x) => [x, t('ss.' + x)]) }, { k: 'note', label: t('shop.note'), type: 'area', hint: t('shop.note_hint') }]} onSubmit={(v) => save(api('POST', `/admin/shops/${p.id}`, v))} />
    <h3>{t('pn.products')} {products.length}</h3><ul className="plain">{products.map((x: Row) => <li key={x.id}>{L(x, 'name')} {money(x.price)}</li>)}</ul>
    <h3>{t('history')}</h3><ul className="plain">{history.map((h: Row, i: number) => <li key={i}>{date(h.at, { time: true })} {h.actor}: {h.detail.after?.status ? t('ss.' + h.detail.after.status) : JSON.stringify(h.detail.after ?? h.detail)} {h.detail.after?.note}</li>)}</ul></>}</Load></Sheet>
}
function UserDetail(p: DP) {
  const { t, me } = useApp()
  const save = useSave(p)
  const roles = me!.role === 'super_admin' && ['customer', 'inspector'].includes(p.row.role)
  return <Sheet title={p.row.name} onClose={p.close}><p>{p.row.phone} {p.row.email}</p>{p.row.status === 'deleted' ? <p className="muted">{t('us.deleted')}</p> : <Form submit={t('save')} init={{ status: p.row.status === 'blocked' ? 'blocked' : 'active', role: p.row.role }} fields={[{ k: 'status', label: t('f.status'), type: 'select', req: true, opts: ['active', 'blocked'].map((x) => [x, t('us.' + x)]) }, ...(roles ? [{ k: 'role', label: t('c.role'), type: 'select' as const, req: true, opts: ['customer', 'inspector'].map((x) => [x, t('role.' + x)] as [string, string]) }] : []), { k: 'reason', label: t('f.reason'), req: true }]} onSubmit={(v) => save(secure('POST', `/admin/users/${p.id}`, { ...v, role: roles && v.role !== p.row.role ? v.role : undefined }))} />}</Sheet>
}
function BookingDetail(p: DP) {
  const { t, L, money, date } = useApp()
  const q = useApi(`/admin/bookings/${p.id}`)
  const save = useSave(p)
  return <Sheet title={p.row.code} onClose={p.close}><Load q={q}>{({ booking: b, events, extras, receipts, commission }) => <><Status s={b.status} /><p><b>{L(b, 'title')}</b> {date(b.slot_start, { time: true })}</p><p>{b.customer} {b.customer_phone}<br />{b.shop} {b.shop_phone}<br />{b.plate}</p>{b.dispute_reason && <blockquote><b>{t('st.disputed')}</b> ({t('st.' + b.dispute_from)})<br />{b.dispute_reason}</blockquote>}
    <table className="ledger"><tbody><tr><th>{t('price.initial')}</th><td>{money(b.price_initial)}</td></tr>{extras.map((e: Row) => <tr key={e.id} className={e.status === 'rejected' ? 'struck' : ''}><th>{e.description}<small>{t('extra.' + e.status)}</small></th><td>+{money(e.parts + e.labor)}</td></tr>)}<tr><th>{t('price.approved')}</th><td>{money(b.price_approved)}</td></tr><tr className="sum"><th>{t('price.final')}</th><td>{money(b.price_final)}</td></tr>{commission && <tr><th>{t('commission')} {commission.rate}%<small>{t('cm.' + commission.status)}</small></th><td>{money(commission.amount)}</td></tr>}</tbody></table><Files list={receipts} />
    {['disputed', 'paid'].includes(b.status) && <><h3>{t('resolve.title')}</h3><Form submit={t('save')} init={{ to: 'closed', amount: b.price_final ?? '', method: b.payment_method ?? 'cash' }} fields={[{ k: 'to', label: t('resolve.to'), type: 'select', req: true, opts: [['closed', t('resolve.closed')], ...(b.status === 'disputed' ? [['cancelled', t('resolve.cancelled')] as [string, string]] : [])] }, { k: 'amount', label: t('price.final'), type: 'money', req: true, half: true, show: (v) => v.to === 'closed' }, { k: 'method', label: t('pa.method'), type: 'select', req: true, half: true, show: (v) => v.to === 'closed', opts: ['cash', 'transfer', 'card'].map((x) => [x, t('pay.' + x)]) }, { k: 'note', label: t('f.reason'), type: 'area', req: true }]} onSubmit={(v) => save(secure('POST', `/admin/bookings/${p.id}/resolve`, v))} /></>}
    <h3>{t('history')}</h3><Timeline events={events} /></>}</Load></Sheet>
}
function RequestDetail(p: DP) {
  const { t, money, date } = useApp()
  const q = useApi(`/admin/requests/${p.id}`)
  return <Sheet title={p.row.code} onClose={p.close}><Load q={q}>{({ request: r, files, bids }) => <><h3>{r.items}</h3><p>{r.symptom}</p><p className="muted">{r.customer}, {r.vehicle.make} {r.vehicle.model} {r.vehicle.year}</p><Files list={files} /><table className="ledger"><tbody>{bids.map((b: Row) => <tr key={b.id}><th>{b.shop}<small>{t('bs.' + b.status)}, {date(b.created_at, { time: true })}, {t('bid.revisions', { n: b.revisions })}</small></th><td>{money(b.total)}</td></tr>)}</tbody></table>{!bids.length && <p className="state">{t('quote.no_bids')}</p>}</>}</Load></Sheet>
}
function CommissionDetail(p: DP) {
  const { t, money } = useApp()
  const save = useSave(p)
  const acts = ['due', 'disputed'].includes(p.row.status) ? ['paid', 'adjust', 'waive', ...(p.row.status === 'disputed' ? ['reopen'] : [])] : ['reopen']
  return <Sheet title={`${p.row.code}, ${p.row.shop}`} onClose={p.close}><Status s={p.row.status} ns="cm" /><table className="ledger"><tbody><tr><th>{t('settle.base')}</th><td>{money(p.row.base)}</td></tr><tr className="sum"><th>{t('commission')} {p.row.rate}%</th><td>{money(p.row.amount)}</td></tr></tbody></table>{p.row.dispute_note && <blockquote>{p.row.dispute_note}</blockquote>}{p.row.admin_note && <p className="muted">{p.row.admin_note}</p>}
    <Form submit={t('save')} fields={[{ k: 'action', label: t('ca.title'), type: 'select', req: true, opts: acts.map((x) => [x, t('ca.' + x)]) }, { k: 'amount', label: t('ca.amount'), type: 'money', req: true, show: (v) => v.action === 'adjust' }, { k: 'note', label: t('ca.note'), type: 'area', hint: t('ca.note_hint') }]} onSubmit={(v) => save(secure('POST', `/admin/commissions/${p.id}`, v))} /></Sheet>
}
function ReviewDetail(p: DP) {
  const { t } = useApp()
  const save = useSave(p)
  const to = p.row.status === 'hidden' ? ['visible'] : p.row.status === 'reported' ? ['visible', 'hidden'] : ['hidden']
  return <Sheet title={p.row.shop} onClose={p.close}><p>{p.row.body}</p>{p.row.report_reason && <blockquote>{p.row.report_reason}</blockquote>}<Form submit={t('save')} fields={[{ k: 'status', label: t('f.status'), type: 'select', req: true, opts: to.map((x) => [x, t('rs.' + x)]) }, { k: 'note', label: t('f.reason') }]} onSubmit={(v) => save(api('POST', `/admin/reviews/${p.id}`, v))} /></Sheet>
}
function InquiryDetail(p: DP) {
  const { t } = useApp()
  const save = useSave(p)
  return <Sheet title={p.row.ref_code ?? t('an.inquiries')} onClose={p.close}><p><b>{p.row.customer}</b></p><p className="pre">{p.row.body}</p><Form submit={t('support.reply')} init={{ reply: p.row.reply }} fields={[{ k: 'reply', label: t('support.reply'), type: 'area', req: true }]} onSubmit={(v) => save(api('POST', `/admin/inquiries/${p.id}`, v))} /></Sheet>
}

/* ── 수수료 정책 ── */
function Policies() {
  const { t, L, boot, money, date, me, toast } = useApp()
  const q = useApi<Row[]>('/admin/list/policies')
  const shops = useApi<Row[]>('/admin/list/shops?status=approved')
  const [add, setAdd] = useState(false)
  const { run } = useAction()
  const sup = me!.role === 'super_admin'
  return <><H title={t('an.policies')}>{sup && <Btn onClick={() => setAdd(true)}>{t('po.add')}</Btn>}</H><p className="lead">{t('po.how')}</p><Load q={q}>{(d) => <Table><thead><tr>{['po.scope', 'c.min_amount', 'c.rate', 'f.notes', 'po.from', 'po.to'].map((k) => <th key={k} className={k === 'c.min_amount' || k === 'c.rate' ? 'n' : ''}>{t(k)}</th>)}<th /></tr></thead><tbody>{d.map((p: Row) => <tr key={p.id} className={p.ended_at ? 'ended' : ''}><td>{[p.shop, L(p, 'category')].filter(Boolean).join(', ') || t('po.default')}</td><td className="n">{money(p.min_amount)}</td><td className="n"><b>{p.rate}%</b></td><td>{p.note}</td><td>{date(p.created_at, { time: true })}</td><td>{p.ended_at ? date(p.ended_at, { time: true }) : t('po.live')}</td><td>{sup && !p.ended_at && (p.shop || p.category_ko || p.min_amount > 0) && <button type="button" data-ask className="link" onClick={() => run(() => secure('DELETE', `/admin/policies/${p.id}`), t('ok.saved')).then(q.reload)}>{t('po.end')}</button>}</td></tr>)}</tbody></Table>}</Load>
    {add && <Sheet title={t('po.add')} onClose={() => setAdd(false)}><p>{t('po.add_how')}</p><Form submit={t('save')} init={{ min_amount: 0 }} fields={[{ k: 'category_id', label: t('f.category'), type: 'select', opts: boot.categories.map((c: Row) => [c.id, L(c, 'name')]) }, { k: 'shop_id', label: t('c.shop'), type: 'select', opts: (shops.data ?? []).map((s) => [s.id, s.name]) }, { k: 'min_amount', label: t('c.min_amount'), type: 'money', req: true, half: true }, { k: 'rate', label: t('c.rate') + ' (%)', type: 'num', min: 0, max: 100, req: true, half: true }, { k: 'note', label: t('f.notes') }]} onSubmit={async (v) => { await secure('POST', '/admin/policies', v); setAdd(false); toast(t('ok.saved')); q.reload() }} /></Sheet>}</>
}

/* ── 콘텐츠 ── */
function useContent(kind: string): { title: string; cols: string[]; fields: F[]; init: Row } {
  const { t } = useApp()
  const two = (k: string, type?: F['type'], req = true): F[] => [{ k: k + '_vi', label: t(`f.${k}`) + ' (VI)', type, req }, { k: k + '_ko', label: t(`f.${k}`) + ' (KO)', type, req }]
  const tail: F[] = [{ k: 'sort', label: t('f.sort'), type: 'int', req: true, half: true }, { k: 'active', label: t('f.active'), type: 'check' }]
  return ({
    categories: { title: 'an.categories', cols: ['sort', 'name_vi', 'name_ko', 'mode', 'active'], init: { mode: 'instant', icon: 'wrench', sort: 20, active: true }, fields: [{ k: 'slug', label: t('f.slug'), req: true, hint: 'a-z, 0-9' }, ...two('name'), { k: 'icon', label: t('f.icon'), type: 'select', req: true, half: true, opts: ICON_NAMES.map((x) => [x, x]) }, { k: 'mode', label: t('f.mode'), type: 'select', req: true, half: true, opts: [['instant', t('mode.instant')], ['quote', t('mode.quote')]] }, { k: 'interval_km', label: t('f.interval_km'), type: 'int', half: true }, { k: 'interval_months', label: t('f.interval_months'), type: 'int', half: true }, ...tail] },
    banners: { title: 'an.banners', cols: ['sort', 'title_vi', 'title_ko', 'position', 'sponsored', 'starts_at', 'ends_at', 'active'], init: { link: '/gara', position: 'top', starts_at: isoDay(), sort: 1, active: true }, fields: [...two('title'), ...two('body', 'text', false), { k: 'photo', label: t('f.photo'), type: 'photo', kind: 'banner' }, { k: 'link', label: t('f.link'), req: true, hint: '/gara?category=1' }, { k: 'position', label: t('f.position'), type: 'select', req: true, half: true, opts: [['top', t('pos.top')], ['middle', t('pos.middle')]] }, { k: 'starts_at', label: t('f.starts_at'), type: 'date', req: true, half: true }, { k: 'ends_at', label: t('f.ends_at'), type: 'date', half: true }, { k: 'sponsored', label: t('f.sponsored'), type: 'check', hint: t('sponsored_hint') }, ...tail] },
    notices: { title: 'notices', cols: ['title_vi', 'title_ko', 'created_at', 'active'], init: { active: true }, fields: [...two('title'), ...two('body', 'area'), tail[1]] },
    regions: { title: 'an.regions', cols: ['sort', 'name_vi', 'name_ko', 'country', 'active'], init: { country: 'VN', city: 'HCM', sort: 20, active: true, services: ['care', 'check'] }, fields: [...two('name'), { k: 'services', label: t('f.services'), type: 'multi', req: true, opts: [['care', 'MOBIRO Care'], ['check', 'MOBIRO CHECK']] }, { k: 'country', label: t('f.country'), type: 'select', req: true, half: true, opts: [['VN', 'Việt Nam'], ['KR', '한국']] }, { k: 'city', label: t('f.city'), req: true, half: true }, { k: 'lat', label: t('f.lat'), type: 'num', req: true, half: true }, { k: 'lng', label: t('f.lng'), type: 'num', req: true, half: true }, ...tail] },
  } as Row)[kind]
}
function Content({ kind }: { kind: string }) {
  const { t, date, toast } = useApp()
  const c = useContent(kind)
  const q = useApi<Row[]>(`/admin/content/${kind}`)
  const [edit, setEdit] = useState<Row | null>(null)
  const { run } = useAction()
  const show = (k: string, v: any) => typeof v === 'boolean' ? t(v ? 'yes' : 'no') : k === 'mode' ? t('mode.' + v) : k === 'position' ? t('pos.' + v) : /_at$/.test(k) ? date(v) : v
  return <><H title={t(c.title)}><Btn onClick={() => setEdit(c.init)}>{t('add')}</Btn></H><Load q={q} empty={<p>{t('empty.data')}</p>}>{(d) => <Table><thead><tr>{c.cols.map((k) => <th key={k}>{t('f.' + k)}</th>)}<th /></tr></thead><tbody>{d.map((r: Row) => <tr key={r.id} className={r.active ? '' : 'ended'}>{c.cols.map((k) => <td key={k}>{show(k, r[k])}</td>)}<td><button type="button" className="link" onClick={() => setEdit(r)}>{t('edit')}</button></td></tr>)}</tbody></Table>}</Load>
    {edit && <Sheet title={t(edit.id ? 'edit' : 'add')} onClose={() => setEdit(null)}><Form submit={t('save')} init={edit} fields={c.fields} onSubmit={async (v) => { await api(edit.id ? 'PUT' : 'POST', `/admin/content/${kind}${edit.id ? '/' + edit.id : ''}`, v); setEdit(null); toast(t('ok.saved')); q.reload() }} />{edit.id && kind !== 'regions' && <button type="button" className="link bad-text" onClick={() => confirm(t('delete_ask')) && run(() => api('DELETE', `/admin/content/${kind}/${edit.id}`), t('ok.saved')).then(() => { setEdit(null); q.reload() })}>{t('delete')}</button>}</Sheet>}</>
}
function Translations() {
  const { t, boot, toast } = useApp()
  const [term, setTerm] = useState('')
  const over = useRef(new Map<string, string>(boot.translations.map((x: Row) => [`${x.lang}:${x.key}`, x.value])))
  const base: Record<string, Record<string, string>> = { vi, en, ko }
  const keys = Object.keys(ko).filter((k) => !/^(ck\.legal_\w+_body|consent\.s_\w+)$/.test(k)).filter((k) => !term || [k, (ko as Row)[k], (vi as Row)[k], (en as Row)[k] ?? ''].some((x) => x.toLowerCase().includes(term.toLowerCase()))).slice(0, 60)
  const save = (key: string, lang: string, value: string) => { const id = `${lang}:${key}`; const v = value === base[lang][key] ? '' : value; if (v === (over.current.get(id) ?? '')) return; api('PUT', '/admin/translations', { key, lang, value: v }).then(() => { over.current.set(id, v); toast(t('ok.saved')) }, (e) => toast(t('err.' + e.code), true)) }
  return <><H title={t('an.translations')} /><p className="lead">{t('tr.how')}</p><div className="filters"><input type="search" aria-label={t('search')} placeholder={t('search')} value={term} onChange={(e) => setTerm(e.target.value)} /></div><Table kind="tr"><thead><tr><th>Key</th><th>Tiếng Việt</th><th>English</th><th>한국어</th></tr></thead><tbody>{keys.map((k) => <tr key={k}><td><code>{k}</code></td>{['vi', 'en', 'ko'].map((l) => <td key={l}>{base[l][k] != null && <textarea rows={2} aria-label={`${k} ${l}`} defaultValue={over.current.get(`${l}:${k}`) || base[l][k]} onBlur={(e) => save(k, l, e.target.value)} />}</td>)}</tr>)}</tbody></Table></>
}
function SettingsView() {
  const { t, me, toast } = useApp()
  const q = useApi('/admin/settings')
  return <><H title={t('an.settings')} /><Load q={q}>{(d) => <div className="panel"><Form submit={t('save')} init={d} fields={[...['bid_window_minutes', 'bid_radius_km', 'commission_due_days', 'auto_close_hours', 'overdue_visit_hours', 'commission_tax_percent'].map((k): F => ({ k, label: t('set.' + k), hint: t('set.' + k + '_how'), type: 'num', req: true, half: true })), { k: 'commission_on_discount', label: t('set.commission_on_discount'), type: 'check', hint: t('set.commission_on_discount_how') }]} onSubmit={async (v) => { await secure('PUT', '/admin/settings', v); toast(t('ok.saved')) }} />{me!.role !== 'super_admin' && <p className="note">{t('set.super_only')}</p>}</div>}</Load></>
}

/** 새 전문가 심사 신청과 예약 요청 */
function Alerts() {
  const { t, refresh } = useApp(), q = useApi<Row[]>('/notifications')
  useEffect(() => { if (q.data?.some((n) => !n.read_at)) api('POST', '/notifications/read').then(refresh).catch(() => {}) }, [q.data, refresh])
  return <><H title={t('notifications')} /><p className="lead">{t('an.alerts_how')}</p><PushCard app="admin" /><Load q={q} empty={<p>{t('empty.notifications')}</p>}>{(d: Row[]) => <div className="alist">{d.map((n) => n.link.startsWith('/admin/') ? <Link key={n.id} to={n.link.slice(6)}><Notifications items={[n]} /></Link> : <div key={n.id}><Notifications items={[n]} /></div>)}</div>}</Load></>
}
/** 화면을 켜 둔 동안 1분마다 새 알림을 센다 */
function AlertBell() {
  const { t, unread, refresh } = useApp()
  useEffect(() => { const id = setInterval(() => document.visibilityState === 'visible' && refresh().catch(() => {}), 60_000); return () => clearInterval(id) }, [refresh])
  return <Link to="/alerts" className="abell" aria-label={t('notifications') + (unread ? ` ${unread}` : '')}><Bell size={22} aria-hidden />{unread > 0 && <em className="acount">{unread > 9 ? '9+' : unread}</em>}</Link>
}
function Shell() {
  const { t, lang, me, boot, refresh } = useApp()
  usePush('admin')
  const { run } = useAction()
  const loc = useLocation()
  useEffect(() => { scrollTo(0, 0); }, [loc.pathname])
  const out = <button type="button" onClick={() => run(async () => { await api('POST', '/auth/logout'); await refresh() })}><LogOut size={20} aria-hidden /><span>{t('logout')}</span></button>
  const [params, setParams] = useSearchParams(), key = params.get('setup')
  const setup = useApi<{ open: boolean }>(key ? '/auth/admin/setup?key=' + encodeURIComponent(key) : null)
  if (key && setup.data?.open) return <div className="gate"><header><span className="logo">MOBIRO<span>Admin</span></span><Lang /></header><div className="panel narrow"><h1>{t('setup.title')}</h1><p>{t('setup.lead')}</p>
    <Form submit={t('setup.do')} fields={[{ k: 'name', label: t('f.name'), req: true, auto: 'name' }, { k: 'email', label: t('f.email'), type: 'email', req: true, auto: 'username' }, { k: 'password', label: t('f.password'), type: 'password', req: true, auto: 'new-password', hint: t('setup.pw_hint') }, { k: 'again', label: t('setup.again'), type: 'password', req: true, auto: 'new-password' }]}
      onSubmit={async ({ again, ...v }) => {
        if (v.password.length < 12) throw new ApiError('password_short', ['password'])
        if (v.password !== again) throw new ApiError('password_mismatch', ['again'])
        await api('POST', '/auth/admin/setup', { ...v, key, lang }); await refresh(); setParams({}, { replace: true })
      }} /></div></div>
  const invited = params.get('invite')
  if (invited) return <Join k={invited} done={() => setParams({}, { replace: true })} />
  const closed = key && setup.data && <p className="note warn">{t('err.setup_closed')}</p>
  if (!me || !['admin', 'super_admin'].includes(me.role)) return <div className="gate"><header><span className="logo">MOBIRO<span>Admin</span></span><Lang /></header><div className="panel narrow"><h1>{t('admin.login')}</h1>{closed}{me ? <><p>{t('err.forbidden')}</p><nav className="inline">{out}</nav></> : <Login emailOnly />}</div></div>
  return <div className="desk adm"><aside><div className="atop"><span className="logo">MOBIRO<span>Admin</span></span><AlertBell /></div><Menu /><div className="side"><Lang short />{out}</div></aside><main><Routes><Route path="/" element={<Dashboard />} />{Object.keys(LIST).map((k) => <Route key={k} path={'/' + k} element={<ListView key={k} name={k} />} />)}<Route path="/check/*" element={<CheckAdmin />} /><Route path="/alerts" element={<Alerts />} /><Route path="/policies" element={<Policies />} />{['banners', 'notices', 'categories', 'regions'].map((k) => <Route key={k} path={'/' + k} element={<Content key={k} kind={k} />} />)}<Route path="/translations" element={<Translations />} /><Route path="/settings" element={<SettingsView />} />{me.role === 'super_admin' && <Route path="/operators" element={<Operators />} />}<Route path="/menu" element={<MenuPage out={out} />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></main><Tabs /><Elevate /></div>
}
createRoot(document.getElementById('root')!).render(<StrictMode><AppProvider><BrowserRouter basename="/admin"><Shell /></BrowserRouter></AppProvider></StrictMode>)
