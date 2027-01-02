// 배포할 때 COUNTS=yes를 주면 신청, 가입, 방문의 수를 배포 기록에 남긴다. 읽기만 하며 이름, 연락처, 손님 번호는 쓰지 않는다
import { people } from './check/people.ts'
import { overview } from './check/visits.ts'
import { pool, q } from './core.ts'

const DAY = `(%s AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text`, day = (c: string) => DAY.replace('%s', c)
const show = async (name: string, sql: string) => { console.log('## ' + name); for (const r of await q(sql)) console.log(JSON.stringify(Object.values(r))) }
try {
  await show('회원 수에서 뺀 테스트 회원', 'SELECT count(*)::int FROM check_member_tests'); console.log('## 회원 현황'); console.log(JSON.stringify((await people({ unit: 'year' })).now))
  await show('교체 필요를 고를 수 있는 묶음', `SELECT version, status, string_agg(s->>'code', ' ' ORDER BY s->>'code') AS sections FROM check_checklists, jsonb_array_elements(content->'sections') s WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(s->'phrases') p WHERE p->>'ko'='교체 필요') GROUP BY version, status`)
  await show('now', `SELECT ${day('now()')}`)
  await show('전문가 신청: 날짜, 상태, 시험, 수', `SELECT ${day('created_at')},status,is_test,count(*)::int FROM check_experts GROUP BY 1,2,3 ORDER BY 1 DESC`)
  await show('가입: 날짜, 전문가 약관 동의, 신청서 냄, 시험, 수', `SELECT ${day('u.created_at')} AS d,EXISTS (SELECT 1 FROM consents c WHERE c.user_id=u.id AND c.type='pro_terms') AS p,EXISTS (SELECT 1 FROM check_experts e WHERE e.user_id=u.id) AS e,u.is_test,count(*)::int FROM users u WHERE u.role='customer' GROUP BY 1,2,3,4 ORDER BY 1 DESC LIMIT 40`)
  await show('취소됐고 돌려줄 돈이 남은 예약: 번호, 시험, 상태, 남은 환불, 등록된 입금, 돌려준 돈, 입금했다고 알림', `SELECT b.code,b.is_test,b.status,b.refund_due,(SELECT coalesce(sum(amount),0)::int FROM check_ledger l WHERE l.booking_id=b.id AND kind='payment') AS paid,(SELECT coalesce(sum(amount),0)::int FROM check_ledger l WHERE l.booking_id=b.id AND kind='refund') AS back,b.transfer_reported_at IS NOT NULL AS said FROM check_bookings b WHERE b.status IN ('cancelled','no_show') AND (b.refund_due>0 OR b.transfer_reported_at IS NOT NULL)`)
  const V = `to_char(v.at AT TIME ZONE 'Asia/Ho_Chi_Minh','MM-DD HH24:MI'),v.area,v.country,v.city,v.source,v.via,v.ref,v.os,v.device,v.lang,v.views,v.seconds,v.pages::text,EXISTS (SELECT 1 FROM check_visit_tests s WHERE s.visitor=v.visitor)`
  await show('신청 화면을 본 방문', `SELECT ${V} FROM check_visits v WHERE v.pages ? 'pro_apply' ORDER BY v.at DESC LIMIT 40`)
  await show('베트남과 한국 밖의 방문', `SELECT ${V} FROM check_visits v WHERE v.country IS DISTINCT FROM 'VN' AND v.country IS DISTINCT FROM 'KR' ORDER BY v.at DESC LIMIT 60`)
  await show('나라별: 나라, 시험, 방문, 1화면 10초 미만', `SELECT v.country,EXISTS (SELECT 1 FROM check_visit_tests s WHERE s.visitor=v.visitor) AS t,count(*)::int AS n,count(*) FILTER (WHERE v.views<=1 AND v.seconds<10)::int AS short FROM check_visits v GROUP BY 1,2 ORDER BY 3 DESC`)
  const to = new Date(Date.now() + 7 * 36e5).toISOString().slice(0, 10), from = new Date(Date.now() + 7 * 36e5 - 29 * 864e5).toISOString().slice(0, 10)
  console.log('## 최근 30일: 화면, 센 방문, 자동 접속 의심, 나라')
  for (const area of ['customer', 'expert'] as const) { const d = await overview({ from, to, area }); console.log(JSON.stringify([area, d.total!.visits, d.bots, d.places.map((p) => [p.key, p.visits])])) }
} finally { await pool.end() }
