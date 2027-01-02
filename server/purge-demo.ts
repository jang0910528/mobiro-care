// 데모 자료를 지운다. 그냥 돌리면 몇 건인지 세기만 하고 되돌린다. 정말 지울 때만 --yes를 붙인다.
// is_test인 회원·업체·전문가와 거기에 딸린 것만 지운다. 실제 회원이 데모 전문가나 데모 업체에 넣은 예약도 함께 지워진다.
import { pool, type Row } from './core.ts'
import { unlinkAll } from './files.ts'

const LOCKED = ['check_ledger', 'check_reports', 'check_payouts', 'check_payout_items', 'check_debits']
const U = 'SELECT id FROM users WHERE is_test', S = 'SELECT id FROM shops WHERE is_test', E = 'SELECT id FROM check_experts WHERE is_test'
const CB = 'SELECT id FROM demo_checks', B = 'SELECT id FROM demo_bookings', R = `SELECT id FROM quote_requests WHERE user_id IN (${U})`, V = `SELECT id FROM vehicles WHERE user_id IN (${U})`
/** 딸린 것부터 차례로 지운다 */
const STEPS: [string, string][] = [
  ...['check_ai_chats', 'check_analyses', 'check_ai_uses', 'check_booking_events', 'check_consults', 'check_disputes', 'check_reviews', 'check_shares', 'check_translations', 'check_photos', 'check_answers', 'check_reports', 'check_inspections'].map((t): [string, string] => [t, `booking_id IN (${CB})`]),
  ['check_payout_items', `booking_id IN (${CB}) OR payout_id IN (SELECT id FROM check_payouts WHERE expert_id IN (${E}))`],
  ['check_bank_refs', `ledger_id IN (SELECT id FROM check_ledger WHERE booking_id IN (${CB}))`],
  ['check_ledger', `booking_id IN (${CB})`], ['check_payouts', `expert_id IN (${E})`], ['check_debits', `expert_id IN (${E})`], ['check_bookings', `id IN (${CB})`],
  ['check_expert_regions', `expert_id IN (${E})`], ['check_experts', `id IN (${E})`],
  ...['booking_events', 'commissions', 'extra_quotes', 'reviews'].map((t): [string, string] => [t, `booking_id IN (${B})`]),
  ['maintenance_records', `booking_id IN (${B}) OR vehicle_id IN (${V})`], ['bookings', `id IN (${B})`],
  ['bid_revisions', `bid_id IN (SELECT id FROM bids WHERE shop_id IN (${S}) OR request_id IN (${R}))`], ['bids', `shop_id IN (${S}) OR request_id IN (${R})`], ['quote_requests', `user_id IN (${U})`],
  ['vehicles', `user_id IN (${U})`], ['products', `shop_id IN (${S})`], ['shop_members', `shop_id IN (${S}) OR user_id IN (${U})`], ['commission_policies', `shop_id IN (${S})`], ['shops', `id IN (${S})`],
  ['inquiries', `user_id IN (${U})`], ['notifications', `user_id IN (${U})`], ['consents', `user_id IN (${U})`], ['push_subs', `user_id IN (${U})`], ['check_access', `user_id IN (${U})`], ['sessions', `user_id IN (${U})`], ['events', `is_test OR user_id IN (${U})`],
  ['check_partners', `name IN ('Ngân hàng Demo (mẫu)','Bảo hiểm Demo (mẫu)') AND id NOT IN (SELECT partner_id FROM check_consults WHERE partner_id IS NOT NULL)`],
  ['banners', `title_vi='Ưu đãi thay dầu động cơ' AND body_vi='Banner mẫu'`], ['notices', `title_vi='Môi trường thử nghiệm'`],
]
/** 남는 기록에서 데모 관리자가 한 일은 이름만 비운다. 비울 수 없는 연결이 남아 있으면 전체가 취소된다 */
const ACTORS = ['audit_logs.actor_id', 'booking_events.actor_id', 'check_booking_events.actor_id', 'check_ledger.created_by', 'check_payouts.created_by', 'check_payouts.reversed_by', 'check_debits.created_by', 'check_disputes.resolved_by', 'check_checklists.created_by', 'commission_policies.created_by', 'commission_policies.ended_by', 'commissions.settled_by', 'inquiries.replied_by']
const OFF = { check_open: false, check_bank: null, check_consult_open: false, check_ai_open: false }

export async function purgeDemo(yes: boolean): Promise<Record<string, number>> {
  const c = await pool.connect(), n: Record<string, number> = {}
  let paths: string[] = []
  try {
    await c.query('BEGIN')
    // 다른 연결이 표를 잡고 있으면 오래 기다리지 않고 그만둔다. 기다리는 동안 사이트의 저장이 막히기 때문이다
    await c.query(`SET LOCAL lock_timeout='4s'`); await c.query(`SET LOCAL statement_timeout='20s'`)
    const demo = (await c.query(`SELECT 1 FROM users WHERE is_test LIMIT 1`)).rowCount
    if (yes && !(await c.query(`SELECT 1 FROM users WHERE NOT is_test AND role='super_admin' AND status='active' AND password_hash IS NOT NULL`)).rowCount) throw new Error('실제 최고 관리자 계정을 먼저 만들어야 합니다')
    await c.query(`CREATE TEMP TABLE demo_checks ON COMMIT DROP AS SELECT id FROM check_bookings WHERE is_test OR user_id IN (${U}) OR expert_id IN (${E})`)
    await c.query(`CREATE TEMP TABLE demo_bookings ON COMMIT DROP AS SELECT id FROM bookings WHERE is_test OR user_id IN (${U}) OR shop_id IN (${S})`)
    for (const t of LOCKED) await c.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`)
    const files: Row[] = (await c.query(`DELETE FROM files WHERE owner_id IN (${U}) OR ref_id IN (${U} UNION ${S} UNION ${E} UNION ${CB} UNION ${B} UNION ${R} UNION ${V}) RETURNING path`)).rows
    paths = files.map((f) => f.path); n.files = files.length
    for (const [t, where] of STEPS) n[t] = (await c.query(`DELETE FROM ${t} WHERE ${where}`)).rowCount ?? 0
    for (const a of ACTORS) { const [t, col] = a.split('.'); await c.query(`UPDATE ${t} SET ${col}=NULL WHERE ${col} IN (${U})`) }
    n.users = (await c.query('DELETE FROM users WHERE is_test')).rowCount ?? 0
    // 데모와 함께 켜 둔 예시 계좌와 기능. 데모가 이미 없으면 실제 설정이므로 건드리지 않는다
    if (demo) for (const [k, v] of Object.entries(OFF)) await c.query('UPDATE settings SET value=$2 WHERE key=$1', [k, JSON.stringify(v)])
    for (const t of LOCKED) await c.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`)
    await c.query(yes ? 'COMMIT' : 'ROLLBACK')
  } catch (e) {
    await c.query('ROLLBACK')
    if ((e as { code?: string }).code === '55P03') {
      const who = (await c.query(`SELECT state,wait_event,application_name AS app,round(extract(epoch FROM now()-xact_start))::int AS seconds,left(query,60) AS query FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND xact_start IS NOT NULL ORDER BY xact_start LIMIT 5`)).rows
      throw new Error('다른 연결이 표를 쓰고 있어 그만두었습니다. 바뀐 것은 없습니다 ' + JSON.stringify(who))
    }
    throw e
  } finally { c.release() }
  if (yes) await unlinkAll(paths)
  return n
}
if (process.argv[1]?.endsWith('purge-demo.ts')) {
  const yes = process.argv.includes('--yes')
  try {
    const n = await purgeDemo(yes)
    console.log(yes ? '지웠습니다' : '지우지 않고 세기만 했습니다', JSON.stringify(Object.fromEntries(Object.entries(n).filter(([, v]) => v))))
  } catch (e) {
    // 세기만 할 때는 실패해도 배포를 막지 않는다
    console.log('데모 지우기 실패:', (e as { code?: string }).code ?? '', (e as Error).message)
    if (yes) process.exitCode = 1
  }
  await pool.end()
}
