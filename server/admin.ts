import { isTermsKey } from './check/terms.ts'
import { LANGS } from '../shared/lang.ts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { day, idOf, money, need, needElevated, sendCsv, text } from './http.ts'
import { lockBooking, move } from './bookings.ts'
import { audit, csv, fail, must, notify, notifyShop, one, pool, q, settings, tx, type Row } from './core.ts'
import { attach, filesOf } from './files.ts'
import { SHARE_DAYS } from './check/share.ts'

const A = ['admin', 'super_admin']
const filters = z.object({ q: z.string().max(80).default(''), status: z.string().max(200).default(''), format: z.string().optional() })
const like = (s: string) => (s ? `%${s.replace(/[%_\\]/g, '\\$&')}%` : null)

// 목록 화면과 CSV가 같은 쿼리를 쓴다. $1=검색어, $2=상태
const LISTS: Record<string, string> = {
  users: `SELECT u.id,u.name,u.phone,u.email,u.role,u.lang,u.country,u.source,u.created_at,u.last_active_at,(SELECT count(*) FROM vehicles v WHERE v.user_id=u.id AND v.deleted_at IS NULL) AS vehicles,(SELECT count(*) FROM bookings b WHERE b.user_id=u.id AND b.status='closed') AS trades,
     CASE WHEN u.status='active' AND u.last_active_at<now()-interval '365 days' THEN 'dormant' ELSE u.status END AS status,u.is_test FROM users u WHERE ($1::text IS NULL OR u.name ILIKE $1 OR u.phone ILIKE $1 OR u.email ILIKE $1) AND ($2='' OR u.status=ANY(string_to_array($2,',')) OR u.role=ANY(string_to_array($2,','))) ORDER BY u.created_at DESC`,
  shops: `SELECT s.id,s.name,s.representative,s.phone,g.name_vi AS region,s.status,s.verified,s.recommended,s.restricted,(SELECT count(*) FROM bookings b WHERE b.shop_id=s.id AND b.status='closed') AS trades,(SELECT COALESCE(sum(price_final),0) FROM bookings b WHERE b.shop_id=s.id AND b.status='closed') AS sales,
     (SELECT COALESCE(sum(amount),0) FROM commissions c WHERE c.shop_id=s.id AND c.status='due') AS unpaid,s.created_at,s.is_test FROM shops s JOIN regions g ON g.id=s.region_id WHERE ($1::text IS NULL OR s.name ILIKE $1 OR s.phone ILIKE $1 OR s.biz_no ILIKE $1) AND ($2='' OR s.status=ANY(string_to_array($2,','))) ORDER BY s.created_at DESC`,
  bookings: `SELECT b.id,b.code,b.kind,b.title_ko,b.title_vi,u.name AS customer,s.name AS shop,b.status,b.slot_start,b.price_initial,b.price_approved,b.price_final,b.payment_method,b.created_at,b.closed_at,
     CASE WHEN b.status='requested' AND b.created_at<now()-interval '2 hours' THEN 'unanswered' WHEN b.status='confirmed' AND b.slot_start<now()-interval '3 hours' THEN 'visit_overdue' WHEN b.status IN ('checked_in','inspecting','awaiting_approval','in_repair') AND b.checked_in_at<now()-interval '3 days' THEN 'repair_long' WHEN b.status='completed' AND b.completed_at<now()-interval '1 day' THEN 'payment_missing' END AS risk,b.is_test
     FROM bookings b JOIN users u ON u.id=b.user_id JOIN shops s ON s.id=b.shop_id WHERE ($1::text IS NULL OR b.code ILIKE $1 OR s.name ILIKE $1 OR u.name ILIKE $1) AND ($2='' OR b.status=ANY(string_to_array($2,','))) ORDER BY b.created_at DESC`,
  requests: `SELECT r.id,r.code,r.items,u.name AS customer,g.name_vi AS region,CASE WHEN r.status='open' AND r.closes_at<now() THEN 'closed_waiting' ELSE r.status END AS status,(SELECT count(*) FROM bids b WHERE b.request_id=r.id) AS bids,(SELECT min(total) FROM bids b WHERE b.request_id=r.id) AS lowest,r.created_at,r.closes_at,r.is_test
     FROM quote_requests r JOIN users u ON u.id=r.user_id JOIN regions g ON g.id=r.region_id WHERE ($1::text IS NULL OR r.code ILIKE $1 OR r.items ILIKE $1) AND ($2='' OR r.status=ANY(string_to_array($2,','))) ORDER BY r.created_at DESC`,
  commissions: `SELECT c.id,b.code,s.name AS shop,b.price_final,c.base,c.rate,c.amount,c.status,c.due_date,(c.status='due' AND c.due_date<CURRENT_DATE) AS overdue,c.settled_at,c.dispute_note,c.admin_note,b.is_test FROM commissions c JOIN bookings b ON b.id=c.booking_id JOIN shops s ON s.id=c.shop_id
     WHERE ($1::text IS NULL OR b.code ILIKE $1 OR s.name ILIKE $1) AND ($2='' OR c.status=ANY(string_to_array($2,','))) ORDER BY c.created_at DESC`,
  policies: `SELECT p.id,p.country,k.name_ko AS category_ko,k.name_vi AS category_vi,s.name AS shop,p.min_amount,p.rate,p.note,p.created_at,p.ended_at,u.name AS created_by FROM commission_policies p LEFT JOIN categories k ON k.id=p.category_id LEFT JOIN shops s ON s.id=p.shop_id LEFT JOIN users u ON u.id=p.created_by WHERE ($1::text IS NULL OR s.name ILIKE $1 OR k.name_ko ILIKE $1 OR k.name_vi ILIKE $1) AND $2=$2 ORDER BY p.ended_at DESC NULLS FIRST, p.id`,
  reviews: `SELECT r.id,b.code,s.name AS shop,r.overall,r.body,r.reply,r.status,r.report_reason,r.created_at FROM reviews r JOIN bookings b ON b.id=r.booking_id JOIN shops s ON s.id=r.shop_id WHERE ($1::text IS NULL OR r.body ILIKE $1 OR s.name ILIKE $1) AND ($2='' OR r.status=ANY(string_to_array($2,','))) ORDER BY (r.status='reported') DESC, r.created_at DESC`,
  inquiries: `SELECT i.id,u.name AS customer,i.ref_code,i.body,i.status,i.reply,i.created_at FROM inquiries i JOIN users u ON u.id=i.user_id WHERE ($1::text IS NULL OR i.ref_code ILIKE $1 OR i.body ILIKE $1) AND ($2='' OR i.status=ANY(string_to_array($2,','))) ORDER BY (i.status='open') DESC, i.created_at DESC`,
  audit: `SELECT a.id,u.name AS actor,a.action,a.target,a.detail,a.ip,a.at FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE ($1::text IS NULL OR a.action ILIKE $1 OR a.target ILIKE $1) AND $2=$2 ORDER BY a.id DESC`,
}
// 관리자가 직접 편집하는 단순 콘텐츠
const slug = z.string().regex(/^[a-z0-9_-]{2,40}$/)
const CONTENT = {
  categories: { schema: z.object({ slug, name_ko: text(60, 1), name_vi: text(60, 1), icon: text(30, 1), mode: z.enum(['instant', 'quote']), interval_km: z.number().int().positive().nullish(), interval_months: z.number().int().positive().nullish(), sort: z.number().int(), active: z.boolean() }), order: 'sort', where: 'deleted_at IS NULL' },
  banners: { schema: z.object({ title_ko: text(100, 1), title_vi: text(100, 1), body_ko: text(200).default(''), body_vi: text(200).default(''), link: z.string().regex(/^\/(?!\/)/).max(200), position: z.enum(['top', 'middle']), sponsored: z.boolean(), starts_at: day, ends_at: day.nullish(), sort: z.number().int(), active: z.boolean() }), order: 'sort', where: 'true' },
  notices: { schema: z.object({ title_ko: text(100, 1), title_vi: text(100, 1), body_ko: text(5000, 1), body_vi: text(5000, 1), active: z.boolean() }), order: 'created_at DESC', where: 'true' },
  regions: { schema: z.object({ country: z.enum(['VN', 'KR']), city: text(20, 1), name_ko: text(60, 1), name_vi: text(60, 1), lat: z.number(), lng: z.number(), sort: z.number().int(), active: z.boolean(), services: z.array(z.enum(['care', 'check'])).min(1).default(['care', 'check']) }), order: 'sort', where: 'true' },
}
type Content = keyof typeof CONTENT
const settingsSchema = z.object({
  bid_window_minutes: z.number().int().min(10).max(10080), bid_radius_km: z.number().min(1).max(200), commission_due_days: z.number().int().min(0).max(180), auto_close_hours: z.number().int().min(1).max(720),
  commission_on_discount: z.boolean(), commission_tax_percent: z.number().min(0).max(50), overdue_visit_hours: z.number().int().min(1).max(72),
  check_open: z.boolean(), check_commission_rate: z.number().min(0).max(100), check_cancel_fee: money, check_travel_max: money, check_report_hours: z.number().int().min(1).max(240), check_dispute_days: z.number().int().min(1).max(60), check_call_days: z.number().int().min(1).max(60), check_contract_price: money.min(1).nullable(), check_payout_weekday: z.number().int().min(0).max(6),
  check_consult_open: z.boolean(), check_ai_open: z.boolean(), check_ai_monthly: z.number().int().min(0).max(100_000), check_ai_questions: z.number().int().min(0).max(100),
  check_share_open: z.boolean(), check_share_days: z.literal(SHARE_DAYS),
  check_bank: z.object({ bin: z.string().regex(/^\d{6}$/), bank: text(60, 2), account: z.string().regex(/^[0-9A-Za-z]{4,19}$/), name: text(80, 2) }).nullable(),
}).partial()

export default async function (app: FastifyInstance) {
  app.get('/api/admin/list/:name', async (req, reply) => {
    const u = need(req, ...A)
    const name = (req.params as any).name as string
    const sql = Object.hasOwn(LISTS, name) ? LISTS[name] : fail(404, 'not_found')
    const f = filters.parse(req.query)
    const isCsv = f.format === 'csv'
    const rows = await q(`${sql} LIMIT ${isCsv ? 50000 : 300}`, [like(f.q), f.status])
    if (name === 'users') await audit(pool, u.id, isCsv ? 'pii.export_users' : 'pii.list_users', '', { q: f.q, rows: rows.length }, req.ip)
    return isCsv ? sendCsv(reply, name, csv(rows)) : rows
  })

  /** KPI. 각 비율은 분자·분모를 함께 내려보낸다. 코호트 기준: 기간 내 "생성된" 요청·예약이 이후 어디까지 갔는가. */
  app.get('/api/admin/kpi', async (req) => {
    need(req, ...A)
    const f = z.object({ days: z.coerce.number().int().min(1).max(730).default(30), test: z.string().optional() }).parse(req.query)
    const p = [f.days, f.test === '1']
    const since = (c: string) => `${c} >= now()-$1::int*interval '1 day'`
    const T = (t: string) => `($2::bool OR NOT ${t}.is_test)`
    const users = must(await one(`SELECT count(*) total, count(*) FILTER (WHERE ${since('created_at')}) new, count(*) FILTER (WHERE last_active_at>now()-interval '1 day') dau, count(*) FILTER (WHERE last_active_at>now()-interval '30 days') mau FROM users u WHERE status<>'deleted' AND role='customer' AND ${T('u')}`, p))
    const v = must(await one(`SELECT count(*) n FROM vehicles v JOIN users u ON u.id=v.user_id WHERE v.deleted_at IS NULL AND $1::int>0 AND ${T('u')}`, p)).n
    const shops = must(await one(`SELECT count(*) FILTER (WHERE status='approved') total, count(*) FILTER (WHERE status IN ('applied','reviewing')) pending, count(*) FILTER (WHERE status='approved' AND EXISTS (SELECT 1 FROM bookings b WHERE b.shop_id=s.id AND ${since('b.created_at')})) active FROM shops s WHERE ${T('s')}`, p))
    const r = must(await one(`SELECT count(*) requests, count(*) FILTER (WHERE n>0) with_bid, count(*) FILTER (WHERE status='selected') selected, COALESCE(sum(n),0) bids, round(avg(first_min)::numeric,0) first_bid_min FROM (SELECT r.status,(SELECT count(*) FROM bids b WHERE b.request_id=r.id) n,(SELECT extract(epoch FROM min(b.created_at)-r.created_at)/60 FROM bids b WHERE b.request_id=r.id) first_min FROM quote_requests r WHERE ${since('r.created_at')} AND ${T('r')}) x`, p))
    const b = must(await one(`SELECT count(*) requested, count(confirmed_at) confirmed, count(checked_in_at) visited, count(completed_at) completed, count(paid_at) paid, count(*) FILTER (WHERE status='closed') closed, count(*) FILTER (WHERE status='cancelled') cancelled, count(*) FILTER (WHERE status='no_show') no_show,
        count(*) FILTER (WHERE kind='quote') q_requested, count(completed_at) FILTER (WHERE kind='quote') q_completed, COALESCE(sum(price_final) FILTER (WHERE status='closed'),0) gmv, round(avg(price_final) FILTER (WHERE status='closed')) avg_ticket FROM bookings b WHERE ${since('created_at')} AND ${T('b')}`, p))
    const m = must(await one(`SELECT COALESCE(sum(c.amount) FILTER (WHERE c.status<>'waived'),0) accrued, COALESCE(sum(c.amount) FILTER (WHERE c.status='paid'),0) collected, COALESCE(sum(c.amount) FILTER (WHERE c.status='due'),0) due, COALESCE(sum(c.amount) FILTER (WHERE c.status='due' AND c.due_date<CURRENT_DATE),0) overdue, COALESCE(sum(c.amount) FILTER (WHERE c.status='disputed'),0) disputed FROM commissions c JOIN bookings b ON b.id=c.booking_id WHERE ${since('b.created_at')} AND ${T('b')}`, p))
    const rep = must(await one(`SELECT count(*) buyers, count(*) FILTER (WHERE n>1) repeat FROM (SELECT user_id,count(*) n FROM bookings b WHERE status='closed' AND $1::int>0 AND ${T('b')} GROUP BY user_id) x`, p))
    const rate = (n: number, d: number) => ({ n, d, pct: d ? Math.round((n / d) * 1000) / 10 : null })
    return {
      users, vehicles: v, shops, requests: r, bookings: b, commission: m, currency: 'VND',
      funnel: [['requested', b.requested], ['confirmed', b.confirmed], ['visited', b.visited], ['completed', b.completed], ['paid', b.paid], ['closed', b.closed]],
      rates: {
        quote_with_bid: rate(r.with_bid, r.requests), quote_selected: rate(r.selected, r.requests), selected_completed: rate(b.q_completed, b.q_requested), confirm: rate(b.confirmed, b.requested), visit: rate(b.visited, b.confirmed),
        cancel: rate(b.cancelled, b.requested), no_show: rate(b.no_show, b.confirmed), trade_done: rate(b.closed, b.requested), collection: rate(m.collected, m.accrued), repeat: rate(rep.repeat, rep.buyers),
      },
      avg_bidders: r.requests ? Math.round((r.bids / r.requests) * 10) / 10 : null,
      daily: await q(`SELECT to_char(d,'YYYY-MM-DD') AS day,(SELECT count(*) FROM bookings b WHERE (b.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=d AND ${T('b')}) requested,(SELECT COALESCE(sum(price_final),0) FROM bookings b WHERE b.status='closed' AND (b.closed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=d AND ${T('b')}) gmv FROM generate_series((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-LEAST($1,60)+1,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,'1 day') g(dd), LATERAL (SELECT dd::date d) x ORDER BY d`, p),
      shops_top: await q(`SELECT s.name,count(*) FILTER (WHERE b.status='closed') closed,count(*) total,COALESCE(sum(price_final) FILTER (WHERE b.status='closed'),0) sales FROM bookings b JOIN shops s ON s.id=b.shop_id WHERE ${since('b.created_at')} AND ${T('b')} GROUP BY s.id,s.name ORDER BY sales DESC LIMIT 10`, p),
      sources: await q(`SELECT COALESCE(source,'direct') source,count(*) n FROM users u WHERE role='customer' AND ${since('created_at')} AND ${T('u')} GROUP BY 1 ORDER BY 2 DESC LIMIT 10`, p),
      attention: must(await one(`SELECT (SELECT count(*) FROM shops WHERE status IN ('applied','reviewing')) shops,(SELECT count(*) FROM inquiries WHERE status='open') inquiries,(SELECT count(*) FROM reviews WHERE status='reported') reviews,(SELECT count(*) FROM bookings WHERE status='disputed') disputes,(SELECT count(*) FROM commissions WHERE status='disputed') commissions,
        (SELECT count(*) FROM bookings WHERE status='confirmed' AND slot_start<now()-interval '3 hours') overdue_visits,(SELECT count(*) FROM bookings WHERE status='completed' AND completed_at<now()-interval '1 day') missing_payments`)),
    }
  })

  // 정비업체
  app.get('/api/admin/shops/:id', async (req) => {
    const u = need(req, ...A)
    const s = must(await one('SELECT * FROM shops WHERE id=$1', [idOf(req)]))
    await audit(pool, u.id, 'pii.read_shop', s.id, {}, req.ip)
    return { shop: s, docs: await filesOf('shop_doc', s.id), photos: await filesOf('shop_photo', s.id), products: await q('SELECT id,name_ko,name_vi,price,price_type,active FROM products WHERE shop_id=$1 AND deleted_at IS NULL', [s.id]), history: await q(`SELECT a.action,a.detail,a.at,u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE target=$1 AND action LIKE 'shop.%' ORDER BY a.id DESC LIMIT 30`, [s.id]) }
  })
  app.post('/api/admin/shops/:id', async (req) => {
    const u = need(req, ...A)
    const b = z.object({ status: z.enum(['reviewing', 'needs_info', 'approved', 'rejected', 'suspended']).optional(), note: text(1000).default(''), verified: z.boolean().optional(), recommended: z.boolean().optional(), restricted: z.boolean().optional() }).parse(req.body)
    if (['needs_info', 'rejected', 'suspended'].includes(b.status ?? '') && !b.note) fail(400, 'reason_required')
    await tx(async (db) => {
      const s = must(await one('SELECT * FROM shops WHERE id=$1 FOR UPDATE', [idOf(req)], db))
      await db.query(`UPDATE shops SET status=COALESCE($2,status), review_note=CASE WHEN $2::text IS NULL THEN review_note ELSE $3 END, verified=COALESCE($4,verified), recommended=COALESCE($5,recommended), restricted=COALESCE($6,restricted), approved_at=CASE WHEN $2='approved' THEN COALESCE(approved_at,now()) ELSE approved_at END WHERE id=$1`, [s.id, b.status, b.note, b.verified, b.recommended, b.restricted])
      await audit(db, u.id, 'shop.review', s.id, { before: { status: s.status, verified: s.verified, recommended: s.recommended, restricted: s.restricted }, after: b }, req.ip)
      if (b.status && b.status !== s.status) await notifyShop(db, s.id, `shop_${b.status}`, { shop: s.name, note: b.note }, '/')
      if (b.restricted !== undefined && b.restricted !== s.restricted) await notifyShop(db, s.id, b.restricted ? 'shop_restricted' : 'shop_unrestricted', { shop: s.name }, '/settlement')
    })
    return { ok: true }
  })

  // 회원
  app.post('/api/admin/users/:id', async (req) => {
    const b = z.object({ status: z.enum(['active', 'blocked']).optional(), role: z.enum(['customer', 'inspector']).optional(), reason: text(300, 2) }).parse(req.body)
    const u = needElevated(req, ...(b.role ? ['super_admin'] : A))
    await tx(async (db) => {
      const t = must(await one('SELECT * FROM users WHERE id=$1 FOR UPDATE', [idOf(req)], db))
      if (t.id === u.id || t.role === 'super_admin' || (t.role === 'admin' && u.role !== 'super_admin') || t.status === 'deleted') fail(403, 'forbidden')
      if (b.role && ['shop_owner', 'shop_staff', 'admin'].includes(t.role)) fail(409, 'forbidden')
      await db.query('UPDATE users SET status=COALESCE($2,status), role=COALESCE($3,role) WHERE id=$1', [t.id, b.status, b.role])
      if (b.status === 'blocked' || b.role) await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [t.id])
      await audit(db, u.id, 'user.update', t.id, { before: { status: t.status, role: t.role }, after: b }, req.ip)
    })
    return { ok: true }
  })

  // 예약·분쟁
  app.get('/api/admin/bookings/:id', async (req) => {
    const u = need(req, ...A)
    const { checkin_code, idempotency_key, ...b } = must(await one(`SELECT b.*, u.name AS customer, u.phone AS customer_phone, s.name AS shop, s.phone AS shop_phone, v.plate FROM bookings b JOIN users u ON u.id=b.user_id JOIN shops s ON s.id=b.shop_id JOIN vehicles v ON v.id=b.vehicle_id WHERE b.id=$1`, [idOf(req)]))
    await audit(pool, u.id, 'pii.read_booking', b.id, {}, req.ip)
    return { booking: b, events: await q('SELECT e.*, u.name AS actor FROM booking_events e LEFT JOIN users u ON u.id=e.actor_id WHERE booking_id=$1 ORDER BY e.id', [b.id]), extras: await q('SELECT * FROM extra_quotes WHERE booking_id=$1 ORDER BY created_at', [b.id]), receipts: await filesOf('receipt', b.id), commission: await one('SELECT * FROM commissions WHERE booking_id=$1', [b.id]) }
  })
  app.post('/api/admin/bookings/:id/resolve', async (req) => {
    const u = needElevated(req, ...A)
    const b = z.object({ to: z.enum(['closed', 'cancelled']), amount: money.optional(), method: z.enum(['cash', 'transfer', 'card']).optional(), note: text(1000, 2) }).parse(req.body)
    await tx(async (db) => {
      const k = await lockBooking(db, idOf(req))
      const set: Row = b.to === 'cancelled' ? { cancel_reason: b.note } : {}
      if (b.to === 'closed') {
        const amount = b.amount ?? k.price_final
        if (amount == null || !(b.method ?? k.payment_method)) fail(400, 'amount_required')
        if (amount > k.price_approved) fail(409, 'over_approved')
        Object.assign(set, { price_final: amount, payment_method: b.method ?? k.payment_method })
        if (!k.completed_at) set.completed_at = new Date()
        if (!k.paid_at) set.paid_at = new Date()
        if (!k.commission_tiers) fail(409, 'invalid_transition')
      }
      await move(db, k, b.to, 'admin', u, set, b.note)
      await audit(db, u.id, 'booking.resolve', k.id, { from: k.status, price_final: k.price_final, ...b }, req.ip)
    })
    return { ok: true }
  })
  app.get('/api/admin/requests/:id', async (req) => {
    need(req, ...A)
    const r = must(await one('SELECT r.*, u.name AS customer FROM quote_requests r JOIN users u ON u.id=r.user_id WHERE r.id=$1', [idOf(req)]))
    return { request: r, files: await filesOf('quote', r.id), bids: await q(`SELECT b.*, s.name AS shop, (SELECT count(*) FROM bid_revisions v WHERE v.bid_id=b.id) AS revisions FROM bids b JOIN shops s ON s.id=b.shop_id WHERE request_id=$1 ORDER BY total`, [r.id]) }
  })

  // 정산
  app.post('/api/admin/commissions/:id', async (req) => {
    const u = needElevated(req, ...A)
    const b = z.object({ action: z.enum(['paid', 'waive', 'reopen', 'adjust']), amount: money.optional(), note: text(500).default('') }).parse(req.body)
    if (b.action !== 'paid' && !b.note) fail(400, 'reason_required')
    await tx(async (db) => {
      const c = must(await one('SELECT * FROM commissions WHERE id=$1 FOR UPDATE', [idOf(req)], db))
      const ok = { paid: ['due', 'disputed'], waive: ['due', 'disputed'], reopen: ['paid', 'waived', 'disputed'], adjust: ['due', 'disputed'] }[b.action]
      if (!ok.includes(c.status)) fail(409, 'invalid_transition')
      if (b.action === 'adjust' && b.amount === undefined) fail(400, 'amount_required')
      const status = { paid: 'paid', waive: 'waived', reopen: 'due', adjust: 'due' }[b.action]
      await db.query(`UPDATE commissions SET status=$2, amount=COALESCE($3,amount), admin_note=$4, settled_by=CASE WHEN $2='paid' THEN $5::uuid END, settled_at=CASE WHEN $2='paid' THEN now() END WHERE id=$1`, [c.id, status, b.action === 'adjust' ? b.amount : null, b.note || c.admin_note, u.id])
      await audit(db, u.id, `commission.${b.action}`, c.id, { before: { status: c.status, amount: c.amount }, amount: b.amount, note: b.note }, req.ip)
      await notifyShop(db, c.shop_id, `shop_commission_${b.action}`, { code: must(await one('SELECT code FROM bookings WHERE id=$1', [c.booking_id], db)).code }, '/settlement')
    })
    return { ok: true }
  })
  app.post('/api/admin/policies', async (req) => {
    const u = needElevated(req, 'super_admin')
    const b = z.object({ country: z.enum(['VN', 'KR']).default('VN'), category_id: z.number().int().nullish(), shop_id: z.uuid().nullish(), min_amount: money.default(0), rate: z.number().min(0).max(100), note: text(300).default('') }).parse(req.body)
    // 기존 행은 수정하지 않고 종료 표시 후 새 행을 추가: 이력이 그대로 남는다
    await tx(async (db) => {
      const old = await one(`UPDATE commission_policies SET ended_at=now(), ended_by=$5 WHERE ended_at IS NULL AND country=$1 AND category_id IS NOT DISTINCT FROM $2::int AND shop_id IS NOT DISTINCT FROM $3::uuid AND min_amount=$4 RETURNING id,rate`, [b.country, b.category_id ?? null, b.shop_id ?? null, b.min_amount, u.id], db)
      const n = must(await one('INSERT INTO commission_policies (country,category_id,shop_id,min_amount,rate,note,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [b.country, b.category_id ?? null, b.shop_id ?? null, b.min_amount, b.rate, b.note, u.id], db))
      await audit(db, u.id, 'policy.create', String(n.id), { replaced: old ?? null, ...b }, req.ip)
    })
    return { ok: true }
  })
  app.delete('/api/admin/policies/:id', async (req) => {
    const u = needElevated(req, 'super_admin')
    const id = z.coerce.number().int().parse((req.params as any).id)
    const p = must(await one('UPDATE commission_policies SET ended_at=now(), ended_by=$2 WHERE id=$1 AND ended_at IS NULL AND (category_id IS NOT NULL OR shop_id IS NOT NULL OR min_amount>0) RETURNING *', [id, u.id]), 'default_policy_required')
    await audit(pool, u.id, 'policy.end', String(id), { rate: p.rate }, req.ip)
    return { ok: true }
  })

  app.post('/api/admin/reviews/:id', async (req) => {
    const u = need(req, ...A)
    const b = z.object({ status: z.enum(['visible', 'hidden']), note: text(300).default('') }).parse(req.body)
    must(await one('UPDATE reviews SET status=$2 WHERE id=$1 RETURNING id', [idOf(req), b.status]))
    await audit(pool, u.id, 'review.moderate', idOf(req), b, req.ip)
    return { ok: true }
  })
  app.post('/api/admin/inquiries/:id', async (req) => {
    const u = need(req, ...A)
    const { reply } = z.object({ reply: text(3000, 1) }).parse(req.body)
    const i = must(await one(`UPDATE inquiries SET reply=$2, status='answered', replied_by=$3, replied_at=now() WHERE id=$1 RETURNING user_id`, [idOf(req), reply, u.id]))
    await notify(pool, i.user_id, 'inquiry_answered', {}, '/support')
    return { ok: true }
  })

  // 콘텐츠
  const kind = (req: FastifyRequest) => {
    const n = (req.params as any).kind
    return Object.hasOwn(CONTENT, n) ? (n as Content) : fail(404, 'not_found')
  }
  const rowId = (req: FastifyRequest, k: Content) => (['categories', 'regions'].includes(k) ? z.coerce.number().int() : z.uuid()).parse((req.params as any).id)
  app.get('/api/admin/content/:kind', async (req) => {
    need(req, ...A)
    const k = kind(req)
    return q(`SELECT * FROM ${k} WHERE ${CONTENT[k].where} ORDER BY ${CONTENT[k].order}`)
  })
  const save = async (req: FastifyRequest, _r: FastifyReply) => {
    const u = need(req, ...A)
    const k = kind(req)
    const photo = z.uuid().nullish().parse((req.body as any)?.photo)
    const b = CONTENT[k].schema.parse(req.body) as Row
    const cols = Object.keys(b)
    const id = req.method === 'PUT' ? rowId(req, k) : null
    return tx(async (db) => {
      const r = must(id != null
        ? await one(`UPDATE ${k} SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING id`, [id, ...cols.map((c) => b[c])], db)
        : await one(`INSERT INTO ${k} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`, cols.map((c) => b[c]), db))
      if (photo && k === 'banners') await attach(db, [photo], u.id, 'banner', r.id)
      await audit(db, u.id, `${k}.${id != null ? 'update' : 'create'}`, String(r.id), b, req.ip)
      return r
    })
  }
  app.post('/api/admin/content/:kind', save)
  app.put('/api/admin/content/:kind/:id', save)
  app.delete('/api/admin/content/:kind/:id', async (req) => {
    const u = need(req, ...A)
    const k = kind(req)
    const id = rowId(req, k)
    if (k === 'regions') fail(409, 'deactivate_instead')
    await q(k === 'categories' ? 'UPDATE categories SET deleted_at=now(), active=false WHERE id=$1' : `DELETE FROM ${k} WHERE id=$1`, [id])
    await audit(pool, u.id, `${k}.delete`, String(id), {}, req.ip)
    return { ok: true }
  })

  app.get('/api/admin/settings', async (req) => {
    need(req, ...A)
    return Object.fromEntries((await q('SELECT key,value FROM settings')).map((r) => [r.key, r.value]))
  })
  app.put('/api/admin/settings', async (req) => {
    const u = needElevated(req, 'super_admin')
    const b = settingsSchema.parse(req.body)
    await tx(async (db) => {
      const before = await q('SELECT key,value FROM settings WHERE key=ANY($1)', [Object.keys(b)], db)
      for (const [k, v] of Object.entries(b)) await db.query('UPDATE settings SET value=$2, updated_at=now() WHERE key=$1', [k, JSON.stringify(v)])
      const s = await settings(db)
      if (s.check_open && !(s.check_bank && await one('SELECT 1 FROM check_classes WHERE price IS NOT NULL', [], db))) fail(409, 'check_not_ready')
      await audit(db, u.id, 'settings.update', '', { before, after: b }, req.ip)
    })
    return { ok: true }
  })
  app.put('/api/admin/translations', async (req) => {
    const u = need(req, ...A)
    const b = z.object({ key: text(100, 1), lang: z.enum(LANGS), value: text(5000) }).parse(req.body)
    if (isTermsKey(b.key)) fail(400, 'terms_page')
    if (b.value) await q('INSERT INTO translations VALUES ($1,$2,$3) ON CONFLICT (key,lang) DO UPDATE SET value=EXCLUDED.value', [b.key, b.lang, b.value])
    else await q('DELETE FROM translations WHERE key=$1 AND lang=$2', [b.key, b.lang]) // 비우면 기본 문구로 복귀
    await audit(pool, u.id, 'translation.update', `${b.lang}:${b.key}`, { value: b.value }, req.ip)
    return { ok: true }
  })
}
