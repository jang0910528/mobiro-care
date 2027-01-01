import type { FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { AppError, cfg, fail, must, one, type Db } from './core.ts'
import type { User } from './bookings.ts'

declare module 'fastify' {
  interface FastifyRequest { user: User | null; tokenHash: string; elevated: boolean }
}
export const COOKIE = 'care_session'
export const uuid = z.uuid()
export const idOf = (req: FastifyRequest) => uuid.parse((req.params as any).id)
export const day = z.iso.date()
/** 목록을 거르는 기간. 비우면 처음부터 또는 끝까지다 */
export const span = { from: day.or(z.literal('')).default(''), to: day.or(z.literal('')).default('') }
/** 베트남 날짜로 기간 안인지. a, b는 from과 to의 자리 번호 */
export const inSpan = (at: string, a: number, b: number) => `($${a}='' OR (${at} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date>=NULLIF($${a},'')::date) AND ($${b}='' OR (${at} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date<=NULLIF($${b},'')::date)`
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
/** CHECK 주소(check.mobiro.co)로 온 요청인지. Care와 같은 서버를 쓰므로 주소로 가르고, 알림처럼 함께 쓰는 데이터도 이것으로 나눈다 */
export const isCheck = (req: FastifyRequest) => !!cfg.checkOrigin && req.host === new URL(cfg.checkOrigin).host
/** CHECK이 /check, /pro 아래에 있던 때의 주소면 지금 주소를 준다 */
export const moved = (url: string) => {
  const r = url.replace(/^\/check(?=\/|\?|$)/, '').replace(/^\/pro(?=\/|\?|$)/, '/expert')
  return r === url ? '' : '/' + r.replace(/^[/\\]+/, '') // 다른 사이트(//…)로 새지 않게
}
/** 지역이 해당 서비스에서 운영 중인지 확인한다 */
export async function regionFor(service: 'care' | 'check', id: number, db?: Db) {
  const r = await one('SELECT * FROM regions WHERE id=$1 AND active AND $2=ANY(services)', [id, service], db)
  return r ?? fail(400, 'invalid_input')
}
export const sendCsv = (reply: FastifyReply, name: string, body: string) =>
  reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${name}.csv"`).send(body)
