import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { acceptBy, carTitle, CHECK_TZ, vietQr } from '../../shared/check.ts'
import { alertAdmins, mailLater, type To } from '../alert.ts'
import { askMail, requestedMail } from '../mail.ts'
import { cfg, code, fail, localDate, must, notify, one, pool, q, settings, track, tx, type Db } from '../core.ts'
import { day, idOf, money, need, regionFor, text, uuid } from '../http.ts'
import { CHECK_ROW, checkEvents, checkSlots, lockCheck, memoOf, moneyOf, moveCheck, quote, refundFor, viewFor } from './bookings.ts'
import { consultsOf } from './consult.ts'
import { afterOf } from './after.ts'
import { LIVE_EXPERT } from './public.ts'

const order = z.object({
  key: z.string().min(8).max(64), expert_id: uuid, model_id: z.number().int(), 
  // 연식, 연료, 주행거리는 사려는 사람이 모르는 때가 많아 묻지 않는다. 전문가가 현장에서 적는다
  year: z.number().int().min(1980).max(2100).nullish(), fuel: z.enum(['gasoline', 'diesel', 'hybrid', 'ev', 'lpg']).nullish(), mileage: z.number().int().min(0).max(3_000_000).nullish(),
  listing_url: z.union([z.url({ protocol: /^https?$/ }).max(500), z.literal('')]).nullish(), region_id: z.number().int(), address: text(300, 5), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
  // 판매자 이름과 연락처는 이제 묻지 않는다. 화면을 새로 고치지 않은 앱이 보내는 값만 받는다
  seller_name: text(60).default(''), seller_phone: text(20).default(''), seller_agreed: z.literal(true), mode: z.enum(['accompany', 'proxy']), contract: z.boolean(),
  date: day, time: z.string().regex(/^\d\d:\d\d$/), notes: text(1000).default(''), expected_total: money,
})

/** 전에 적은 환불 계좌. 다시 적지 않게 채워 준다 */
const lastAccount = async (userId: string): Promise<string> => (await one(`SELECT refund_account FROM check_bookings WHERE user_id=$1 AND refund_account<>'' ORDER BY created_at DESC LIMIT 1`, [userId]))?.refund_account ?? ''

const at = (d: Date) => d.toLocaleString('en-GB', { timeZone: CHECK_TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '')

export default async function (app: FastifyInstance) {
  app.post('/api/check/bookings', async (req) => {
    const u = need(req)
    const b = order.parse(req.body)
    let told: { admins: To[]; pro: To[]; ask: Parameters<typeof askMail>[1] } | null = null
    const done = await tx(async (db) => {
      // 전문가 단위로 줄을 세워 같은 시간에 두 건이 들어가지 않게 한다
      await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['check:' + b.expert_id])
      const same = await one('SELECT id FROM check_bookings WHERE user_id=$1 AND idempotency_key=$2', [u.id, b.key], db)
      if (same) return { id: same.id }
      const s = await settings(db)
      if (s.check_open !== true || !s.check_bank) fail(409, 'check_not_open')
      const e = must(await one(`SELECT e.* FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1 AND ${LIVE_EXPERT}`, [b.expert_id], db), 'expert_unavailable')
      await regionFor('check', b.region_id, db)
      const p = await quote(db, { modelId: b.model_id, regionId: b.region_id, expertId: e.id, contract: b.contract })
      const m = must(await one('SELECT * FROM check_models WHERE id=$1', [b.model_id], db))
      if (e.excluded_classes.includes(p.class) || (m.ev && !e.ev)) fail(409, 'expert_unavailable')
      if (p.total !== b.expected_total) fail(409, 'price_changed')
      const slot = (await checkSlots(db, e, b.date)).find((x) => x.time === b.time)
      if (!slot?.free) return fail(409, 'slot_unavailable')
      const vehicle = { model_id: m.id, make: m.make, model: m.model, class: m.class, ev: m.ev, year: b.year ?? null, fuel: m.ev ? 'ev' : b.fuel ?? null, mileage: b.mileage ?? null }
      const row = {
        code: code('K'), user_id: u.id, expert_id: e.id, vehicle, listing_url: b.listing_url || null, region_id: b.region_id, address: b.address, lat: b.lat ?? null, lng: b.lng ?? null, seller_name: b.seller_name, seller_phone: b.seller_phone,
        mode: b.mode, contract: b.contract, notes: b.notes, slot_start: slot.start, slot_end: slot.end, price_inspection: p.inspection, price_regular: p.regular, price_contract: p.contract, travel_fee: p.travel, total: p.total,
        commission_rate: s.check_commission_rate, cancel_fee: s.check_cancel_fee, accept_by: acceptBy(new Date(), slot.start), idempotency_key: b.key, 
        // 전문가가 자기에게 신청한 것은 시험 예약이다. 매출, 통계, 평점에 넣지 않는다
        is_test: u.is_test || e.is_test || e.user_id === u.id,
      }
      const cols = Object.keys(row)
      const { id } = must(await one(`INSERT INTO check_bookings (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`, Object.values(row), db))
      await db.query(`INSERT INTO check_booking_events (booking_id,to_status,actor_id,actor_role) VALUES ($1,'requested',$2,'customer')`, [id, u.id])
      await track(db, 'check_requested', u, id)
      await notify(db, e.user_id, 'check_pro_requested', { code: row.code }, `/pro/bookings/${id}`)
      told = {
        admins: await alertAdmins(db, 'check_admin_requested', { code: row.code, car: carTitle(vehicle) }, `/admin/check/bookings?id=${id}`), pro: await q('SELECT email,lang FROM users WHERE id=$1', [e.user_id], db) as To[],
        ask: { code: row.code, car: carTitle(vehicle), when: at(slot.start), until: at(row.accept_by) },
      }
      return { id }
    })
    // 같은 요청이 다시 오면 told가 비어 있어 메일도 다시 가지 않는다
    const x = told as { admins: To[]; pro: To[]; ask: Parameters<typeof askMail>[1] } | null
    if (x) {
      mailLater(req, x.pro, (l) => askMail(l, x.ask, `${cfg.checkOrigin}/expert/bookings/${done.id}`))
      mailLater(req, x.admins, (l) => requestedMail(l, x.ask, `${cfg.checkOrigin}/admin/check/bookings?id=${done.id}`))
    }
    return done
  })
  app.get('/api/check/bookings', async (req) => (await q(`${CHECK_ROW} WHERE b.user_id=$1 ORDER BY b.created_at DESC LIMIT 100`, [need(req).id])).map((b) => viewFor(b, 'customer')))
  app.get('/api/check/bookings/:id', async (req) => {
    const b = must(await one(`${CHECK_ROW} WHERE b.id=$1 AND b.user_id=$2`, [idOf(req), need(req).id]))
    // 전문가 사정이나 시간 초과로 끝난 예약은 같은 조건으로 다시 찾게 한다
    const retry = b.status === 'cancelled' && !b.published_at && b.cancelled_by !== 'customer' ? { model: b.vehicle.model_id, region: b.region_id, date: localDate(b.slot_start, CHECK_TZ) } : null
    const money = await moneyOf(pool, b.id)
    const bank = b.status === 'accepted' ? (await settings()).check_bank as { bin: string; bank: string; account: string; name: string } | null : null
    const due = b.total - (money.paid - money.refunded), memo = memoOf(b)
    const payment = bank && { bank: bank.bank, account: bank.account, name: bank.name, amount: due, memo, qr: vietQr({ bin: bank.bin, account: bank.account, amount: due, memo }), pay_by: b.pay_by }
    return { booking: viewFor(b, 'customer'), events: await checkEvents(b.id), payment, money, retry, last_account: await lastAccount(b.user_id), ...await afterOf(b.id), ...await consultsOf(b.id) }
  })

  const mine = async (db: Db, userId: string, id: string) => {
    const b = await lockCheck(db, id)
    if (b.user_id !== userId) fail(404, 'not_found')
    return b
  }
  app.post('/api/check/bookings/:id/transfer-reported', async (req) => {
    const u = need(req)
    await tx(async (db) => {
      const b = await mine(db, u.id, idOf(req))
      if (b.status !== 'accepted') fail(409, 'invalid_transition')
      await db.query('UPDATE check_bookings SET transfer_reported_at=COALESCE(transfer_reported_at,now()) WHERE id=$1', [b.id])
      await track(db, 'check_transfer_reported', u, b.id)
    })
    return { ok: true }
  })
  app.get('/api/check/bookings/:id/cancel-preview', async (req) => {
    const b = must(await one('SELECT * FROM check_bookings WHERE id=$1 AND user_id=$2', [idOf(req), need(req).id]))
    return refundFor(pool, b, 'customer')
  })
  const account = text(200, 5)
  app.post('/api/check/bookings/:id/cancel', async (req) => {
    const u = need(req)
    const c = z.object({ reason: text(300).default(''), expected_refund: money, refund_account: account.optional() }).parse(req.body)
    await tx(async (db) => {
      const b = await mine(db, u.id, idOf(req))
      const { refund } = await refundFor(db, b, 'customer')
      // 확인하는 사이 환불 조건이 바뀌었으면 다시 보여 준다
      if (refund !== c.expected_refund) fail(409, 'refund_changed')
      if (refund > 0 && !c.refund_account) fail(400, 'refund_account_required')
      await moveCheck(db, b, 'cancelled', 'customer', u, { refund_due: refund, refund_account: c.refund_account ?? '' }, c.reason)
    })
    return { ok: true }
  })
  // 전문가 사정 취소, 불참, 늦은 입금처럼 고객이 취소하지 않은 환불은 계좌를 따로 받는다
  app.post('/api/check/bookings/:id/refund-account', async (req) => {
    const u = need(req)
    const { refund_account } = z.object({ refund_account: account }).parse(req.body)
    await tx(async (db) => {
      const b = await mine(db, u.id, idOf(req))
      if (b.refund_due <= 0 && !(b.status === 'cancelled' && b.transfer_reported_at)) fail(409, 'invalid_transition')
      await db.query('UPDATE check_bookings SET refund_account=$2 WHERE id=$1', [b.id, refund_account])
    })
    return { ok: true }
  })
}
