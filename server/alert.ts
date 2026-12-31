// 앱을 닫아 두어도 알아야 하는 일을 메일로도 알린다. 앱 안의 알림은 일이 저장될 때 함께 남고, 메일은 그 뒤에 보낸다
import type { FastifyRequest } from 'fastify'
import { notify, q, type Db, type Row } from './core.ts'
import { keepAlive } from './keep-alive.ts'
import { mailOn, sendMail } from './mail.ts'

export type To = { email: string | null; lang: string }
/** 쓰고 있는 관리자와 운영자 모두에게 앱 알림을 남기고, 메일을 보낼 사람을 돌려준다 */
export async function alertAdmins(db: Db, type: string, params: Row, link: string): Promise<To[]> {
  const all = await q(`SELECT id,email,lang FROM users WHERE role IN ('admin','super_admin') AND status='active' AND password_hash IS NOT NULL ORDER BY created_at`, [], db)
  for (const a of all) await notify(db, a.id, type, params, link)
  return all as Row[] as (Row & To)[]
}
/** 한 사람에 한 통씩 보낸다. 보내지 못해도 이미 저장된 일에는 영향이 없다 */
export function mailLater(req: FastifyRequest, to: To[], make: (lang: string) => [brand: string, subject: string, text: string]) {
  if (!mailOn()) return
  keepAlive((async () => {
    for (const x of to) if (x.email) {
      const send = () => { const [brand, subject, text] = make(x.lang); return sendMail(brand, x.email!, subject, text) }
      // 한꺼번에 몰려 거절되면 잠시 뒤 한 번 더 보낸다
      await send().catch(async (e) => { if (/^mail 4(?!29)/.test(e.message)) throw e; await new Promise((ok) => setTimeout(ok, 1200)); await send() }).catch((e) => req.log.error({ reason: (e as Error).message }, 'alert mail failed'))
    }
  })())
}
