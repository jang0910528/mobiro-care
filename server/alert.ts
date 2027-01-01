// 관리자와 운영자에게 앱 알림을 남긴다. 켜 둔 기기에는 푸시로도 간다. 안내 메일은 보내지 않는다
import { notify, q, type Db, type Row } from './core.ts'

/** 쓰고 있는 관리자와 운영자 모두에게 남긴다 */
export async function alertAdmins(db: Db, type: string, params: Row, link: string) {
  for (const a of await q(`SELECT id FROM users WHERE role IN ('admin','super_admin') AND status='active' AND password_hash IS NOT NULL ORDER BY created_at`, [], db)) await notify(db, a.id, type, params, link)
}
