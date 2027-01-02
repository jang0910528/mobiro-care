import type { CheckStatus } from '../../shared/check.ts'
import { notify, q, tx, type Db, type Row } from '../core.ts'
import { purgeConsults } from './consult.ts'
import { purgeAccess } from './members.ts'
import { purgeVisits } from './visits.ts'
import { expertUser, lockCheck, moveCheck, netPaid } from './bookings.ts'

const each = async (sql: string, status: CheckStatus, fn: (db: Db, b: Row, now: Date) => Promise<unknown>) => {
  for (const { id } of await q(`SELECT id FROM check_bookings WHERE status=$1 AND ${sql}`, [status])) {
    // 고른 뒤 상태가 바뀌었을 수 있으니 잠그고 다시 확인한다
    // 한 건이 실패해도 나머지 예약은 계속 처리한다
    await tx(async (db) => {
      const b = await lockCheck(db, id)
      if (b.status === status) await fn(db, b, new Date())
    }).catch((e) => console.error('check job failed', id, e))
  }
}
const pro = async (db: Db, b: Row, type: string) => notify(db, await expertUser(db, b.expert_id), type, { code: b.code }, `/pro/bookings/${b.id}`, `${type}:${b.id}`)
const cust = (db: Db, b: Row, type: string) => notify(db, b.user_id, type, { code: b.code }, `/bookings/${b.id}`, `${type}:${b.id}`)

export async function runCheckJobs(): Promise<void> {
  await purgeConsults()
  await purgeVisits()
  await purgeAccess()
  await each('accept_by < now()', 'requested', async (db, b, now) => { if (b.accept_by < now) await moveCheck(db, b, 'cancelled', 'system', null, {}, 'accept_timeout') })
  await each('(pay_by < now() OR slot_start < now())', 'accepted', async (db, b, now) => {
    const paid = await netPaid(db, b.id)
    if (b.slot_start < now) await moveCheck(db, b, 'cancelled', 'system', null, { refund_due: paid }, 'slot_passed')
    else if (b.pay_by < now && !b.transfer_reported_at && paid === 0) await moveCheck(db, b, 'cancelled', 'system', null, {}, 'pay_timeout')
  })
  await each(`accept_by BETWEEN now() AND now()+interval '30 minutes'`, 'requested', (db, b) => pro(db, b, 'check_pro_accept_soon'))
  await each(`pay_by BETWEEN now() AND now()+interval '30 minutes' AND transfer_reported_at IS NULL`, 'accepted', async (db, b) => { if (!b.transfer_reported_at) await cust(db, b, 'check_booking_pay_soon') })
  await each(`slot_start < now()-interval '30 minutes'`, 'confirmed', (db, b) => pro(db, b, 'check_pro_start_late'))
  await each(`EXISTS (SELECT 1 FROM check_inspections i WHERE i.booking_id=check_bookings.id AND i.report_due < now()+interval '12 hours')`, 'reporting', (db, b) => pro(db, b, 'check_pro_report_soon'))
  await each(`slot_start BETWEEN now() AND now()+interval '24 hours'`, 'confirmed', async (db, b) => { await cust(db, b, 'check_booking_tomorrow'); await pro(db, b, 'check_pro_tomorrow') })
  // 완료 하루 뒤 후기를 부탁한다. 만족한 고객만 고르지 않고 모두에게 한 번씩. 오래된 예약에는 뒤늦게 보내지 않는다
  await each(`(SELECT max(v.at) FROM check_booking_events v WHERE v.booking_id=check_bookings.id AND v.to_status='completed') BETWEEN now()-interval '14 days' AND now()-interval '1 day'
    AND NOT EXISTS (SELECT 1 FROM check_reviews r WHERE r.booking_id=check_bookings.id) AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.dedupe_key='check_review_ask:'||check_bookings.id)`, 'completed',
    (db, b) => notify(db, b.user_id, 'check_review_ask', { code: b.code }, `/bookings/${b.id}#review`, `check_review_ask:${b.id}`))
}
