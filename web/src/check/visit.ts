// 방문 기록을 보낸다. 누구인지는 보내지 않고, 이 브라우저에만 둔 무작위 번호로 다시 온 것인지만 안다
import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { LOGIN_HOSTS, pageOf, type Area, type From, type PageName } from '../../../shared/visit.ts'
import { LANGS } from '../../../shared/lang.ts'

const GAP = 30 * 60_000, IDLE = 3 * 60_000 // 30분 넘게 쉬었다 오면 새 방문, 3분 넘게 손대지 않으면 보고 있지 않은 것으로 본다
const mem = new Map<string, string>()
const get = (k: string) => { try { return localStorage.getItem(k) } catch { return mem.get(k) ?? null } }
const put = (k: string, v: string) => { mem.set(k, v); try { localStorage.setItem(k, v) } catch { /* 저장을 막은 브라우저 */ } }
const uid = () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128; return [...b].map((x, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + x.toString(16).padStart(2, '0')).join('') }

/** 들어온 곳. 화면이 주소를 바꾸기 전에 읽어 둔다. 안드로이드 앱이 열면 앞 사이트 자리에 android-app://앱이름 이 온다. 통합 로그인 코드를 달고 오면 모비로에서 온 것이다 */
const came: From & { medium?: string; campaign?: string } = (() => {
  const p = new URLSearchParams(location.search), cut = (k: string, n: number) => p.get(k)?.slice(0, n) || undefined
  let ref: string | undefined
  const droid = /^android-app:\/\/([\w.]+)/.exec(document.referrer)?.[1]
  if (droid) ref = droid; else try { const u = new URL(document.referrer); if (u.host !== location.host && !LOGIN_HOSTS.includes(u.host)) ref = u.host } catch { /* 없음 */ }
  return { ref, utm: cut('utm_source', 60) ?? (/[#&]mobiro_code=/.test(location.hash) ? 'mobiro' : undefined), medium: cut('utm_medium', 40), campaign: cut('utm_campaign', 80), click: p.has('gclid') ? 'google' : p.has('fbclid') ? 'facebook' : p.has('ttclid') ? 'tiktok' : undefined, app: matchMedia('(display-mode: standalone)').matches || undefined }
})()
type Now = { id: string; last: number; sig: string; landing: PageName; from: typeof came }

let area: Area | null = null, page: PageName = 'home', views = 0, since = 0, seen = 0, fresh = 0 // fresh: 아직 보내지 않은 것이 시작된 때
const times: Partial<Record<PageName, number>> = {}
const bank = () => { if (since) { const ms = Math.min(Date.now(), seen + IDLE) - since; if (ms > 0) times[page] = (times[page] ?? 0) + ms; since = 0 } }
const wake = () => { const t = Date.now(); if (document.hidden) return; if (since && t - seen > IDLE) bank(); if (!since) since = t; if (!fresh) fresh = t; seen = t }
/** 지금 방문. 쉬었다 왔거나 다른 곳을 거쳐 다시 들어왔으면 새로 시작한다 */
function visit(): Now {
  const key = 'visit_' + area, sig = [came.utm, came.campaign, came.click, came.ref].filter(Boolean).join('|'), t = Date.now()
  let v: Now | null = null
  try { v = JSON.parse(get(key) ?? 'null') } catch { /* 깨진 값 */ }
  if (!v?.id || (fresh || t) - v.last > GAP || (sig && sig !== v.sig)) { const old = v && sig === v.sig; v = { id: uid(), last: t, sig, landing: page, from: old ? { app: came.app } : came } }
  v.last = t; put(key, JSON.stringify(v))
  return v
}
function send() {
  if (!area) return
  const on = !!since
  bank(); if (on && !document.hidden) since = Date.now()
  if (!navigator.onLine) return // 연결되면 모은 시간을 함께 보낸다
  const pages = Object.fromEntries(Object.entries({ [page]: 0, ...times }).map(([k, ms]) => [k, Math.round(ms / 1000)]).filter(([k, s]) => s || k === page))
  if (!views && !Object.values(pages).some(Boolean)) return
  let who = get('visitor'); if (!who) put('visitor', who = uid())
  const v = visit(), lang = LANGS.find((l) => l === document.documentElement.lang) ?? 'vi', n = views
  views = 0; fresh = since; for (const k of Object.keys(times)) delete times[k as PageName]
  const body = JSON.stringify({ id: v.id, visitor: who, area, landing: v.landing, lang, views: Math.min(n, 500), pages, auto: navigator.webdriver || undefined, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, from: v.from })
  // 화면이 닫히는 순간에는 fetch가 끊길 수 있어 sendBeacon을 먼저 쓴다
  if (!navigator.sendBeacon?.('/api/check/visit', new Blob([body], { type: 'application/json' }))) void fetch('/api/check/visit', { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body }).catch(() => {})
}
function start() {
  const turn = () => { if (document.hidden) send(); else wake() }
  document.addEventListener('visibilitychange', turn); addEventListener('pagehide', send)
  for (const e of ['pointerdown', 'scroll', 'keydown', 'touchstart']) addEventListener(e, wake, { passive: true, capture: true })
}
/** 화면을 옮길 때마다 앞 화면을 본 시간과 함께 적는다 */
export function useVisit(of: Area) {
  const { pathname } = useLocation()
  useEffect(() => {
    if (!area) { area = of; start() }
    bank(); page = pageOf(of, pathname); views++; wake()
    // 첫 화면이 다 뜬 뒤에 보내 느려지지 않게 한다
    const id = setTimeout(send, 800)
    return () => clearTimeout(id)
  }, [of, pathname])
}
