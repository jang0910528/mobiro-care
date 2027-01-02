import { proAgreed } from './terms.ts'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { User } from '../bookings.ts'
import { audit, localDate, must, fail, notify, one, pool, q, settings, tx, type Db, type Row } from '../core.ts'
import { CHECK_CLASSES, CHECK_OPEN_CONTACT, CHECK_TZ, PAY_STATES, payBy } from '../../shared/check.ts'
import { filesOf } from '../files.ts'
import { day, idOf, money, need, needElevated, span, text, uuid, inSpan } from '../http.ts'
import { addLedger, CHECK_ROW, checkEvents, DISPUTE_STEP, lockCheck, moneyOf, moveCheck, netPaid, PAY_STATE, PROMO, viewFor } from './bookings.ts'
import { afterOf } from './after.ts'
import { aiTodo } from './ai.ts'
import { consultTodo } from './consult.ts'
import { expertRegions } from './expert.ts'
import { KINDS, LIVE, TEST } from './members.ts'
import { STATS } from './public.ts'
import { guardPaid, payoutTodo, payOf } from './payouts.ts'
import { sharesOf } from './share.ts'
import { BODIES } from '../../shared/showroom.ts'

const A = ['admin', 'super_admin']
const region = z.coerce.number().int().optional()
const filters = z.object({ q: z.string().max(80).default(''), status: z.string().max(200).default('') })
/** 고객에게 안내하는 회사 계좌. 입금을 등록할 때 미리 채운다 */
const ourAccount = async (db: Db): Promise<string> => { const b = (await settings(db)).check_bank as Row | null; return b ? `${b.bank} ${b.account} ${b.name}` : '' }
/** +84901234567 → +84 901 *** 567 */
export const hidePhone = (v: string): string => { const [, cc = '', n] = /^(\+84|\+82)?(.*)$/.exec(v.replace(/[\s.-]/g, ''))!; return [cc, n.slice(0, 3), '***', n.length > 6 ? n.slice(-3) : ''].filter(Boolean).join(' ') }
const like = (s: string) => (s ? `%${s.replace(/[%_\\]/g, '\\$&')}%` : null)

/** 관리자가 처리해야 하는 예약. 건수와 목록이 같은 조건을 쓴다 */
/** 취소로 끝난 시험 예약은 실제로 오간 돈이 아니라 할 일로 세지 않는다 */
const REAL = `NOT (b.is_test AND b.status IN ('cancelled','no_show'))`
const TODO = {
  payments: `b.transfer_reported_at IS NOT NULL AND ${REAL}`, // 확인하면 비운다. 신고 뒤 취소된 예약도 확인할 때까지 남는다
  refunds: `b.refund_due>0 AND ${REAL}`,
  overdue: `b.status='confirmed' AND b.slot_start<now()-interval '30 minutes'`,
  report_late: `(b.status='reporting' AND EXISTS (SELECT 1 FROM check_inspections i WHERE i.booking_id=b.id AND i.report_due<now())) OR (b.status='inspecting' AND b.slot_end<now()-interval '24 hours')`,
  disputes: `b.status='disputed' AND EXISTS (SELECT 1 FROM check_disputes d WHERE d.booking_id=b.id AND ${DISPUTE_STEP}='admin')`,
  suspended_with_bookings: `b.status IN ('requested','accepted','confirmed') AND b.expert_id IN (SELECT id FROM check_experts WHERE status='suspended')`,
}

export default async function (app: FastifyInstance) {
  app.get('/api/admin/check/todo', async (req) => {
    need(req, ...A)
    return { ...await one(`SELECT (SELECT count(*) FROM check_experts WHERE status IN ('applied','reviewing')) AS experts, (SELECT count(*) FROM check_reviews WHERE status='reported') AS reviews, ${Object.entries(TODO).map(([k, w]) => `count(*) FILTER (WHERE ${w}) AS ${k}`).join(', ')} FROM check_bookings b`), ...await payoutTodo(), ...await consultTodo(), ...await aiTodo() }
  })
  // all=1이면 전문가로 가입만 하고 신청서를 내지 않은 사람(unfinished)도 함께 준다. 목록의 연락처는 가운데를 가리고, 전체 번호는 열람 기록이 남는 상세에서만 준다
  const PLEDGED = `EXISTS (SELECT 1 FROM consents c WHERE c.user_id=x.uid AND c.type='pro_pledge' AND c.granted)`
  app.get('/api/admin/check/experts', async (req) => {
    need(req, ...A)
    const f = filters.extend({ region, ev: z.enum(['1', '0']).optional(), pledge: z.enum(['1', '0']).optional(), all: z.literal('1').optional() }).parse(req.query)
    return (await q(`WITH x AS (
        SELECT e.id,u.id AS uid,u.name,u.phone,u.contact_phone,e.status,e.career_years,e.ev,e.is_test,e.created_at FROM check_experts e JOIN users u ON u.id=e.user_id
        UNION ALL SELECT u.id,u.id,u.name,u.phone,u.contact_phone,'unfinished',NULL,NULL,u.is_test,u.created_at FROM users u WHERE ${LIVE} AND ${KINDS.unfinished})
      SELECT id,name,coalesce(phone,contact_phone) AS phone,status,career_years,is_test,created_at,${PLEDGED} AS pledged,
        (SELECT array_agg(g.name_vi ORDER BY g.sort) FROM check_expert_regions r JOIN regions g ON g.id=r.region_id WHERE r.expert_id=x.id) AS regions,
        (SELECT p.id FROM files p WHERE p.kind='expert_photo' AND p.ref_id=x.id ORDER BY p.created_at DESC LIMIT 1) AS photo
      FROM x WHERE ($1::text IS NULL OR name ILIKE $1 OR phone ILIKE $1 OR contact_phone ILIKE $1) AND (status=ANY(string_to_array($2,',')) OR ($2='' AND ($5 OR status<>'unfinished')))
        AND ($3::int IS NULL OR EXISTS (SELECT 1 FROM check_expert_regions r WHERE r.expert_id=x.id AND r.region_id=$3)) AND ($4::bool IS NULL OR ev=$4) AND ($6::bool IS NULL OR ${PLEDGED}=$6)
      ORDER BY created_at DESC,id LIMIT 300`, [like(f.q), f.status, f.region ?? null, f.ev ? f.ev === '1' : null, f.all === '1', f.pledge ? f.pledge === '1' : null])).map((e) => ({ ...e, phone: e.phone && hidePhone(e.phone) }))
  })
  app.get('/api/admin/check/experts/counts', async (req) => {
    need(req, ...A)
    const n = must(await one(`SELECT count(*)::int AS experts,count(*) FILTER (WHERE status IN ('applied','reviewing'))::int AS waiting,count(*) FILTER (WHERE status='approved')::int AS approved,(SELECT count(*)::int FROM users u WHERE ${LIVE} AND ${KINDS.unfinished}) AS unfinished FROM check_experts`))
    return { all: n.experts + n.unfinished, waiting: n.waiting, approved: n.approved, unfinished: n.unfinished }
  })
  app.get('/api/admin/check/experts/:id', async (req) => {
    const u = need(req, ...A)
    const e = must(await one(`SELECT e.*, u.name, coalesce(u.phone,u.contact_phone) AS phone,(e.is_test OR ${TEST}) AS uncounted,EXISTS (SELECT 1 FROM check_member_tests x WHERE x.user_id=u.id) AS marked FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.id=$1`, [idOf(req)]))
    const { stats } = must(await one(`SELECT ${STATS} FROM check_experts e WHERE e.id=$1`, [e.id]))
    await audit(pool, u.id, 'pii.read_expert', e.id, {}, req.ip)
    return {
      expert: e, stats, agreed: await proAgreed(e.user_id), regions: await expertRegions(e.id), certs: await filesOf('expert_cert', e.id), docs: await filesOf('expert_doc', e.id), photos: await filesOf('expert_photo', e.id),
      history: await q(`SELECT a.action,a.detail,a.at,u.name AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id WHERE target=$1 AND action LIKE 'check_expert.%' ORDER BY a.id DESC LIMIT 50`, [e.id]),
    }
  })
  app.post('/api/admin/check/experts/:id', async (req) => {
    const u = need(req, ...A)
    const b = z.object({ status: z.enum(['reviewing', 'needs_info', 'approved', 'rejected', 'suspended']), note: text(1000).default('') }).parse(req.body)
    if (['needs_info', 'rejected', 'suspended'].includes(b.status) && !b.note) fail(400, 'reason_required')
    await tx(async (db) => {
      const e = must(await one('SELECT * FROM check_experts WHERE id=$1 FOR UPDATE', [idOf(req)], db))
      await db.query(`UPDATE check_experts SET status=$2, review_note=$3, approved_at=CASE WHEN $2='approved' THEN COALESCE(approved_at,now()) ELSE approved_at END WHERE id=$1`, [e.id, b.status, b.note])
      await audit(db, u.id, 'check_expert.review', e.id, { before: e.status, after: b.status, note: b.note }, req.ip)
      // 활동 지역과 시간을 아직 안 적은 사람은 승인 알림에서 바로 예약 탭의 입력 양식으로 간다
      const setup = b.status === 'approved' && !(Object.keys(e.hours).length && await one('SELECT 1 FROM check_expert_regions WHERE expert_id=$1', [e.id], db))
      if (b.status !== e.status) await notify(db, e.user_id, setup ? 'check_expert_approved_setup' : `check_expert_${b.status}`, { note: b.note }, setup ? '/pro/bookings' : '/pro')
    })
    return { ok: true }
  })

  // 가격과 차종
  app.get('/api/admin/check/prices', async (req) => {
    need(req, ...A)
    const s = await settings()
    return { promo: { on: s.check_promo_on === true, until: s.check_promo_until ?? null, live: must(await one(`SELECT ${PROMO} AS live`)).live }, classes: await q('SELECT * FROM check_classes ORDER BY sort'), models: await q('SELECT * FROM check_models ORDER BY sort, make, model') }
  })
  app.put('/api/admin/check/classes/:code', async (req) => {
    const u = needElevated(req, ...A)
    const code = z.enum(CHECK_CLASSES).parse((req.params as any).code)
    const { price, regular_price } = z.object({ price: money.min(1).nullable(), regular_price: money.min(1).nullable().optional() }).parse(req.body)
    await tx(async (db) => {
      const before = must(await one('SELECT price,regular_price FROM check_classes WHERE code=$1 FOR UPDATE', [code], db))
      const regular = price == null ? null : regular_price === undefined ? before.regular_price : regular_price
      if (regular != null && regular < price!) fail(400, 'regular_below')
      await db.query('UPDATE check_classes SET price=$2, regular_price=$3 WHERE code=$1', [code, price, regular])
      if (price == null && (await settings(db)).check_open && !await one('SELECT 1 FROM check_classes WHERE price IS NOT NULL', [], db)) fail(409, 'check_not_ready')
      await audit(db, u.id, 'check_price.update', code, { before, after: { price, regular_price: regular } }, req.ip)
    })
    return { ok: true }
  })
  // 할인을 켜고 끄고, 마지막 날을 정한다. 끄거나 마지막 날이 지나면 새 예약은 정상가다
  app.put('/api/admin/check/promo', async (req) => {
    const u = needElevated(req, ...A), b = z.object({ on: z.boolean(), until: day.nullable() }).parse(req.body)
    if (b.on && b.until && b.until < localDate(new Date(), CHECK_TZ)) fail(400, 'promo_past')
    await tx(async (db) => {
      const s = await settings(db)
      for (const [k, v] of [['check_promo_on', b.on], ['check_promo_until', b.until]] as const) await db.query('INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)])
      await audit(db, u.id, 'check_promo.update', 'promo', { before: { on: s.check_promo_on ?? false, until: s.check_promo_until ?? null }, after: b }, req.ip)
    })
    return { ok: true }
  })
  const model = z.object({ make: text(40, 1), model: text(60, 1), class: z.enum(CHECK_CLASSES), ev: z.boolean(), active: z.boolean(), body: z.enum(BODIES).nullish() })
  app.post('/api/admin/check/models', async (req) => {
    const u = need(req, ...A)
    const b = model.parse(req.body)
    const m = must(await one('INSERT INTO check_models (make,model,class,ev,active,body) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [b.make, b.model, b.class, b.ev, b.active, b.body ?? null]))
    await audit(pool, u.id, 'check_model.create', String(m.id), b, req.ip)
    return m
  })
  app.put('/api/admin/check/models/:id', async (req) => {
    const u = need(req, ...A)
    const id = z.coerce.number().int().parse((req.params as any).id)
    const b = model.parse(req.body)
    must(await one('UPDATE check_models SET make=$2,model=$3,class=$4,ev=$5,active=$6,body=$7 WHERE id=$1 RETURNING id', [id, b.make, b.model, b.class, b.ev, b.active, b.body ?? null]))
    await audit(pool, u.id, 'check_model.update', String(id), b, req.ip)
    return { ok: true }
  })

  // 예약
  app.get('/api/admin/check/bookings', async (req) => {
    need(req, ...A)
    const f = filters.extend({ todo: z.enum(Object.keys(TODO) as [keyof typeof TODO]).optional(), ...span, by: z.enum(['created', 'slot']).default('created'), pay: z.enum(PAY_STATES).optional(), region, expert: uuid.optional(), real: z.string().optional(), mode: z.enum(['accompany', 'proxy']).optional() }).parse(req.query)
    return q(`SELECT b.id,b.code,b.status,b.mode,b.slot_start,b.total,b.refund_due,b.transfer_reported_at,b.vehicle,(SELECT (i.vehicle->>'year')::int FROM check_inspections i WHERE i.booking_id=b.id AND i.published_at IS NOT NULL) AS seen_year,b.is_test,${PAY_STATE} AS pay,cu.name AS customer,eu.name AS expert,e.status AS expert_status,g.name_ko AS region_ko,g.name_vi AS region_vi
      FROM check_bookings b JOIN users cu ON cu.id=b.user_id JOIN check_experts e ON e.id=b.expert_id JOIN users eu ON eu.id=e.user_id JOIN regions g ON g.id=b.region_id
      WHERE ($1::text IS NULL OR replace(b.code,'-','') ILIKE replace($1,'-','') OR cu.name ILIKE $1 OR eu.name ILIKE $1 OR cu.phone ILIKE $1 OR cu.contact_phone ILIKE $1 OR eu.phone ILIKE $1 OR eu.contact_phone ILIKE $1) AND ($2='' OR b.status=ANY(string_to_array($2,','))) AND (${f.todo ? TODO[f.todo] : 'true'})
        AND ${inSpan(f.by === 'slot' ? 'b.slot_start' : 'b.created_at', 3, 4)} AND ($5::text IS NULL OR ${PAY_STATE}=$5) AND ($6::int IS NULL OR b.region_id=$6) AND ($7::uuid IS NULL OR b.expert_id=$7) AND (NOT $8::bool OR NOT b.is_test) AND ($9::text IS NULL OR b.mode=$9)
      ORDER BY b.created_at DESC LIMIT 300`, [like(f.q), f.status, f.from, f.to, f.pay ?? null, f.region ?? null, f.expert ?? null, f.real === '1', f.mode ?? null])
  })
  app.get('/api/admin/check/bookings/counts', async (req) => {
    need(req, ...A)
    return one(`SELECT count(*)::int AS "all",count(*) FILTER (WHERE status IN ('requested','accepted'))::int AS "new",count(*) FILTER (WHERE status IN ('confirmed','inspecting','reporting','disputed'))::int AS work,count(*) FILTER (WHERE status='completed')::int AS done,count(*) FILTER (WHERE status IN ('cancelled','no_show'))::int AS off FROM check_bookings`)
  })
  app.get('/api/admin/check/bookings/:id', async (req) => {
    const u = need(req, ...A)
    const b = must(await one(`${CHECK_ROW} WHERE b.id=$1`, [idOf(req)]))
    await audit(pool, u.id, 'pii.read_check_booking', b.id, {}, req.ip)
    return { booking: viewFor(b, 'admin'), events: await checkEvents(b.id), money: await moneyOf(pool, b.id), pay: await payOf(pool, b.id), shares: await sharesOf(b.id), bank: await ourAccount(pool), ...await afterOf(b.id), agreed: await one('SELECT count(*)::int AS n, max(at) AS at FROM consents WHERE booking_id=$1 AND granted', [b.id]),
      ledger: await q('SELECT l.*, u.name AS actor, EXISTS (SELECT 1 FROM check_ledger r WHERE r.reverses_id=l.id) AS reversed FROM check_ledger l LEFT JOIN users u ON u.id=l.created_by WHERE booking_id=$1 ORDER BY l.id', [b.id]) }
  })

  // 입금과 환불. 모두 예약 행을 먼저 잠근다
  /** 입금 대기 예약의 장부가 바뀐 뒤: 전액이면 확정, 시각이 지났으면 취소, 모자라면 다시 입금할 시간을 준다 */
  const settle = async (db: Db, b: Row, u: User) => {
    const paid = await netPaid(db, b.id), now = new Date()
    if (b.slot_start <= now) return moveCheck(db, b, 'cancelled', 'system', null, { refund_due: paid }, 'slot_passed')
    if (paid >= b.total) return moveCheck(db, b, 'confirmed', 'admin', u, { refund_due: paid - b.total })
    await db.query('UPDATE check_bookings SET pay_by=GREATEST(pay_by,$2) WHERE id=$1', [b.id, payBy(now, b.slot_start)])
    await notify(db, b.user_id, 'check_booking_underpaid', { code: b.code }, `/bookings/${b.id}`)
  }
  const entry = z.object({ amount: money.min(1), bank_ref: text(80, 3), note: text(300).default('') })
  app.post('/api/admin/check/bookings/:id/payment', async (req) => {
    const u = need(req, ...A)
    const x = entry.extend({ account: text(200).optional() }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      x.account ||= await ourAccount(db)
      if (b.status === 'requested') fail(409, 'invalid_transition')
      await addLedger(db, b, 'payment', x, u.id)
      await audit(db, u.id, 'check_ledger.payment', b.id, x, req.ip)
      await db.query('UPDATE check_bookings SET transfer_reported_at=NULL WHERE id=$1', [b.id])
      if (b.status === 'accepted') return settle(db, b, u)
      await db.query('UPDATE check_bookings SET refund_due=refund_due+$2 WHERE id=$1', [b.id, x.amount]) // 취소 뒤 입금이나 중복 입금
      await guardPaid(db, b.id)
      await notify(db, b.user_id, 'check_booking_refund_due', { code: b.code }, `/bookings/${b.id}`)
    })
    return { ok: true }
  })
  app.post('/api/admin/check/bookings/:id/refund', async (req) => {
    const u = needElevated(req, ...A)
    const x = entry.parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (x.amount > b.refund_due) fail(409, 'refund_exceeds')
      await addLedger(db, b, 'refund', x, u.id)
      await db.query('UPDATE check_bookings SET refund_due=refund_due-$2 WHERE id=$1', [b.id, x.amount])
      await guardPaid(db, b.id)
      await audit(db, u.id, 'check_ledger.refund', b.id, x, req.ip)
      await notify(db, b.user_id, 'check_booking_refunded', { code: b.code }, `/bookings/${b.id}`)
    })
    return { ok: true }
  })
  app.post('/api/admin/check/bookings/:id/reverse', async (req) => {
    const u = needElevated(req, ...A)
    // amount를 주면 같은 거래를 올바른 금액으로 다시 등록한다
    const x = z.object({ ledger_id: z.number().int(), note: text(300, 2), amount: money.min(1).nullish(), bank_ref: text(80, 3).nullish(), account: text(200).nullish() }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      const l = must(await one('SELECT * FROM check_ledger WHERE id=$1 AND booking_id=$2 AND reverses_id IS NULL', [x.ledger_id, b.id], db))
      if (l.kind === 'payout') fail(409, 'payout_reverse_only') // 여러 예약을 묶어 보낸 돈이라 묶음째 되돌린다
      await db.query('INSERT INTO check_ledger (booking_id,kind,amount,bank_ref,reverses_id,note,created_by,account) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [b.id, l.kind, -l.amount, l.bank_ref, l.id, x.note, u.id, l.account])
      await db.query('DELETE FROM check_bank_refs WHERE ledger_id=$1', [l.id])
      if (x.amount) await addLedger(db, b, l.kind, { amount: x.amount, bank_ref: x.bank_ref || l.bank_ref, note: x.note, account: x.account || l.account }, u.id)
      const net = await netPaid(db, b.id), change = (x.amount ?? 0) - l.amount
      if (net < 0) fail(409, l.kind === 'refund' ? 'refund_exceeds' : 'reverse_refund_first')
      if (b.status === 'accepted') {
        if (x.amount) await settle(db, b, u)
        else await db.query('UPDATE check_bookings SET transfer_reported_at=now() WHERE id=$1', [b.id]) // 다시 확인할 때까지 자동 취소를 막는다
      } else {
        // 분쟁에서 돌려주기로 한 금액만큼은 받은 돈이 적어도 된다
        const confirmed = CHECK_OPEN_CONTACT.includes(b.status), keep = b.total - b.refund_agreed
        if (confirmed && net < keep) fail(409, 'cancel_first')
        const due = confirmed ? net - keep : l.kind === 'refund' ? b.refund_due - change : Math.min(Math.max(0, b.refund_due + change), net)
        if (due < 0) fail(409, 'refund_exceeds')
        await db.query('UPDATE check_bookings SET refund_due=$2 WHERE id=$1', [b.id, due])
      }
      await guardPaid(db, b.id)
      await audit(db, u.id, 'check_ledger.reverse', b.id, x, req.ip)
    })
    return { ok: true }
  })
  // 고객이 입금했다고 알렸지만 은행 내역에 없을 때
  app.post('/api/admin/check/bookings/:id/not-arrived', async (req) => {
    const u = need(req, ...A)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (!b.transfer_reported_at) fail(409, 'invalid_transition')
      await db.query('UPDATE check_bookings SET transfer_reported_at=NULL, pay_by=GREATEST(pay_by,$2) WHERE id=$1', [b.id, payBy(new Date(), b.slot_start)])
      await notify(db, b.user_id, 'check_booking_not_arrived', { code: b.code }, `/bookings/${b.id}`)
      await audit(db, u.id, 'check_booking.not_arrived', b.id, { reported: b.transfer_reported_at }, req.ip)
    })
    return { ok: true }
  })
  // 취소. 이미 끝난 예약이면 환불할 금액만 고친다
  app.post('/api/admin/check/bookings/:id/cancel', async (req) => {
    const u = needElevated(req, ...A)
    const x = z.object({ reason: text(300, 2), refund: money }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (x.refund > await netPaid(db, b.id)) fail(409, 'refund_exceeds')
      if (['cancelled', 'no_show'].includes(b.status)) await db.query('UPDATE check_bookings SET refund_due=$2 WHERE id=$1', [b.id, x.refund])
      else await moveCheck(db, b, 'cancelled', 'admin', u, { refund_due: x.refund }, x.reason)
      await guardPaid(db, b.id)
      await audit(db, u.id, 'check_booking.cancel', b.id, { before: b.refund_due, ...x }, req.ip)
    })
    return { ok: true }
  })
  app.post('/api/admin/check/bookings/:id/no-show', async (req) => {
    const u = need(req, ...A)
    const { note } = z.object({ note: text(300, 1) }).parse(req.body)
    await tx(async (db) => {
      const b = await lockCheck(db, idOf(req))
      if (b.status === 'confirmed' && b.slot_start > new Date()) fail(409, 'too_early')
      await moveCheck(db, b, 'no_show', 'admin', u, { refund_due: await netPaid(db, b.id) }, note)
      await audit(db, u.id, 'check_booking.no_show', b.id, { note }, req.ip)
    })
    return { ok: true }
  })
}
