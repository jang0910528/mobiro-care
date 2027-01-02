import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import en from '../../shared/i18n/en.json' with { type: 'json' }
import ko from '../../shared/i18n/ko.json' with { type: 'json' }
import vi from '../../shared/i18n/vi.json' with { type: 'json' }
import { PRO_DOCS } from '../../shared/check.ts'
import { LANGS, type Lang } from '../../shared/lang.ts'
import { audit, cfg, fail, must, one, pool, q, tx, type Db } from '../core.ts'
import { need, needElevated } from '../http.ts'

/** pro_는 전문가용, booking은 예약할 때 받는 동의다. 소식 받기는 사람마다 하나라서 고객과 전문가가 함께 쓴다 */
export const DOCS = ['terms', 'privacy', 'booking', ...PRO_DOCS, 'marketing'] as const
const PRO_FIRST = '2026-12-31-draft', BOOKING_FIRST = '2027-01-01', PLEDGE_FIRST = '2027-01-02'
const first = (doc: Doc) => (doc === 'booking' ? BOOKING_FIRST : doc === 'pro_pledge' ? PLEDGE_FIRST : doc.startsWith('pro_') ? PRO_FIRST : cfg.termsVersion)
type Doc = (typeof DOCS)[number]
type ProDoc = (typeof PRO_DOCS)[number]
type Texts = Record<Lang, { agree: string; body: string }>
type Now = { version: string; texts: Texts; saved: boolean }
const BASE: Record<Lang, Record<string, string>> = { vi, en, ko }
const keys = (doc: Doc) => ({ agree: `consent.s_${doc}`, body: `ck.legal_${doc}_body` })
/** 약관 화면에서만 고치는 문구. 번역 화면으로 고치면 동의한 버전과 글이 어긋난다 */
export const isTermsKey = (key: string) => DOCS.some((d) => Object.values(keys(d)).includes(key))

/** 지금 쓰는 글. 고친 적이 없으면 앱의 기본 글(번역 화면에서 고쳐 둔 것이 있으면 그 글)이다 */
async function current(doc: Doc, db: Db = pool): Promise<Now> {
  const r = await one('SELECT version,texts FROM check_terms WHERE doc=$1 ORDER BY id DESC LIMIT 1', [doc], db)
  if (r) return { ...(r as Omit<Now, 'saved'>), saved: true }
  const k = keys(doc), over = new Map((await q('SELECT key,lang,value FROM translations WHERE key=ANY($1)', [Object.values(k)], db)).map((x) => [`${x.lang}:${x.key}`, x.value as string]))
  const of = (l: Lang, key: string) => over.get(`${l}:${key}`) ?? BASE[l][key]
  return { version: first(doc), saved: false, texts: Object.fromEntries(LANGS.map((l) => [l, { agree: of(l, k.agree), body: of(l, k.body) }])) as Texts }
}
/** 가입하거나 소식 받기를 바꿀 때 동의 기록에 남길 버전 */
export const termsVersion = async (doc: Doc, check: boolean, db: Db = pool): Promise<string> =>
  (check && (await one('SELECT version FROM check_terms WHERE doc=$1 ORDER BY id DESC LIMIT 1', [doc], db))?.version) || first(doc)
/** 전문가용 동의를 남긴다. 가입할 때 받고, 고객으로 가입한 사람은 신청할 때 받는다 */
export async function agreePro(db: Db, user: string, docs: readonly ProDoc[] = PRO_DOCS) {
  for (const doc of docs) await db.query('INSERT INTO consents (user_id,type,version,granted) VALUES ($1,$2,$3,true)', [user, doc, await termsVersion(doc, true, db)])
}
/** 전문가로 신청하려면 더 동의해야 하는 것. 다 했으면 비어 있다 */
export async function needPro(user: string, db: Db = pool): Promise<ProDoc[]> {
  const had = new Set((await q('SELECT DISTINCT type FROM consents WHERE user_id=$1 AND type=ANY($2) AND granted', [user, PRO_DOCS], db)).map((r) => r.type))
  return PRO_DOCS.filter((d) => !had.has(d))
}
/** 전문가 한 사람이 지금까지 한 필수 동의. 문서마다 가장 나중 것 */
export const proAgreed = (user: string) => q('SELECT DISTINCT ON (type) type,version,at FROM consents WHERE user_id=$1 AND type=ANY($2) AND granted ORDER BY type,id DESC', [user, PRO_DOCS])
/** 예약할 때 꼭 받는 동의. 어느 예약에서 어떤 글에 동의했는지 남긴다 */
export async function agreeBooking(db: Db, user: string, booking: string) {
  await db.query(`INSERT INTO consents (user_id,type,version,granted,booking_id) VALUES ($1,'booking',$2,true,$3)`, [user, await termsVersion('booking', true, db), booking])
}
/** 고친 글을 화면 문구로 바꿔 준다. 앱에 든 글과 같은 것은 보내지 않는다 */
export async function termsForBoot() {
  const rows = await q('SELECT DISTINCT ON (doc) doc,texts FROM check_terms WHERE doc=ANY($1) ORDER BY doc,id DESC', [DOCS])
  return rows.flatMap((r) => LANGS.flatMap((lang) => Object.entries(keys(r.doc)).map(([k, key]) => ({ key, lang, value: r.texts[lang][k] as string })))).filter((x) => x.value !== BASE[x.lang][x.key])
}

/** 빈 줄로 묶음을 나누므로 줄바꿈을 고르게 맞춘다 */
const tidy = (s: string) => s.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
const oneText = z.object({ agree: z.string().transform((s) => tidy(s).replace(/\s+/g, ' ')).pipe(z.string().min(2).max(120)), body: z.string().max(40_000).transform(tidy).pipe(z.string().min(20).max(30_000)) })
const body = z.object({ from: z.string().max(60), texts: z.object({ vi: oneText, ko: oneText, en: oneText }) })
const docOf = (req: FastifyRequest) => z.enum(DOCS).parse((req.params as any).doc)
const same = (a: Texts, b: Texts) => LANGS.every((l) => a[l].agree === b[l].agree && a[l].body === b[l].body)

export default async function (app: FastifyInstance) {
  const A = ['admin', 'super_admin']
  app.get('/api/admin/check/terms', async (req) => {
    need(req, ...A)
    return Promise.all(DOCS.map(async (doc) => {
      const { saved, ...now } = await current(doc)
      // 사람마다 가장 나중에 남긴 답만 센다
      const agreed = new Map((await q(`SELECT version,count(*) n FROM (SELECT DISTINCT ON (c.user_id) c.version,c.granted FROM consents c JOIN users u ON u.id=c.user_id AND u.status<>'deleted' WHERE c.type=$1 ORDER BY c.user_id,c.id DESC) x WHERE granted GROUP BY version`, [doc])).map((r) => [r.version, Number(r.n)]))
      const rows = saved ? await q('SELECT t.version,t.created_at,u.name AS by FROM check_terms t LEFT JOIN users u ON u.id=t.created_by WHERE doc=$1 ORDER BY t.id DESC', [doc]) : [{ version: now.version, created_at: null, by: null }]
      return { doc, ...now, history: rows.map((r) => ({ ...r, agreed: agreed.get(r.version) ?? 0 })) }
    }))
  })
  /** 서약 명단: 전문가로 신청했거나 가입만 한 사람 모두. 아직 서약하지 않은 사람이 위에 나온다 */
  app.get('/api/admin/check/pledges', async (req) => {
    need(req, ...A)
    return q(`SELECT u.id AS user_id,u.name,u.is_test,e.id AS expert_id,coalesce(e.status,'unfinished') AS status,c.version,c.at
      FROM users u LEFT JOIN check_experts e ON e.user_id=u.id LEFT JOIN LATERAL (SELECT version,at FROM consents WHERE user_id=u.id AND type='pro_pledge' AND granted ORDER BY id DESC LIMIT 1) c ON true
      WHERE u.status<>'deleted' AND (e.id IS NOT NULL OR EXISTS (SELECT 1 FROM consents p WHERE p.user_id=u.id AND p.type='pro_terms' AND p.granted)) ORDER BY c.at DESC NULLS FIRST,u.created_at DESC LIMIT 1000`)
  })
  app.get('/api/admin/check/terms/:doc/:version', async (req) => {
    need(req, ...A)
    const doc = docOf(req), version = z.string().max(60).parse((req.params as any).version), now = await current(doc)
    return now.version === version ? now.texts : must(await one('SELECT texts FROM check_terms WHERE doc=$1 AND version=$2', [doc, version])).texts
  })
  app.put('/api/admin/check/terms/:doc', async (req) => {
    const u = needElevated(req, 'super_admin'), doc = docOf(req), b = body.parse(req.body)
    return tx(async (db) => {
      await db.query(`SELECT pg_advisory_xact_lock(hashtext('check_terms'))`)
      const now = await current(doc, db)
      if (now.version !== b.from) fail(409, 'terms_changed')
      if (same(now.texts, b.texts)) return { version: now.version }
      // 처음 고칠 때 기본 글도 남겨, 이미 동의한 사람이 본 글을 나중에도 볼 수 있게 한다
      if (!now.saved) await db.query('INSERT INTO check_terms (doc,version,texts) VALUES ($1,$2,$3)', [doc, now.version, now.texts])
      const n = Number((await one('SELECT count(*) n FROM check_terms WHERE doc=$1', [doc], db))!.n), version = `check-${n + 1}`
      await db.query('INSERT INTO check_terms (doc,version,texts,created_by) VALUES ($1,$2,$3,$4)', [doc, version, b.texts, u.id])
      await audit(db, u.id, 'terms.update', doc, { from: now.version, to: version }, req.ip)
      return { version }
    })
  })
}
