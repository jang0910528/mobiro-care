// 휴대폰과 PC에 바로 뜨는 푸시 알림(CHECK). 앱 안의 알림이 저장되면 그 사람이 켜 둔 기기로 같은 글을 보낸다
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import en from '../shared/i18n/en.json' with { type: 'json' }
import ko from '../shared/i18n/ko.json' with { type: 'json' }
import vi from '../shared/i18n/vi.json' with { type: 'json' }
import { LANGS } from '../shared/lang.ts'
import { throttle, strike } from './auth.ts'
import { cfg, fail, must, one, pool, q, type Row } from './core.ts'
import { isCheck, need } from './http.ts'

/* ── 열쇠와 암호화 ── */
let keys: { publicKey: string; key: ReturnType<typeof createPrivateKey> } | null = null
/** 보내는 곳이 우리임을 밝히는 열쇠(VAPID). APP_SECRET에서 늘 같은 값으로 만들어 따로 보관할 것이 없다 */
export function vapid() {
  for (let i = 0; !keys; i++) try {
    const e = createECDH('prime256v1'); e.setPrivateKey(Buffer.from(hkdfSync('sha256', cfg.secret || 'dev', '', `web-push-vapid-${i}`, 32)))
    const pub = e.getPublicKey(), u = (b: Buffer) => b.toString('base64url')
    keys = { publicKey: u(pub), key: createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: u(Buffer.concat([Buffer.alloc(32), e.getPrivateKey()]).subarray(-32)), x: u(pub.subarray(1, 33)), y: u(pub.subarray(33)) } }) }
  } catch (e) { if (i > 5) throw e }
  return keys
}
function token(endpoint: string) {
  const v = vapid(), part = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: cfg.checkOrigin })}`
  return `vapid t=${head}.${sign('sha256', Buffer.from(head), { key: v.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${v.publicKey}`
}
/** 받는 기기만 풀 수 있게 잠근다(RFC 8291, aes128gcm). use는 시험에서만 준다 */
export function encrypt(text: string, p256dh: string, auth: string, use?: { salt: Buffer; key: Buffer }): Buffer {
  const me = createECDH('prime256v1'), ua = Buffer.from(p256dh, 'base64url'), salt = use?.salt ?? randomBytes(16)
  if (use) me.setPrivateKey(use.key); else me.generateKeys()
  const as = me.getPublicKey(), h = (ikm: Buffer, s: Buffer, info: string | Buffer, n: number) => Buffer.from(hkdfSync('sha256', ikm, s, info, n))
  const ikm = h(me.computeSecret(ua), Buffer.from(auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32)
  const c = createCipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12)), size = Buffer.alloc(4); size.writeUInt32BE(4096)
  return Buffer.concat([salt, size, Buffer.from([as.length]), as, c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()])
}

/* ── 보내기 ── */
const NAME = { customer: 'MOBIRO CHECK', expert: 'CHECK Partners', admin: 'MOBIRO Admin' } as const
type App = keyof typeof NAME
const DICT: Record<string, Record<string, string>> = { vi, en: { ...vi, ...en }, ko }
type Message = { title: string; body: string; url: string; tag: string }
/** 보냈으면 true. 없어진 기기는 지운다 */
async function send(s: Row, m: Message, log?: (e: object, msg: string) => void): Promise<boolean> {
  try {
    const go = () => fetch(s.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), headers: { authorization: token(s.endpoint), 'content-type': 'application/octet-stream', 'content-encoding': 'aes128gcm', ttl: '86400', urgency: 'high' }, body: new Uint8Array(encrypt(JSON.stringify(m), s.p256dh, s.auth)) })
    const r = await go(); await r.body?.cancel()
    if (r.ok) return true
    if (r.status === 404 || r.status === 410) await q('DELETE FROM push_subs WHERE id=$1', [s.id])
    else log?.({ status: r.status, host: new URL(s.endpoint).host }, 'push failed')
  } catch (e) { log?.({ reason: (e as Error).name, host: new URL(s.endpoint).host }, 'push failed') }
  return false
}
/** 아직 보내지 않은 알림을 켜 둔 기기로 보낸다. 먼저 보낸 것으로 적으므로 여러 곳에서 함께 불러도 한 번만 간다 */
export async function pushDue(log?: (e: object, msg: string) => void) {
  const due = await q(`UPDATE notifications SET pushed_at=now() WHERE id IN (SELECT id FROM notifications WHERE pushed_at IS NULL AND created_at>now()-interval '30 minutes' AND (starts_with(type,'check_') OR type='inquiry_answered') ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED) RETURNING id,user_id,type,params,link`)
  if (!due.length) return
  // 로그아웃했거나 막힌 사람의 기기로는 보내지 않는다. 관리자는 로그인이 12시간이면 끝나지만, 스스로 로그아웃하지 않았으면 계속 받는다
  const subs = await q(`SELECT p.* FROM push_subs p JOIN users u ON u.id=p.user_id JOIN sessions s ON s.token_hash=p.session_hash WHERE p.user_id=ANY($1) AND u.status='active' AND s.revoked_at IS NULL AND (p.app<>'admin' OR u.role IN ('admin','super_admin'))`, [[...new Set(due.map((n) => n.user_id))]])
  if (!subs.length) return
  const over = new Map((await q(`SELECT key,lang,value FROM translations WHERE starts_with(key,'nt.')`)).map((x) => [`${x.lang}:${x.key}`, x.value as string]))
  await Promise.all(due.flatMap((n) => {
    const link = n.link as string, pro = /^\/pro(\/|$)/.test(link), to: App[] = n.type === 'inquiry_answered' ? ['customer', 'expert'] : /^\/admin(\/|$)/.test(link) ? ['admin'] : pro ? ['expert'] : ['customer']
    return subs.filter((s) => s.user_id === n.user_id && to.includes(s.app)).map((s) => {
      const body = (over.get(`${s.lang}:nt.${n.type}`) ?? DICT[s.lang]![`nt.${n.type}`] ?? '').replace(/\{(\w+)\}/g, (_, k) => String(n.params[k] ?? ''))
      const url = pro ? '/expert' + link.slice(4) : n.type === 'inquiry_answered' && s.app === 'expert' ? '/expert/notifications' : link || '/notifications'
      return send(s, { title: NAME[s.app as App], body: body.slice(0, 500), url, tag: `n${n.id}` }, log)
    })
  }))
}

/* ── 켜고 끄기 ── */
/** 브라우저 회사의 푸시 주소만 받는다. 아니면 서버가 아무 곳에나 요청을 보내게 된다 */
const allowed = (s: string) => {
  try {
    const u = new URL(s)
    if (!cfg.prod && u.protocol === 'http:' && u.hostname === '127.0.0.1') return true
    return u.protocol === 'https:' && !u.port && !u.username && /^(fcm\.googleapis\.com|(web|api)\.push\.apple\.com|[\w-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[\w-]+\.notify\.windows\.com)$/.test(u.hostname)
  } catch { return false }
}
const b64 = (bytes: number, first?: number) => z.string().max(120).regex(/^[\w-]+=*$/).refine((s) => { const b = Buffer.from(s, 'base64url'); return b.length === bytes && (first == null || b[0] === first) })
const endpoint = z.string().max(1000)
const sub = z.object({ user: z.string().max(60).optional(), app: z.enum(['customer', 'expert', 'admin']), lang: z.enum(LANGS), endpoint: endpoint.refine(allowed), keys: z.object({ p256dh: b64(65, 4), auth: b64(16) }) })

export default async function (app: FastifyInstance) {
  app.get('/api/push/key', async (req) => (isCheck(req) ? { key: vapid().publicKey } : fail(404, 'not_found')))
  app.post('/api/push', async (req) => {
    if (!isCheck(req)) fail(404, 'not_found')
    const u = need(req), b = sub.parse(req.body)
    // 화면이 들고 있는 사람과 지금 로그인한 사람이 다르면 받지 않는다
    if (b.user && b.user !== u.id) fail(401, 'login_required')
    if (b.app === 'admin') need(req, 'admin', 'super_admin')
    await q(`INSERT INTO push_subs (user_id,app,lang,endpoint,p256dh,auth,session_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id,app=EXCLUDED.app,lang=EXCLUDED.lang,p256dh=EXCLUDED.p256dh,auth=EXCLUDED.auth,session_hash=EXCLUDED.session_hash,seen_at=now()`, [u.id, b.app, b.lang, b.endpoint, b.keys.p256dh, b.keys.auth, req.tokenHash])
    await q('DELETE FROM push_subs WHERE user_id=$1 AND id NOT IN (SELECT id FROM push_subs WHERE user_id=$1 ORDER BY seen_at DESC LIMIT 10)', [u.id])
    return { ok: true }
  })
  app.delete('/api/push', async (req) => {
    const u = need(req), b = z.object({ endpoint }).parse(req.body)
    await q('DELETE FROM push_subs WHERE user_id=$1 AND endpoint=$2', [u.id, b.endpoint])
    return { ok: true }
  })
  app.post('/api/push/test', async (req) => {
    const u = need(req), b = z.object({ endpoint }).parse(req.body), s = must(await one('SELECT * FROM push_subs WHERE user_id=$1 AND endpoint=$2', [u.id, b.endpoint], pool))
    await throttle('push:' + u.id, 10); await strike('push:' + u.id)
    if (!await send(s, { title: NAME[s.app as App], body: DICT[s.lang]!['pu.test_body']!, url: s.app === 'admin' ? '/admin/alerts' : s.app === 'expert' ? '/expert/notifications' : '/notifications', tag: 'test' }, (e, m) => req.log.error(e, m))) fail(502, 'push_failed')
    return { ok: true }
  })
}
