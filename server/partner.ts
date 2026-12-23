import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { day, idOf, money, need, sendCsv, shopOf, text } from './http.ts'
import { normalizePhone } from './auth.ts'
import { lockBooking, move } from './bookings.ts'
import { audit, csv, fail, localDate, must, notify, one, pool, q, safeEq, track, tx, type Db, type Row } from './core.ts'
import { attach, fileIds, filesOf } from './files.ts'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const profile = z.object({
  name: text(100, 2), biz_no: text(40, 3), representative: text(60, 1), contact_name: text(60, 1), phone: text(20, 8), email: z.union([z.email(), z.literal('')]).default(''),
  address: text(200, 5), region_id: z.number().int(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), kind: z.enum(['official', 'independent']).default('independent'),
  ev: z.boolean().default(false), mobile_service: z.boolean().default(false), brands: z.array(text(40, 1)).max(40).default([]), category_ids: z.array(z.number().int()).max(40).default([]), equipment: text(1000).default(''), mechanics: z.number().int().min(1).max(500).default(1),
  description_ko: text(2000).default(''), description_vi: text(2000).default(''), warranty: text(500).default(''), bank_info: text(200).default(''),
})
const operations = z.object({
  hours: z.record(z.string().regex(/^[0-6]$/), z.tuple([time, time]).refine(([a, b]) => a < b)), closed_dates: z.array(day).max(120),
  slot_minutes: z.number().int().min(15).max(240), slot_capacity: z.number().int().min(1).max(50), auto_confirm: z.boolean(),
})
// 승인 심사의 근거가 되는 항목: 바뀌면 인증 표시를 내리고 관리자에게 기록을 남긴다
const REVIEWED = ['name', 'biz_no', 'representative', 'address', 'kind']
const product = z.object({
  category_id: z.number().int(), name_ko: text(120, 1), name_vi: text(120, 1), desc_ko: text(2000).default(''), desc_vi: text(2000).default(''), price: money, price_type: z.enum(['fixed', 'from', 'estimate', 'quote']),
  promo_price: money.nullish(), promo_from: day.nullish(), promo_to: day.nullish(), options: z.array(z.object({ name_ko: text(80, 1), name_vi: text(80, 1), price: money })).max(20).default([]),
  part_brand: text(80).default(''), duration_min: z.number().int().min(10).max(1440), warranty: text(300).default(''), brands: z.array(text(40, 1)).max(40).default([]), active: z.boolean().default(true), photo: z.uuid().nullish(),
}).refine((p) => p.promo_price == null || p.promo_price < p.price, { path: ['promo_price'] }).refine((p) => p.price_type === 'quote' || p.price > 0, { path: ['price'] })
const PCOLS = ['category_id', 'name_ko', 'name_vi', 'desc_ko', 'desc_vi', 'price', 'price_type', 'promo_price', 'promo_from', 'promo_to', 'options', 'part_brand', 'duration_min', 'warranty', 'brands', 'active'] as const
const pvals = (b: Row) => PCOLS.map((c) => (c === 'options' ? JSON.stringify(b[c]) : b[c] ?? null))

const SETTLE = `SELECT b.code,b.title_ko,b.title_vi,b.price_final,b.discount,c.base,c.rate,c.amount AS commission,b.price_final-c.amount AS shop_net,b.payment_method,b.completed_at,b.closed_at,c.due_date,c.status,c.dispute_note,c.id
  FROM commissions c JOIN bookings b ON b.id=c.booking_id JOIN shops s ON s.id=c.shop_id JOIN countries k ON k.code=s.country WHERE c.shop_id=$1 AND to_char(b.closed_at AT TIME ZONE k.timezone,'YYYY-MM')=$2 ORDER BY b.closed_at`

export default async function (app: FastifyInstance) {
  app.post('/api/partner/apply', async (req) => {
    const u = need(req, 'customer', 'shop_owner')
    const { docs, photos, ...b } = profile.extend({ docs: fileIds, photos: fileIds }).parse(req.body)
    const region = must(await one('SELECT country FROM regions WHERE id=$1', [b.region_id]))
    b.phone = await normalizePhone(b.phone, region.country).catch(() => b.phone) // 매장 번호는 유선전화일 수 있다
    return tx(async (db) => {
      const mine = await one(`SELECT s.id,s.status FROM shop_members m JOIN shops s ON s.id=m.shop_id WHERE m.user_id=$1 FOR UPDATE OF s`, [u.id], db)
      const cols = Object.keys(b) as (keyof typeof b)[]
      let id = mine?.id
      if (mine) {
        if (!['needs_info', 'rejected'].includes(mine.status)) fail(409, 'already_applied')
        await db.query(`UPDATE shops SET status='applied', ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')} WHERE id=$1`, [id, ...cols.map((c) => b[c])])
      } else {
        id = must(await one(`INSERT INTO shops (country,is_test,${cols.join(',')}) VALUES ($1,$2,${cols.map((_, i) => `$${i + 3}`).join(',')}) RETURNING id`, [region.country, u.is_test, ...cols.map((c) => b[c])], db)).id
        await db.query(`INSERT INTO shop_members VALUES ($1,$2,'owner')`, [id, u.id])
        await db.query(`UPDATE users SET role='shop_owner' WHERE id=$1`, [u.id])
      }
      await attach(db, docs, u.id, 'shop_doc', id)
      await attach(db, photos, u.id, 'shop_photo', id)
      await track(db, 'shop_applied', u, id)
      return { id }
    })
  })
  app.get('/api/partner/shop', async (req) => {
    const { shop } = await shopOf(req)
    if (shop.member_role !== 'owner') shop.bank_info = shop.biz_no = ''
    return { shop, photos: await filesOf('shop_photo', shop.id), docs: shop.member_role === 'owner' ? await filesOf('shop_doc', shop.id) : [], staff: await q(`SELECT u.id,u.name,m.role FROM shop_members m JOIN users u ON u.id=m.user_id WHERE m.shop_id=$1 ORDER BY m.role`, [shop.id]) }
  })
  app.put('/api/partner/shop', async (req) => {
    const { u, shop } = await shopOf(req, true)
    const { photos, ...b } = profile.extend({ ...operations.shape, photos: fileIds }).parse(req.body)
    const cols = Object.keys(b) as (keyof typeof b)[]
    const changed = REVIEWED.filter((k) => (b as Row)[k] !== shop[k])
    await tx(async (db) => {
      await db.query(`UPDATE shops SET ${cols.map((c, i) => `${c}=$${i + 2}`).join(',')}${changed.length ? ', verified=false' : ''} WHERE id=$1`, [shop.id, ...cols.map((c) => (c === 'hours' ? JSON.stringify(b[c]) : b[c]))])
      await attach(db, photos, u.id, 'shop_photo', shop.id)
      if (changed.length) await audit(db, u.id, 'shop.profile_changed', shop.id, Object.fromEntries(changed.map((k) => [k, [shop[k], (b as Row)[k]]])), req.ip)
    })
    return { ok: true }
  })
  app.post('/api/partner/staff', async (req) => {
    const { u, shop } = await shopOf(req, true)
    const { phone } = z.object({ phone: text(20, 8) }).parse(req.body)
    const p = await normalizePhone(phone, shop.country)
    await tx(async (db) => {
      const s = must(await one(`UPDATE users SET role='shop_staff' WHERE phone=$1 AND role='customer' AND status='active' RETURNING id`, [p], db), 'staff_not_found')
      await db.query(`INSERT INTO shop_members VALUES ($1,$2,'staff')`, [shop.id, s.id])
      await notify(db, s.id, 'staff_added', { shop: shop.name })
      await audit(db, u.id, 'shop.staff_added', shop.id, { user: s.id }, req.ip)
    })
    return { ok: true }
  })
  app.delete('/api/partner/staff/:id', async (req) => {
    const { shop } = await shopOf(req, true)
    await tx(async (db) => {
      must(await one(`DELETE FROM shop_members WHERE shop_id=$1 AND user_id=$2 AND role='staff' RETURNING user_id`, [shop.id, idOf(req)], db))
      await db.query(`UPDATE users SET role='customer' WHERE id=$1`, [idOf(req)])
    })
    return { ok: true }
  })

  app.get('/api/partner/dashboard', async (req) => {
    const { shop } = await shopOf(req)
    const own = shop.member_role === 'owner'
    const c = must(await one(`SELECT count(*) FILTER (WHERE d=t AND status NOT IN ('cancelled','no_show')) today, count(*) FILTER (WHERE status='requested') pending,
        count(*) FILTER (WHERE status IN ('checked_in','inspecting','in_repair')) working, count(*) FILTER (WHERE status='awaiting_approval') awaiting, count(*) FILTER (WHERE status='completed') unpaid,
        count(*) FILTER (WHERE status='closed' AND date_trunc('month',cl)=date_trunc('month',t)) done_month,
        COALESCE(sum(price_final) FILTER (WHERE status='closed' AND cl::date=t),0) sales_today, COALESCE(sum(price_final) FILTER (WHERE status='closed' AND date_trunc('month',cl)=date_trunc('month',t)),0) sales_month
      FROM (SELECT b.*, (slot_start AT TIME ZONE $2)::date d, closed_at AT TIME ZONE $2 cl, (now() AT TIME ZONE $2)::date t FROM bookings b WHERE shop_id=$1) x`, [shop.id, shop.timezone]))
    const m = must(await one(`SELECT COALESCE(sum(amount) FILTER (WHERE status='due'),0) due, COALESCE(sum(amount) FILTER (WHERE status='due' AND due_date<CURRENT_DATE),0) overdue FROM commissions WHERE shop_id=$1`, [shop.id]))
    const open = must(await one(`SELECT count(*) n FROM quote_requests r WHERE ${CAN_BID} AND NOT EXISTS (SELECT 1 FROM bids WHERE request_id=r.id AND shop_id=$1)`, [shop.id])).n
    const rv = must(await one(`SELECT count(*) n FROM reviews WHERE shop_id=$1 AND reply IS NULL AND status<>'hidden'`, [shop.id])).n
    if (!own) c.sales_today = c.sales_month = null
    return { ...c, open_requests: open, unanswered_reviews: rv, ...(own ? m : {}) }
  })

  // 예약
  app.get('/api/partner/bookings', async (req) => {
    const { shop } = await shopOf(req)
    const f = z.object({ date: day.optional(), status: z.string().optional() }).parse(req.query)
    return q(`SELECT b.id,b.code,b.kind,b.title_ko,b.title_vi,b.status,b.slot_start,b.slot_end,b.price_approved,b.price_final,b.currency,b.vehicle,v.plate,u.name AS customer FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN users u ON u.id=b.user_id
      WHERE b.shop_id=$1 AND ($2::date IS NULL OR (b.slot_start AT TIME ZONE $4)::date=$2) AND ($3::text IS NULL OR b.status=ANY(string_to_array($3,','))) ORDER BY b.slot_start ${f.date ? '' : 'DESC'} LIMIT 200`, [shop.id, f.date ?? null, f.status ?? null, shop.timezone])
  })
  app.get('/api/partner/bookings/:id', async (req) => {
    const { u, shop } = await shopOf(req)
    const b = must(await one(`SELECT b.*, v.plate, v.vin, u.name AS customer, u.phone AS customer_phone FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN users u ON u.id=b.user_id WHERE b.id=$1 AND b.shop_id=$2`, [idOf(req), shop.id]))
    // 방문 확인번호는 고객만 알아야 실제 방문을 증명한다
    const { checkin_code, checkin_attempts, idempotency_key, commission_tiers, ...booking } = b
    if (['cancelled', 'no_show', 'closed'].includes(b.status)) booking.customer_phone = booking.vin = null
    else await audit(pool, u.id, 'pii.read_customer', b.id, {}, req.ip)
    return {
      booking, events: await q('SELECT from_status,to_status,actor_role,note,at FROM booking_events WHERE booking_id=$1 ORDER BY id', [b.id]),
      extras: await Promise.all((await q('SELECT * FROM extra_quotes WHERE booking_id=$1 ORDER BY created_at', [b.id])).map(async (e) => ({ ...e, files: await filesOf('extra', e.id) }))),
      receipts: await filesOf('receipt', b.id), request: b.request_id ? { ...(await one('SELECT items,symptom,since,notes FROM quote_requests WHERE id=$1', [b.request_id])), files: await filesOf('quote', b.request_id) } : null,
      commission: shop.member_role === 'owner' ? await one('SELECT base,rate,amount,status,due_date FROM commissions WHERE booking_id=$1', [b.id]) : null,
    }
  })
  const mine = async (db: Db, shopId: string, id: string) => {
    const b = await lockBooking(db, id)
    if (b.shop_id !== shopId) fail(404, 'not_found')
    return b
  }
  app.post('/api/partner/bookings/:id/move', async (req) => {
    const { u, shop } = await shopOf(req)
    const b = z.object({ to: z.enum(['confirmed', 'inspecting', 'in_repair', 'completed', 'cancelled', 'no_show']), note: text(300).default('') }).parse(req.body)
    await tx(async (db) => {
      const k = await mine(db, shop.id, idOf(req))
      if (b.to === 'no_show' && k.slot_start > new Date()) fail(409, 'too_early')
      if (b.to === 'cancelled' && !b.note) fail(400, 'reason_required')
      await move(db, k, b.to, 'shop', u as any, b.to === 'cancelled' ? { cancel_reason: b.note } : {}, b.note)
    })
    return { ok: true }
  })
  app.post('/api/partner/bookings/:id/checkin', async (req) => {
    const { u, shop } = await shopOf(req)
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(req.body)
    const ok = await tx(async (db) => {
      const b = await mine(db, shop.id, idOf(req))
      if (b.checkin_attempts >= 10) fail(429, 'too_many_requests')
      if (!safeEq(b.checkin_code, code)) {
        await db.query('UPDATE bookings SET checkin_attempts=checkin_attempts+1 WHERE id=$1', [b.id])
        return false // 실패 횟수를 남기려면 커밋해야 하므로 여기서 던지지 않는다
      }
      await move(db, b, 'checked_in', 'shop', u as any)
      return true
    })
    if (!ok) fail(400, 'checkin_wrong')
    return { ok: true }
  })
  app.post('/api/partner/bookings/:id/extras', async (req) => {
    const { u, shop } = await shopOf(req)
    const b = z.object({ description: text(1000, 3), parts: money, labor: money, files: fileIds }).refine((x) => x.parts + x.labor > 0).parse(req.body)
    await tx(async (db) => {
      const k = await mine(db, shop.id, idOf(req))
      await move(db, k, 'awaiting_approval', 'shop', u as any, {}, 'extra_requested')
      const e = must(await one('INSERT INTO extra_quotes (booking_id,description,parts,labor,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [k.id, b.description, b.parts, b.labor, u.id], db))
      await attach(db, b.files, u.id, 'extra', e.id)
    })
    return { ok: true }
  })
  app.post('/api/partner/bookings/:id/payment', async (req) => {
    const { u, shop } = await shopOf(req)
    const b = z.object({ amount: money, discount: money.default(0), method: z.enum(['cash', 'transfer', 'card']), files: fileIds }).parse(req.body)
    await tx(async (db) => {
      const k = await mine(db, shop.id, idOf(req))
      // 고객이 승인한 금액을 넘는 결제는 등록할 수 없다
      if (b.amount + b.discount > k.price_approved) fail(409, 'over_approved')
      await move(db, k, 'paid', 'shop', u as any, { price_final: b.amount, discount: b.discount, payment_method: b.method })
      await attach(db, b.files, u.id, 'receipt', k.id)
    })
    return { ok: true }
  })

  // 비교견적 입찰: 고객 이름·연락처·차량번호는 내려보내지 않는다
  const CAN_BID = `r.status='open' AND r.closes_at>now() AND EXISTS (SELECT 1 FROM notifications n JOIN shop_members m ON m.user_id=n.user_id WHERE m.shop_id=$1 AND n.link='/requests/'||r.id)`
  app.get('/api/partner/requests', async (req) => {
    const { shop } = await shopOf(req)
    return q(`SELECT r.id,r.code,r.items,r.category_id,r.region_id,r.vehicle,r.status,r.closes_at,r.created_at,r.mobile,r.desired_date,b.total AS my_total,b.status AS my_status, (r.status='open' AND r.closes_at>now()) AS open
      FROM quote_requests r LEFT JOIN bids b ON b.request_id=r.id AND b.shop_id=$1 WHERE b.id IS NOT NULL OR (${CAN_BID}) ORDER BY open DESC, r.closes_at DESC LIMIT 100`, [shop.id])
  })
  const visible = async (db: Db, shopId: string, id: string, lock = '') => must(await one(`SELECT r.* FROM quote_requests r WHERE r.id=$2 AND ((${CAN_BID}) OR EXISTS (SELECT 1 FROM bids WHERE request_id=r.id AND shop_id=$1)) ${lock}`, [shopId, id], db), 'request_closed')
  app.get('/api/partner/requests/:id', async (req) => {
    const { shop } = await shopOf(req)
    const r = await visible(pool, shop.id, idOf(req))
    const { user_id, vehicle_id, idempotency_key, parent_id, is_test, ...request } = r
    return { request: { ...request, open: r.status === 'open' && r.closes_at > new Date() }, files: await filesOf('quote', r.id), bid: await one('SELECT * FROM bids WHERE request_id=$1 AND shop_id=$2', [r.id, shop.id]) }
  })
  app.put('/api/partner/requests/:id/bid', async (req) => {
    const { u, shop } = await shopOf(req)
    if (shop.status !== 'approved' || shop.restricted) fail(403, 'shop_restricted')
    const b = z.object({ items: text(1000, 2), parts: money, labor: money, extra: money.default(0), part_type: z.enum(['oem', 'aftermarket', 'mixed', 'none']), part_maker: text(80).default(''), duration_hours: z.number().int().min(1).max(2000), available_from: day, warranty: text(300).default(''), comment: text(1000).default(''), valid_until: day, may_change: z.boolean() })
      .refine((x) => x.parts + x.labor + x.extra > 0, { path: ['labor'] }).refine((x) => x.valid_until >= x.available_from, { path: ['valid_until'] }).parse(req.body)
    if (b.available_from < localDate(new Date(), shop.timezone)) fail(400, 'invalid_input')
    return tx(async (db) => {
      const r = await visible(db, shop.id, idOf(req), 'FOR UPDATE OF r')
      if (r.status !== 'open' || r.closes_at <= new Date()) fail(409, 'request_closed')
      const cols = Object.keys(b) as (keyof typeof b)[]
      const bid = must(await one(`INSERT INTO bids (request_id,shop_id,${cols.join(',')}) VALUES ($1,$2,${cols.map((_, i) => `$${i + 3}`).join(',')}) ON CONFLICT (request_id,shop_id) DO UPDATE SET ${cols.map((c) => `${c}=EXCLUDED.${c}`).join(',')}, updated_at=now() RETURNING *`, [r.id, shop.id, ...cols.map((c) => b[c])], db))
      await db.query('INSERT INTO bid_revisions (bid_id,by_user,snapshot) VALUES ($1,$2,$3)', [bid.id, u.id, { ...b, total: bid.total }])
      await notify(db, r.user_id, 'quote_new_bid', { code: r.code, shop: shop.name }, `/quotes/${r.id}`)
      await track(db, 'bid_submitted', u as any, r.id)
      return { id: bid.id }
    })
  })

  // 상품
  app.get('/api/partner/products', async (req) => {
    const { shop } = await shopOf(req)
    return q(`SELECT p.*, (SELECT f.id FROM files f WHERE f.kind='product' AND f.ref_id=p.id ORDER BY created_at DESC LIMIT 1) AS photo FROM products p WHERE shop_id=$1 AND deleted_at IS NULL ORDER BY category_id, created_at`, [shop.id])
  })
  app.post('/api/partner/products', async (req) => {
    const { u, shop } = await shopOf(req, true)
    const b = product.parse(req.body)
    return tx(async (db) => {
      const p = must(await one(`INSERT INTO products (shop_id,${PCOLS.join(',')}) VALUES ($1,${PCOLS.map((_, i) => `$${i + 2}`).join(',')}) RETURNING id`, [shop.id, ...pvals(b)], db))
      if (b.photo) await attach(db, [b.photo], u.id, 'product', p.id)
      return p
    })
  })
  app.put('/api/partner/products/:id', async (req) => {
    const { u, shop } = await shopOf(req, true)
    const b = product.parse(req.body)
    return tx(async (db) => {
      const p = must(await one(`UPDATE products SET ${PCOLS.map((c, i) => `${c}=$${i + 3}`).join(',')} WHERE id=$1 AND shop_id=$2 AND deleted_at IS NULL RETURNING id`, [idOf(req), shop.id, ...pvals(b)], db))
      if (b.photo && !(await one('SELECT 1 FROM files WHERE id=$1 AND ref_id=$2', [b.photo, p.id], db))) await attach(db, [b.photo], u.id, 'product', p.id)
      return p
    })
  })
  app.delete('/api/partner/products/:id', async (req) => {
    const { shop } = await shopOf(req, true)
    must(await one('UPDATE products SET deleted_at=now(), active=false WHERE id=$1 AND shop_id=$2 AND deleted_at IS NULL RETURNING id', [idOf(req), shop.id]))
    return { ok: true }
  })

  // 매출·정산
  const month = (req: any, tz: string) => z.string().regex(/^\d{4}-\d\d$/).default(localDate(new Date(), tz).slice(0, 7)).parse(req.query.month)
  app.get('/api/partner/settlement', async (req) => {
    const { shop } = await shopOf(req, true)
    const m = month(req, shop.timezone)
    const rows = await q(SETTLE, [shop.id, m])
    const sum = (f: (r: Row) => number) => rows.reduce((a, r) => a + f(r), 0)
    return { month: m, rows, totals: { sales: sum((r) => r.price_final), commission: sum((r) => (r.status === 'waived' ? 0 : r.commission)), unpaid: sum((r) => (['due', 'disputed'].includes(r.status) ? r.commission : 0)) } }
  })
  app.get('/api/partner/settlement.csv', async (req, reply) => {
    const { shop } = await shopOf(req, true)
    const m = month(req, shop.timezone)
    return sendCsv(reply, `settlement-${m}`, csv((await q(SETTLE, [shop.id, m])).map(({ id, ...r }) => r)))
  })
  app.post('/api/partner/commissions/:id/dispute', async (req) => {
    const { shop } = await shopOf(req, true)
    const { note } = z.object({ note: text(1000, 5) }).parse(req.body)
    must(await one(`UPDATE commissions SET status='disputed', dispute_note=$3 WHERE id=$1 AND shop_id=$2 AND status='due' RETURNING id`, [idOf(req), shop.id, note]))
    return { ok: true }
  })

  app.get('/api/partner/customers', async (req) => {
    const { shop } = await shopOf(req)
    return q(`SELECT u.id,u.name,count(*) FILTER (WHERE b.status='closed') AS visits,max(b.slot_start) AS last_visit,COALESCE(sum(b.price_final) FILTER (WHERE b.status='closed'),0) AS spent,string_agg(DISTINCT v.make||' '||v.model,', ') AS vehicles
      FROM bookings b JOIN users u ON u.id=b.user_id JOIN vehicles v ON v.id=b.vehicle_id WHERE b.shop_id=$1 AND b.status NOT IN ('requested','cancelled') GROUP BY u.id,u.name ORDER BY last_visit DESC LIMIT 200`, [shop.id])
  })
  app.get('/api/partner/reviews', async (req) => {
    const { shop } = await shopOf(req)
    return q(`SELECT r.*,b.title_ko,b.title_vi,b.code FROM reviews r JOIN bookings b ON b.id=r.booking_id WHERE r.shop_id=$1 AND r.status<>'hidden' ORDER BY r.created_at DESC LIMIT 100`, [shop.id])
  })
  app.post('/api/partner/reviews/:id/reply', async (req) => {
    const { shop } = await shopOf(req)
    const { reply } = z.object({ reply: text(1000, 1) }).parse(req.body)
    must(await one('UPDATE reviews SET reply=$3, replied_at=now() WHERE id=$1 AND shop_id=$2 RETURNING id', [idOf(req), shop.id, reply]))
    return { ok: true }
  })
}
