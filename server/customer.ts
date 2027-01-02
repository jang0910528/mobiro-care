import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { day, idOf, isCheck, need, text, uuid, regionFor } from './http.ts'
import { claimSlot, insertBooking, lockBooking, move, vehicleSnapshot, type User } from './bookings.ts'
import { checkOpen, code, type Db, digits, fail, localDate, must, notify, notifyShop, one, pool, q, type Row, settings, track, tx, NOTICE_HERE, NOTICE_APP, NOTICE_FOR } from './core.ts'
import { attach, fileIds, filesOf } from './files.ts'
import { DIST, PRICE } from './public.ts'

const vehicle = z.object({
  make: text(40, 1), model: text(60, 1), trim: text(60).default(''), year: z.number().int().min(1970).max(2100), fuel: z.enum(['gasoline', 'diesel', 'hybrid', 'ev', 'lpg']),
  plate: text(20, 3).transform((s) => s.toUpperCase()), mileage: z.number().int().min(0).max(3_000_000), vin: text(20).nullish().transform((v) => v || null),
  purchase_date: day.nullish(), last_service_date: day.nullish(), insurance_expiry: day.nullish(), inspection_expiry: day.nullish(), reminders: z.boolean().default(true), photo: uuid.nullish(),
})
const VCOLS = ['make', 'model', 'trim', 'year', 'fuel', 'plate', 'mileage', 'vin', 'purchase_date', 'last_service_date', 'insurance_expiry', 'inspection_expiry', 'reminders'] as const
const key = z.string().min(8).max(64)
const myVehicle = async (db: Db, u: User, id: string) => must(await one('SELECT * FROM vehicles WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL', [id, u.id], db), 'vehicle_not_found')
const myBooking = async (db: Db, u: User, id: string) => {
  const b = await lockBooking(db, id)
  if (b.user_id !== u.id) fail(404, 'not_found')
  return b
}

/** 정비 주기가 있는 항목의 다음 예정 거리·날짜 */
async function nextServices(vehicleId: string) {
  return q(`SELECT DISTINCT ON (c.id) c.id AS category_id, c.sort, r.date AS last_date, r.mileage AS last_mileage, r.mileage + c.interval_km AS next_km,
      (r.date + make_interval(months => c.interval_months))::date AS next_date
    FROM maintenance_records r JOIN categories c ON c.id=r.category_id WHERE r.vehicle_id=$1 AND (c.interval_km IS NOT NULL OR c.interval_months IS NOT NULL) ORDER BY c.id, r.date DESC, r.mileage DESC`, [vehicleId])
}

export async function sendToShops(db: Db, r: Row) {
  const s = await settings(db)
  const shops = await q(`SELECT s.id FROM shops s JOIN regions g ON g.id=$1 WHERE s.status='approved' AND NOT s.restricted AND s.country=g.country AND (s.category_ids='{}' OR $2=ANY(s.category_ids))
      AND (NOT $4 OR s.mobile_service) AND (s.region_id=g.id OR ${DIST('g.lat', 'g.lng')} <= $3)`, [r.region_id, r.category_id, s.bid_radius_km, r.mobile], db)
  for (const x of shops) await notifyShop(db, x.id, 'shop_new_request', { code: r.code }, `/requests/${r.id}`)
  return shops.length
}

/** CHECK가 열리면 구매 전 점검은 CHECK에서만 새로 받는다 */
async function notMoved(db: Db, category: number) {
  if (checkOpen(await settings(db)) && await one(`SELECT 1 FROM categories WHERE id=$1 AND slug='inspection'`, [category], db)) fail(409, 'moved_to_check')
}

export default async function (app: FastifyInstance) {
  // 예약용 차량
  app.get('/api/vehicles', async (req) => {
    const u = need(req)
    const rows = await q(`SELECT v.*, (SELECT f.id FROM files f WHERE f.kind='vehicle' AND f.ref_id=v.id ORDER BY created_at DESC LIMIT 1) AS photo FROM vehicles v WHERE user_id=$1 AND deleted_at IS NULL ORDER BY is_primary DESC, created_at`, [u.id])
    return Promise.all(rows.map(async (v) => ({ ...v, next: await nextServices(v.id) })))
  })
  app.post('/api/vehicles', async (req) => {
    const u = need(req)
    const b = vehicle.parse(req.body)
    return tx(async (db) => {
      await db.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [u.id])
      const n = must(await one('SELECT count(*) n FROM vehicles WHERE user_id=$1 AND deleted_at IS NULL', [u.id], db)).n
      if (n >= 20) fail(400, 'invalid_input')
      const v = must(await one(`INSERT INTO vehicles (user_id,is_primary,${VCOLS.join(',')}) VALUES ($1,$2,${VCOLS.map((_, i) => `$${i + 3}`).join(',')}) RETURNING *`, [u.id, n === 0, ...VCOLS.map((c) => b[c] ?? null)], db))
      if (b.photo) await attach(db, [b.photo], u.id, 'vehicle', v.id)
      await track(db, 'vehicle_added', u, v.id)
      return v
    })
  })
  app.put('/api/vehicles/:id', async (req) => {
    const u = need(req)
    const b = vehicle.parse(req.body)
    return tx(async (db) => {
      const v = await myVehicle(db, u, idOf(req))
      if (b.photo && !(await one('SELECT 1 FROM files WHERE id=$1 AND ref_id=$2', [b.photo, v.id], db))) await attach(db, [b.photo], u.id, 'vehicle', v.id)
      return one(`UPDATE vehicles SET ${VCOLS.map((c, i) => `${c}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`, [v.id, ...VCOLS.map((c) => b[c] ?? null)], db)
    })
  })
  app.post('/api/vehicles/:id/primary', async (req) => {
    const u = need(req)
    await tx(async (db) => {
      const v = await myVehicle(db, u, idOf(req))
      await db.query('UPDATE vehicles SET is_primary=false WHERE user_id=$1 AND is_primary', [u.id])
      await db.query('UPDATE vehicles SET is_primary=true WHERE id=$1', [v.id])
    })
    return { ok: true }
  })
  app.delete('/api/vehicles/:id', async (req) => {
    const u = need(req)
    await tx(async (db) => {
      const v = await myVehicle(db, u, idOf(req))
      if (await one(`SELECT 1 FROM bookings WHERE vehicle_id=$1 AND status NOT IN ('closed','cancelled','no_show')`, [v.id], db)) fail(409, 'active_bookings')
      await db.query('UPDATE vehicles SET deleted_at=now(), is_primary=false WHERE id=$1', [v.id])
      if (v.is_primary) await db.query('UPDATE vehicles SET is_primary=true WHERE id=(SELECT id FROM vehicles WHERE user_id=$1 AND deleted_at IS NULL ORDER BY created_at LIMIT 1)', [u.id])
    })
    return { ok: true }
  })
  app.get('/api/vehicles/:id/records', async (req) => {
    const u = need(req)
    const v = await myVehicle(pool, u, idOf(req))
    const records = await q('SELECT * FROM maintenance_records WHERE vehicle_id=$1 ORDER BY date DESC, mileage DESC', [v.id])
    return { records, total: records.reduce((a, r) => a + r.cost, 0) }
  })
  app.post('/api/vehicles/:id/records', async (req) => {
    const u = need(req)
    const b = z.object({ category_id: z.number().int(), date: day, mileage: z.number().int().min(0).max(3_000_000), cost: z.number().int().min(0).default(0), shop_name: text(80).default(''), note: text(300).default('') }).parse(req.body)
    return tx(async (db) => {
      const v = await myVehicle(db, u, idOf(req))
      if (b.mileage > v.mileage) await db.query('UPDATE vehicles SET mileage=$2 WHERE id=$1', [v.id, b.mileage])
      return one('INSERT INTO maintenance_records (vehicle_id,category_id,date,mileage,cost,shop_name,note) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [v.id, b.category_id, b.date, b.mileage, b.cost, b.shop_name, b.note], db)
    })
  })

  // 즉시 예약
  app.post('/api/bookings', async (req) => {
    const u = need(req)
    const b = z.object({ product_id: uuid, vehicle_id: uuid, options: z.array(z.number().int().min(0)).max(20).default([]), date: day, time: z.string().regex(/^\d\d:\d\d$/), notes: text(500).default(''), expected_total: z.number().int(), key }).parse(req.body)
    const again = await one('SELECT id FROM bookings WHERE user_id=$1 AND idempotency_key=$2', [u.id, b.key])
    if (again) return again
    return tx(async (db) => {
      const p = must(await one(`SELECT p.*, ${PRICE} AS sale_price FROM products p JOIN shops s ON s.id=p.shop_id JOIN countries c ON c.code=s.country WHERE p.id=$1 AND p.active AND p.deleted_at IS NULL`, [b.product_id], db), 'product_unavailable')
      if (p.price_type === 'quote') fail(400, 'quote_only')
      await notMoved(db, p.category_id)
      const v = await myVehicle(db, u, b.vehicle_id)
      const { shop, slot } = await claimSlot(db, p.shop_id, b.date, b.time, p.duration_min)
      const dup = await one('SELECT id FROM bookings WHERE user_id=$1 AND idempotency_key=$2', [u.id, b.key], db)
      if (dup) return dup
      const options = [...new Set(b.options)].map((i) => must(p.options[i], 'product_unavailable'))
      const total = options.reduce((a: number, o: Row) => a + o.price, p.sale_price)
      if (total !== b.expected_total) fail(409, 'price_changed') // 화면에 본 금액과 다르면 예약하지 않는다
      let booking = await insertBooking(db, u, {
        code: code('B'), kind: 'instant', user_id: u.id, shop_id: shop.id, vehicle_id: v.id, vehicle: vehicleSnapshot(v), category_id: p.category_id, product_id: p.id,
        title_ko: p.name_ko, title_vi: p.name_vi, options: JSON.stringify(options), notes: b.notes, currency: shop.currency, slot_start: slot.start, slot_end: slot.end, status: 'requested',
        checkin_code: digits(6), price_type: p.price_type, price_initial: total, price_approved: total, source: u.source, idempotency_key: b.key, is_test: u.is_test || shop.is_test,
      })
      if (shop.auto_confirm) booking = await move(db, booking, 'confirmed', 'system', null)
      return { id: booking.id }
    })
  })
  app.get('/api/bookings', async (req) => {
    const u = need(req)
    return q(`SELECT b.id,b.code,b.kind,b.title_ko,b.title_vi,b.status,b.slot_start,b.price_approved,b.price_final,b.currency,b.category_id,s.name AS shop_name,v.plate,c.timezone FROM bookings b JOIN shops s ON s.id=b.shop_id JOIN countries c ON c.code=s.country JOIN vehicles v ON v.id=b.vehicle_id WHERE b.user_id=$1 ORDER BY b.created_at DESC LIMIT 100`, [u.id])
  })
  app.get('/api/bookings/:id', async (req) => {
    const u = need(req)
    const b = must(await one(`SELECT b.*, s.name AS shop_name, s.address, s.phone AS shop_phone, s.lat, s.lng, c.timezone, v.plate FROM bookings b JOIN shops s ON s.id=b.shop_id JOIN countries c ON c.code=s.country JOIN vehicles v ON v.id=b.vehicle_id WHERE b.id=$1 AND b.user_id=$2`, [idOf(req), u.id]))
    const { commission_tiers, idempotency_key, checkin_attempts, ...booking } = b
    return {
      booking, events: await q('SELECT from_status,to_status,actor_role,note,at FROM booking_events WHERE booking_id=$1 ORDER BY id', [b.id]),
      extras: await Promise.all((await q('SELECT * FROM extra_quotes WHERE booking_id=$1 ORDER BY created_at', [b.id])).map(async (e) => ({ ...e, files: await filesOf('extra', e.id) }))),
      receipts: await filesOf('receipt', b.id), review: await one('SELECT * FROM reviews WHERE booking_id=$1', [b.id]),
    }
  })
  app.post('/api/bookings/:id/cancel', async (req) => {
    const u = need(req)
    const { reason } = z.object({ reason: text(300).default('') }).parse(req.body)
    await tx(async (db) => move(db, await myBooking(db, u, idOf(req)), 'cancelled', 'customer', u, { cancel_reason: reason }, reason))
    return { ok: true }
  })
  app.post('/api/bookings/:id/extras/:extra', async (req) => {
    const u = need(req)
    const { approve } = z.object({ approve: z.boolean() }).parse(req.body)
    const extra = uuid.parse((req.params as any).extra)
    await tx(async (db) => {
      const b = await myBooking(db, u, idOf(req))
      const e = must(await one(`UPDATE extra_quotes SET status=$3, decided_by=$4, decided_at=now() WHERE id=$1 AND booking_id=$2 AND status='pending' RETURNING *`, [extra, b.id, approve ? 'approved' : 'rejected', u.id], db), 'already_decided')
      await move(db, b, 'in_repair', 'customer', u, approve ? { price_approved: b.price_approved + e.parts + e.labor } : {}, approve ? 'extra_approved' : 'extra_rejected')
      await notifyShop(db, b.shop_id, approve ? 'shop_extra_approved' : 'shop_extra_rejected', { code: b.code }, `/bookings/${b.id}`)
    })
    return { ok: true }
  })
  app.post('/api/bookings/:id/confirm-payment', async (req) => {
    const u = need(req)
    await tx(async (db) => {
      const b = await myBooking(db, u, idOf(req))
      if (b.status !== 'closed') await move(db, b, 'closed', 'customer', u)
    })
    return { ok: true }
  })
  app.post('/api/bookings/:id/dispute', async (req) => {
    const u = need(req)
    const { reason } = z.object({ reason: text(1000, 5) }).parse(req.body)
    await tx(async (db) => {
      const b = await myBooking(db, u, idOf(req))
      if (b.closed_at && Date.now() - b.closed_at.getTime() > 7 * 864e5) fail(409, 'dispute_window_closed')
      await move(db, b, 'disputed', 'customer', u, { dispute_reason: reason, dispute_from: b.status }, reason)
    })
    return { ok: true }
  })
  app.post('/api/bookings/:id/review', async (req) => {
    const u = need(req)
    const star = z.number().int().min(1).max(5)
    const r = z.object({ price: star, quality: star, kindness: star, punctual: star, clean: star, overall: star, body: text(1000).default(''), files: fileIds }).parse(req.body)
    return tx(async (db) => {
      const b = await myBooking(db, u, idOf(req))
      if (b.status !== 'closed') fail(409, 'review_not_allowed')
      const rv = must(await one('INSERT INTO reviews (booking_id,shop_id,user_id,price,quality,kindness,punctual,clean,overall,body) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [b.id, b.shop_id, u.id, r.price, r.quality, r.kindness, r.punctual, r.clean, r.overall, r.body], db))
      await attach(db, r.files, u.id, 'review', rv.id)
      await track(db, 'review_created', u, b.id)
      await notifyShop(db, b.shop_id, 'shop_new_review', { code: b.code }, '/reviews')
      return rv
    })
  })
  app.post('/api/reviews/:id/report', async (req) => {
    need(req)
    const { reason } = z.object({ reason: text(300, 2) }).parse(req.body)
    await q(`UPDATE reviews SET status='reported', report_reason=$2 WHERE id=$1 AND status='visible'`, [idOf(req), reason])
    return { ok: true }
  })

  // 비교견적
  app.post('/api/quote-requests', async (req) => {
    const u = need(req)
    const b = z.object({ vehicle_id: uuid, region_id: z.number().int(), category_id: z.number().int(), items: text(300, 2), symptom: text(2000).default(''), since: text(100).default(''), desired_date: day.nullish(), mobile: z.boolean().default(false), notes: text(1000).default(''), files: fileIds, mileage: z.number().int().min(0).max(3_000_000).optional(), parent_id: uuid.nullish(), key }).parse(req.body)
    await regionFor('care', b.region_id)
    const again = await one('SELECT id FROM quote_requests WHERE user_id=$1 AND idempotency_key=$2', [u.id, b.key])
    if (again) return again
    return tx(async (db) => {
      await notMoved(db, b.category_id)
      const v = await myVehicle(db, u, b.vehicle_id)
      if (b.mileage && b.mileage > v.mileage) {
        await db.query('UPDATE vehicles SET mileage=$2 WHERE id=$1', [v.id, b.mileage])
        v.mileage = b.mileage
      }
      must(await one('SELECT 1 FROM categories WHERE id=$1 AND active AND deleted_at IS NULL', [b.category_id], db))
      if (b.parent_id) must(await one('SELECT 1 FROM quote_requests WHERE id=$1 AND user_id=$2', [b.parent_id, u.id], db))
      const s = await settings(db)
      const r = must(await one(`INSERT INTO quote_requests (code,user_id,vehicle_id,vehicle,region_id,category_id,items,symptom,since,desired_date,mobile,notes,closes_at,parent_id,idempotency_key,is_test)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now()+$13::int*interval '1 minute',$14,$15,$16) RETURNING *`,
        [code('Q'), u.id, v.id, vehicleSnapshot(v), b.region_id, b.category_id, b.items, b.symptom, b.since, b.desired_date ?? null, b.mobile, b.notes, s.bid_window_minutes, b.parent_id ?? null, b.key, u.is_test], db))
      await attach(db, b.files, u.id, 'quote', r.id)
      const shops = await sendToShops(db, r)
      await track(db, 'quote_requested', u, r.id, { shops })
      return { id: r.id }
    })
  })
  const PHASE = `CASE WHEN r.status='open' AND r.closes_at<=now() THEN 'closed_waiting' WHEN r.status='open' AND EXISTS (SELECT 1 FROM bids x WHERE x.request_id=r.id) THEN 'receiving' ELSE r.status END AS phase`
  app.get('/api/quote-requests', async (req) => {
    const u = need(req)
    return q(`SELECT r.id,r.code,r.items,r.category_id,r.status,${PHASE},r.closes_at,r.created_at,v.plate,(SELECT count(*) FROM bids b WHERE b.request_id=r.id) AS bids,(SELECT min(total) FROM bids b WHERE b.request_id=r.id) AS lowest FROM quote_requests r JOIN vehicles v ON v.id=r.vehicle_id WHERE r.user_id=$1 ORDER BY r.created_at DESC LIMIT 50`, [u.id])
  })
  app.get('/api/quote-requests/:id', async (req) => {
    const u = need(req)
    const r = must(await one(`SELECT r.*, ${PHASE}, v.plate, c.currency, c.timezone FROM quote_requests r JOIN vehicles v ON v.id=r.vehicle_id JOIN regions g ON g.id=r.region_id JOIN countries c ON c.code=g.country WHERE r.id=$1 AND r.user_id=$2`, [idOf(req), u.id]))
    return {
      request: r, files: await filesOf('quote', r.id),
      notified: must(await one(`SELECT count(DISTINCT m.shop_id) n FROM notifications n JOIN shop_members m ON m.user_id=n.user_id WHERE n.link=$1`, [`/requests/${r.id}`])).n,
      bids: await q(`SELECT b.*, s.name AS shop_name, s.verified, ${DIST('g.lat', 'g.lng')} AS km, (SELECT round(avg(overall),1) FROM reviews x WHERE x.shop_id=s.id AND x.status<>'hidden') AS rating, (SELECT count(*) FROM reviews x WHERE x.shop_id=s.id AND x.status<>'hidden') AS reviews
        FROM bids b JOIN shops s ON s.id=b.shop_id JOIN regions g ON g.id=$2 WHERE b.request_id=$1 AND s.status='approved' ORDER BY b.total`, [r.id, r.region_id]),
      booking: await one('SELECT id FROM bookings WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1', [r.id]),
    }
  })
  app.post('/api/quote-requests/:id/select', async (req) => {
    const u = need(req)
    const b = z.object({ bid_id: uuid, date: day, time: z.string().regex(/^\d\d:\d\d$/), expected_total: z.number().int() }).parse(req.body)
    return tx(async (db) => {
      const r = must(await one('SELECT * FROM quote_requests WHERE id=$1 AND user_id=$2 FOR UPDATE', [idOf(req), u.id], db))
      const old = await one('SELECT id FROM bookings WHERE bid_id=$1', [b.bid_id], db)
      if (old && r.status === 'selected') return old
      if (r.status !== 'open') fail(409, 'request_closed') // 마감 후에도 받은 견적은 유효기간 안에서 선택 가능
      const bid = must(await one('SELECT * FROM bids WHERE id=$1 AND request_id=$2 FOR UPDATE', [b.bid_id, r.id], db))
      if (bid.total !== b.expected_total) fail(409, 'price_changed')
      const { shop, slot } = await claimSlot(db, bid.shop_id, b.date, b.time, 60)
      if (bid.valid_until < localDate(new Date(), shop.timezone)) fail(409, 'bid_expired')
      if (b.date < bid.available_from) fail(400, 'slot_unavailable')
      await db.query(`UPDATE quote_requests SET status='selected' WHERE id=$1`, [r.id])
      await db.query(`UPDATE bids SET status=CASE WHEN id=$2 THEN 'selected' ELSE 'not_selected' END WHERE request_id=$1`, [r.id, bid.id])
      const v = must(await one('SELECT * FROM vehicles WHERE id=$1', [r.vehicle_id], db))
      let booking = await insertBooking(db, u, {
        code: code('B'), kind: 'quote', user_id: u.id, shop_id: shop.id, vehicle_id: v.id, vehicle: vehicleSnapshot(v), category_id: r.category_id, request_id: r.id, bid_id: bid.id,
        title_ko: r.items, title_vi: r.items, notes: r.notes, currency: shop.currency, slot_start: slot.start, slot_end: slot.end, status: 'requested',
        checkin_code: digits(6), price_type: 'estimate', price_initial: bid.total, price_approved: bid.total, source: u.source, idempotency_key: 'bid:' + bid.id, is_test: u.is_test || shop.is_test,
      })
      await track(db, 'quote_selected', u, r.id)
      if (shop.auto_confirm) booking = await move(db, booking, 'confirmed', 'system', null)
      return { id: booking.id }
    })
  })
  app.post('/api/quote-requests/:id/cancel', async (req) => {
    const u = need(req)
    must(await one(`UPDATE quote_requests SET status='cancelled' WHERE id=$1 AND user_id=$2 AND status='open' RETURNING id`, [idOf(req), u.id]), 'request_closed')
    return { ok: true }
  })

  // 문의·알림
  app.get('/api/inquiries', async (req) => q('SELECT id,ref_code,body,status,reply,replied_at,created_at FROM inquiries WHERE user_id=$1 ORDER BY created_at DESC', [need(req).id]))
  app.post('/api/inquiries', async (req) => {
    const u = need(req)
    const b = z.object({ ref_code: text(20).transform((s) => s.toUpperCase()).default(''), body: text(2000, 5) }).parse(req.body)
    if (b.ref_code) must(await one(`SELECT 1 FROM bookings b WHERE code=$1 AND (user_id=$2 OR EXISTS (SELECT 1 FROM shop_members m WHERE m.shop_id=b.shop_id AND m.user_id=$2)) UNION SELECT 1 FROM quote_requests WHERE code=$1 AND user_id=$2
      UNION SELECT 1 FROM check_bookings b JOIN check_experts e ON e.id=b.expert_id WHERE b.code=$1 AND $2 IN (b.user_id,e.user_id)`, [b.ref_code, u.id]), 'code_not_found')
    return one('INSERT INTO inquiries (user_id,ref_code,body) VALUES ($1,$2,$3) RETURNING id', [u.id, b.ref_code || null, b.body])
  })
  app.get('/api/notifications', async (req) => q(`SELECT id,type,params,link,read_at,created_at FROM notifications WHERE user_id=$1 AND ${NOTICE_HERE('$2')} AND ${NOTICE_FOR('$3')} ORDER BY id DESC LIMIT 60`, [need(req).id, isCheck(req), NOTICE_APP.parse((req.query as any).app) ?? null]))
  // id는 알림 하나, link는 그 화면을 가리키는 알림. 둘 다 없으면 모두 읽음
  app.post('/api/notifications/read', async (req) => {
    const x = z.object({ app: NOTICE_APP, id: z.coerce.number().int().positive().optional(), link: z.string().min(1).max(300).optional() }).parse(req.body ?? {})
    await q(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL AND ${NOTICE_HERE('$2')} AND ${NOTICE_FOR('$3')} AND ($4::bigint IS NULL OR id=$4) AND ($5::text IS NULL OR split_part(link,'#',1)=$5)`, [need(req).id, isCheck(req), x.app ?? null, x.id ?? null, x.link ?? null])
    return { ok: true }
  })
}

/** 1분마다 실행. 같은 알림은 dedupe_key로 한 번만 나간다. */
export async function runJobs() {
  await tx(async (db) => {
    if (!(await one('SELECT pg_try_advisory_xact_lock(7002) ok', [], db))!.ok) return
    const s = await settings(db)
    for (const r of await q(`SELECT * FROM quote_requests r WHERE status='open' AND closes_at BETWEEN now() AND now()+interval '15 minutes' AND EXISTS (SELECT 1 FROM bids WHERE request_id=r.id)`, [], db))
      await notify(db, r.user_id, 'quote_closing', { code: r.code }, `/quotes/${r.id}`, `closing:${r.id}`)
    for (const r of await q(`SELECT r.*, (SELECT count(*) FROM bids WHERE request_id=r.id) n FROM quote_requests r WHERE status='open' AND closes_at<now() AND closes_at>now()-interval '1 day'`, [], db))
      await notify(db, r.user_id, r.n ? 'quote_choose' : 'quote_no_bids', { code: r.code, count: r.n }, `/quotes/${r.id}`, `closed:${r.id}`)
    // 받은 견적이 없거나 모두 유효기간이 지난 요청은 만료
    await db.query(`UPDATE quote_requests r SET status='expired' WHERE status='open' AND closes_at<now() AND NOT EXISTS (SELECT 1 FROM bids WHERE request_id=r.id AND valid_until>=CURRENT_DATE)`)
    for (const b of await q(`SELECT * FROM bookings WHERE status='confirmed' AND slot_start BETWEEN now() AND now()+interval '24 hours'`, [], db))
      await notify(db, b.user_id, 'visit_reminder', { code: b.code }, `/bookings/${b.id}`, `visit:${b.id}`)
    // 고객이 확인하지 않아도 정해진 시간 뒤 거래를 완료해 수수료가 누락되지 않게 한다
    for (const { id } of await q(`SELECT id FROM bookings WHERE status='paid' AND paid_at < now()-$1::int*interval '1 hour'`, [s.auto_close_hours], db)) {
      const b = await lockBooking(db, id)
      if (b.status === 'paid') await move(db, b, 'closed', 'system', null, {}, 'auto_closed')
    }
    for (const b of await q(`SELECT * FROM bookings WHERE status='confirmed' AND slot_start < now()-$1::int*interval '1 hour'`, [s.overdue_visit_hours], db))
      await notifyShop(db, b.shop_id, 'shop_visit_overdue', { code: b.code }, `/bookings/${b.id}`, `overdue:${b.id}`)
    for (const r of await q(`SELECT * FROM (SELECT DISTINCT ON (r.vehicle_id,r.category_id) v.id,v.user_id,v.plate,v.mileage,r.id AS rec,r.category_id,c.name_ko,c.name_vi,(r.date+make_interval(months=>c.interval_months))::date AS due,r.mileage+c.interval_km AS km
        FROM maintenance_records r JOIN vehicles v ON v.id=r.vehicle_id JOIN categories c ON c.id=r.category_id WHERE v.deleted_at IS NULL AND v.reminders ORDER BY r.vehicle_id,r.category_id,r.date DESC,r.mileage DESC) t
        WHERE due<=CURRENT_DATE+14 OR km<=mileage+300`, [], db))
      await notify(db, r.user_id, 'service_due', { plate: r.plate, service_ko: r.name_ko, service_vi: r.name_vi }, `/gara?category=${r.category_id}`, `service:${r.rec}`)
    for (const c of await q(`SELECT c.*, b.code FROM commissions c JOIN bookings b ON b.id=c.booking_id WHERE c.status='due' AND due_date<CURRENT_DATE`, [], db))
      await notifyShop(db, c.shop_id, 'shop_commission_overdue', { code: c.code }, '/settlement', `commission:${c.id}`)
    await db.query(`DELETE FROM login_attempts WHERE at<now()-interval '1 day'`)
    await db.query(`DELETE FROM otp_codes WHERE created_at<now()-interval '7 days'`)
    await db.query('DELETE FROM zalo_links WHERE expires_at<now()')
    await db.query('DELETE FROM zalo_handoffs WHERE expires_at<now()')
  })
}
