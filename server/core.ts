import { z } from 'zod'
import pg from 'pg'
import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

pg.types.setTypeParser(20, Number) // int8: 금액은 2^53보다 훨씬 작다
pg.types.setTypeParser(1700, Number)
pg.types.setTypeParser(1082, (v) => v) // date는 시간대 변환 없이 문자열로
pg.types.setTypeParser(1182 as any, (v: string) => (v === '{}' ? [] : v.slice(1, -1).split(',')))

const env = process.env
export const cfg = {
  prod: env.NODE_ENV === 'production',
  port: Number(env.PORT || 4000),
  origin: env.PUBLIC_ORIGIN || 'http://localhost:4000',
  /** CHECK 고객·전문가 화면의 주소. 운영에서 비우면 CHECK가 꺼진다 */
  checkOrigin: env.CHECK_ORIGIN || (env.NODE_ENV === 'production' ? '' : 'http://check.localhost:4000'),
  db: env.DATABASE_URL || 'postgres://care:care@localhost:5432/mobiro_care',
  uploads: env.UPLOAD_DIR || './uploads',
  secret: env.APP_SECRET || '',
  smsUrl: env.SMS_WEBHOOK_URL || '', smsToken: env.SMS_WEBHOOK_TOKEN || '',
  /** 아직 열지 않은 Care의 접속 암호. CHECK에는 걸리지 않는다 */
  accessCode: env.ACCESS_CODE || '',
  /** 정식으로 열기 전에 검색에 나오지 않게 한다 */
  noindex: env.NOINDEX === 'true' || !!env.ACCESS_CODE,
  /** 관리자 첫 가입 링크의 열쇠. 실제 최고 관리자가 생기면 더는 통하지 않는다. 쓴 뒤에는 비운다 */
  adminSetupKey: env.ADMIN_SETUP_KEY || '',
  /** 디스크가 남지 않는 서버에서는 파일을 DB에 보관하고 디스크는 임시로만 쓴다 */
  filesInDb: env.FILE_STORE === 'db',
  /** 인증번호를 화면에 보인다. 실제 사이트에서는 남의 번호로 들어올 수 있으므로 절대 켜지지 않는다 */
  otpEcho: env.NODE_ENV !== 'production' && env.OTP_DEV_ECHO === 'true',
  mapTiles: env.MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  mapAttribution: env.MAP_ATTRIBUTION || '© OpenStreetMap contributors',
  ssoUrl: env.MOBIRO_SSO_EXCHANGE_URL || '', ssoId: env.MOBIRO_SSO_CLIENT_ID || '', ssoSecret: env.MOBIRO_SSO_CLIENT_SECRET || '',
  returnUrl: env.MOBIRO_RETURN_URL || '',
  /** 비밀번호 찾기 메일. from은 Resend에서 확인한 도메인의 주소여야 한다 */
  mail: { key: env.RESEND_API_KEY || '', from: env.MAIL_FROM || '', url: env.MAIL_API_URL || 'https://api.resend.com/emails' },
  /** CHECK 전문가 앱의 Zalo 로그인. 비우면 꺼진다 */
  zalo: { id: env.ZALO_APP_ID || '', secret: env.ZALO_APP_SECRET || '', oauth: env.ZALO_OAUTH_URL || 'https://oauth.zaloapp.com', graph: env.ZALO_GRAPH_URL || 'https://graph.zalo.me' },
  /** 의견 초안과 번역. 키나 모델이 없으면 쓰지 않는다 */
  ai: { key: env.OPENAI_API_KEY || '', model: env.OPENAI_MODEL || '', url: env.OPENAI_BASE_URL || 'https://api.openai.com/v1', timeout: 30_000 },
  termsVersion: '2026-12-30-draft',
}
if (cfg.prod && cfg.secret.length < 32) throw new Error('APP_SECRET must be at least 32 characters in production')

export const pool = new pg.Pool({ connectionString: cfg.db, max: Number(env.DB_POOL || 15) })
export type Row = Record<string, any>
export type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: Row[]; rowCount: number | null }> }
export const q = async (sql: string, params: any[] = [], db: Db = pool) => (await db.query(sql, params)).rows
export const one = async (sql: string, params: any[] = [], db: Db = pool): Promise<Row | undefined> => (await db.query(sql, params)).rows[0]
export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await pool.connect()
  let broken: Error | undefined
  const onError = (e: Error) => { broken = e }
  c.on('error', onError) // DB가 연결을 끊어도 서버가 죽지 않게 한다
  try {
    // 서버가 작업 중에 얼면(Vercel) 잡은 행이 계속 잠긴다. DB가 스스로 풀게 한다
    await c.query(`BEGIN; SET LOCAL idle_in_transaction_session_timeout='30s'; SET LOCAL lock_timeout='15s'`)
    const r = await fn(c)
    await c.query('COMMIT')
    return r
  } catch (e) {
    await c.query('ROLLBACK').catch((x) => { broken ??= x })
    throw e
  } finally {
    c.off('error', onError)
    c.release(broken)
  }
}

/** 화면에서 번역하는 오류 코드 */
export class AppError extends Error {
  status: number
  code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}
export const fail = (status: number, code: string): never => { throw new AppError(status, code) }
export function must<T>(v: T | undefined | null, code = 'not_found'): T {
  if (v == null) throw new AppError(404, code)
  return v
}

export const sha = (s: string) => createHash('sha256').update(s).digest('hex')
export const hmac = (s: string) => createHmac('sha256', cfg.secret || 'dev-only').update(s).digest('hex')
export const token = () => randomBytes(32).toString('base64url')
export const digits = (n: number) => String(randomInt(0, 10 ** n)).padStart(n, '0')
export const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const code = (prefix: string) => `${prefix}-${Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')}`

const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number, o: object) => Promise<Buffer>
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
export async function hashPassword(p: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}.${(await kdf(p, salt, 32, SCRYPT)).toString('base64')}`
}
export async function checkPassword(p: string, stored: string | null | undefined) {
  // 계정이 없어도 같은 시간이 걸리게 하여 가입 여부를 숨긴다
  const [salt, hash] = (stored || `${'A'.repeat(22)}==.${'A'.repeat(43)}=`).split('.')
  const got = await kdf(p, Buffer.from(salt, 'base64'), 32, SCRYPT)
  return timingSafeEqual(got, Buffer.from(hash, 'base64')) && !!stored
}

/** CHECK가 실제로 예약을 받는 상태인가 */
export const checkOpen = (s: Record<string, any>): boolean => !!cfg.checkOrigin && s.check_open === true && !!s.check_bank
export async function settings(db: Db = pool): Promise<Record<string, any>> {
  return Object.fromEntries((await q('SELECT key, value FROM settings', [], db)).map((r) => [r.key, r.value]))
}
/** 두 주소의 알림을 나누는 조건. 문의 답변은 문의함을 함께 쓰므로 양쪽에 보인다 */
export const NOTICE_HERE = (p: string) => `(starts_with(type,'check_')=${p} OR type='inquiry_answered')`
/** 한 계정을 고객, 전문가, 관리자로 함께 써도 앱마다 제 알림만 보고 센다. 값이 없으면 모두 */
export const NOTICE_APP = z.enum(['customer', 'expert', 'admin']).nullish().catch(null)
export const NOTICE_FOR = (p: string) => `(${p}::text IS NULL OR CASE WHEN type='inquiry_answered' THEN ${p}<>'admin' WHEN link ~ '^/admin(/|$)' THEN ${p}='admin' WHEN link ~ '^/pro(/|$)' THEN ${p}='expert' ELSE ${p}='customer' END)`
export async function notify(db: Db, userId: string, type: string, params: Row = {}, link = '', dedupe: string | null = null) {
  await db.query('INSERT INTO notifications (user_id,type,params,link,dedupe_key) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (dedupe_key) DO NOTHING', [userId, type, params, link, dedupe])
}
export async function notifyShop(db: Db, shopId: string, type: string, params: Row = {}, link = '', dedupe: string | null = null) {
  for (const m of await q('SELECT user_id FROM shop_members WHERE shop_id=$1', [shopId], db)) await notify(db, m.user_id, type, params, link, dedupe && `${dedupe}:${m.user_id}`)
}
export async function track(db: Db, name: string, user: { id: string; is_test: boolean } | null, ref = '', props: Row = {}) {
  await db.query('INSERT INTO events (name,user_id,ref_id,props,is_test) VALUES ($1,$2,$3,$4,$5)', [name, user?.id ?? null, ref, props, user?.is_test ?? false])
}
export async function audit(db: Db, actor: string | null, action: string, target = '', detail: Row = {}, ip = '') {
  await db.query('INSERT INTO audit_logs (actor_id,action,target,detail,ip) VALUES ($1,$2,$3,$4,$5)', [actor, action, target, detail, ip])
}

/** 현지 날짜·시각 → UTC. 서비스 국가(베트남·한국)는 서머타임이 없다. */
export function localToUtc(date: string, time: string, tz: string): Date {
  const guess = new Date(`${date}T${time}:00Z`)
  const shown = new Date(guess.toLocaleString('sv-SE', { timeZone: tz }).replace(' ', 'T') + 'Z')
  return new Date(guess.getTime() - (shown.getTime() - guess.getTime()))
}
export const localDate = (d: Date, tz: string) => d.toLocaleDateString('sv-SE', { timeZone: tz })
export const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)

export function csv(rows: Row[]): string {
  const cell = (v: any) => {
    let s = v == null ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v)
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}` // 수식 주입 방지
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  if (!rows.length) return '\uFEFF'
  const cols = Object.keys(rows[0])
  return '\uFEFF' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n')
}
