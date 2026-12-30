import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { AppError, cfg, fail, must, one, type Db } from './core.ts'
import type { User } from './bookings.ts'
import { timingSafeEqual } from 'node:crypto'
import type { IncomingHttpHeaders } from 'node:http'
import { BASE, mountOf } from '../shared/path.ts'
export { BASE, mountOf, rewriteUrl } from '../shared/path.ts'

declare module 'fastify' {
  interface FastifyRequest { user: User | null; tokenHash: string; elevated: boolean }
}
export const COOKIE = 'care_session'
export const uuid = z.uuid()
export const idOf = (req: FastifyRequest) => uuid.parse((req.params as any).id)
export const day = z.iso.date()
export const money = z.number().int().min(0).max(100_000_000_000)
export const text = (max: number, min = 0) => z.string().trim().min(min).max(max)

export function need(req: FastifyRequest, ...roles: string[]): User {
  if (!req.user) throw new AppError(401, 'login_required')
  if (roles.length && !roles.includes(req.user.role)) throw new AppError(403, 'forbidden')
  return req.user
}
/** 수수료·정산·권한 등 주요 작업은 최근 10분 내 비밀번호 재확인이 필요 */
export function needElevated(req: FastifyRequest, ...roles: string[]): User {
  const u = need(req, ...roles)
  if (!req.elevated) fail(403, 'elevation_required')
  return u
}
export async function shopOf(req: FastifyRequest, ownerOnly = false) {
  const u = need(req)
  const shop = must(await one(`SELECT s.*, m.role AS member_role, c.timezone, c.currency FROM shop_members m JOIN shops s ON s.id=m.shop_id JOIN countries c ON c.code=s.country WHERE m.user_id=$1`, [u.id]), 'no_shop')
  if (ownerOnly && shop.member_role !== 'owner') fail(403, 'forbidden')
  return { u, shop }
}
export const underCheck = (req: FastifyRequest) => mountOf(req.originalUrl) === BASE
/** mobiro.co 서버가 넘겨준 요청인지 */
export const forwarded = (h: IncomingHttpHeaders) => {
  const a = Buffer.from(String(h['x-mobiro-key'] ?? '')), b = Buffer.from(cfg.proxyKey)
  return !!b.length && a.length === b.length && timingSafeEqual(a, b)
}
/** 옛 주소의 경로를 /check 아래의 새 경로로 */
export const moved = (url: string) => { const r = url.replace(/^\/pro(?=\/|\?|$)/, '/expert'); return BASE + (/^\/(\?|$)/.test(r) ? r.slice(1) : r) }
/** /check를 쓰기 전의 CHECK 주소. 새 주소로 넘기고, 열어 둔 옛 창의 요청은 그대로 받는다 */
export const oldCheck = (req: FastifyRequest) => !mountOf(req.originalUrl) && !!cfg.checkOrigin && cfg.checkOrigin !== cfg.origin && req.host === new URL(cfg.checkOrigin).host
/** CHECK에서 온 요청인지. 알림처럼 함께 쓰는 데이터를 서비스별로 나눌 때 쓴다 */
export const isCheck = (req: FastifyRequest) => !!cfg.checkOrigin && (underCheck(req) || oldCheck(req))
/** 지역이 해당 서비스에서 운영 중인지 확인한다 */
export async function regionFor(service: 'care' | 'check', id: number, db?: Db) {
  const r = await one('SELECT * FROM regions WHERE id=$1 AND active AND $2=ANY(services)', [id, service], db)
  return r ?? fail(400, 'invalid_input')
}
export const sendCsv = (reply: FastifyReply, name: string, body: string) =>
  reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${name}.csv"`).send(body)
