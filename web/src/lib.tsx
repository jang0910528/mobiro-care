import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useUpdate } from './update.ts'
import ko from '../../shared/i18n/ko.json'
import vi from '../../shared/i18n/vi.json'
import en from '../../shared/i18n/en.json'
import { inEnglish, LANGS, LOCALE, type Lang } from '../../shared/lang.ts'

export type Row = Record<string, any>
export type { Lang }
export class ApiError extends Error {
  code: string
  fields: string[]
  constructor(code: string, fields: string[] = []) { super(code); this.code = code; this.fields = fields }
}
/** 알림을 나누는 앱. Care 화면은 나누지 않는다 */
export type Side = 'customer' | 'expert' | 'admin'
export const sideOf = (service?: 'check'): Side | undefined => (/^\/admin(\/|$)/.test(location.pathname) ? 'admin' : service !== 'check' ? undefined : /^\/expert(\/|$)/.test(location.pathname) ? 'expert' : 'customer')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 조회는 통신 실패 시 두 번 더 시도한다. 변경 요청은 자동 재시도하지 않는다(중복 처리 방지 키가 있는 화면에서 사용자가 다시 누른다). */
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const tries = method === 'GET' ? 3 : 1
  for (let i = 0; ; i++) {
    let r: Response
    try {
      r = await fetch('/api' + path, { method, credentials: 'same-origin', signal: AbortSignal.timeout(body instanceof FormData ? 120_000 : 15_000), headers: body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined })
    } catch {
      if (i + 1 < tries) { await wait(500 * (i + 1)); continue }
      throw new ApiError('network')
    }
    const j = await r.json().catch(() => null)
    if (r.ok) {
      if (method !== 'GET' && path.startsWith('/admin/check/')) dispatchEvent(new Event('todo')) // 관리자 할 일의 수를 다시 센다
      return j as T
    }
    if (r.status >= 502 && i + 1 < tries) { await wait(700); continue }
    throw new ApiError(j?.error ?? 'server_error', j?.fields)
  }
}
/** 큰 사진은 보내기 전에 줄인다. 줄이지 못하면 그대로 보낸다 */
async function lighter(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size < 2_000_000) return file
  try {
    const img = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas')
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    img.close()
    return await new Promise((ok) => c.toBlob((b) => ok(b ?? file), 'image/jpeg', 0.85))
  } catch { return file }
}
export async function upload(kind: string, file: File): Promise<{ id: string; mime: string }> {
  const f = new FormData()
  f.append('file', await lighter(file), file.name)
  return api('POST', `/files?kind=${kind}`, f)
}
export const fileUrl = (id: string) => `/api/files/${id}`

type App = {
  lang: Lang; setLang: (l: Lang) => void
  t: (key: string, params?: Row) => string
  /** 데이터의 name_ko / name_vi 중 현재 언어 */
  L: (row: Row | undefined | null, field: string) => string
  service?: 'check'
  boot: Row; me: Row | null; shop: Row | null; unread: number
  /** 전문가 기록. 없으면 null, 아직 모르면 undefined */
  expert?: Row | null
  refresh: () => Promise<void>
  toast: (msg: string, bad?: boolean) => void
  money: (v: number | null | undefined, currency?: string) => string
  date: (v: string | Date | null | undefined, opts?: { time?: boolean; tz?: string; long?: boolean }) => string
  cat: (id: number) => Row | undefined
}
const Ctx = createContext<App>(null!)
export const useApp = () => useContext(Ctx)
const DICT: Record<Lang, Record<string, string>> = { ko, vi, en: { ...vi, ...en } }

/** 고르지 않았거나 그 화면에 없는 언어면 베트남어다 */
const known = (l: unknown, service?: 'check'): Lang => LANGS.find((x) => x === l && (service === 'check' || x !== 'en')) ?? 'vi'

export function AppProvider({ children, service, offline }: { children: ReactNode; service?: 'check'; offline?: boolean }) {
  // 현장처럼 통신이 없는 곳에서도 열리도록 마지막 화면 설정과 로그인한 사람(이름만)을 둔다
  const [kept] = useState<Row | null>(() => { try { return offline ? JSON.parse(localStorage.getItem('check-boot') ?? 'null') : null } catch { return null } })
  const [lang, setLangState] = useState<Lang>(() => known(localStorage.getItem('lang'), service))
  const [boot, setBoot] = useState<Row | null>(kept?.boot ?? null)
  const [session, setSession] = useState<Row>(kept?.session ?? { user: undefined })
  const [failed, setFailed] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; id: number } | null>(null)
  const chosen = useRef(!!localStorage.getItem('lang'))
  useUpdate(service === 'check' || /^\/admin(\/|$)/.test(location.pathname))

  const refresh = useCallback(async () => {
    const s = await api('GET', '/me' + (sideOf(service) ? `?app=${sideOf(service)}` : ''))
    setSession(s)
    if (s.user && !chosen.current) setLangState(known(s.user.lang, service))
  }, [service])
  const load = useCallback(() => {
    setFailed(false)
    Promise.all([api('GET', '/bootstrap' + (service ? `?service=${service}` : '')).then(setBoot), refresh()]).catch(() => { if (!kept) setFailed(true) })
  }, [refresh, service, kept])
  useEffect(load, [load])
  useEffect(() => { document.documentElement.lang = lang }, [lang])
  useEffect(() => {
    if (!offline || !boot || session.user === undefined) return
    const u = session.user
    if (u) try { localStorage.setItem('check-boot', JSON.stringify({ boot, session: { user: { id: u.id, name: u.name, lang: u.lang, role: u.role }, expert: session.expert } })) } catch { /* 저장 공간이 없으면 다음에 */ }
    else localStorage.removeItem('check-boot')
  }, [offline, boot, session])
  useEffect(() => {
    if (!msg) return
    const id = setTimeout(() => setMsg(null), 3500)
    return () => clearTimeout(id)
  }, [msg])
  // 앱이 백그라운드에서 돌아오면 세션과 알림 수를 갱신
  useEffect(() => {
    const f = () => document.visibilityState === 'visible' && refresh().catch(() => {})
    document.addEventListener('visibilitychange', f)
    addEventListener('online', f)
    return () => { document.removeEventListener('visibilitychange', f); removeEventListener('online', f) }
  }, [refresh])

  const app = useMemo<App | null>(() => {
    const over = new Map((boot?.translations ?? []).map((x: Row) => [`${x.lang}:${x.key}`, x.value]))
    const t = (key: string, params: Row = {}) => String(over.get(`${lang}:${key}`) ?? DICT[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''))
    return {
      lang, t, service, boot: boot ?? {}, me: session.user ?? null, shop: session.shop ?? null, expert: session.expert, unread: session.unread ?? 0, refresh,
      setLang: (l) => {
        chosen.current = true
        localStorage.setItem('lang', l)
        setLangState(l)
        if (session.user) api('PATCH', '/me', { lang: l }).catch(() => {})
      },
      L: (row, f) => (lang === 'en' && row && (row[`${f}_en`] || inEnglish(row[`${f}_vi`]))) || row?.[`${f}_${lang}`] || row?.[`${f}_${lang === 'ko' ? 'vi' : 'ko'}`] || '',
      toast: (text, bad) => setMsg({ text, bad, id: Date.now() }),
      // 통화는 언어가 아니라 서비스 국가를 따른다
      money: (v, c = 'VND') => (v == null ? '-' : new Intl.NumberFormat(c === 'KRW' ? 'ko-KR' : 'vi-VN', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v)),
      date: (v, o = {}) => {
        if (!v) return '-'
        const plain = typeof v === 'string' && v.length === 10
        return new Intl.DateTimeFormat(LOCALE[lang], { timeZone: plain ? 'UTC' : o.tz ?? 'Asia/Ho_Chi_Minh', month: o.long ? 'long' : '2-digit', day: '2-digit', ...(o.long ? { weekday: 'short' } : { year: 'numeric' }), ...(o.time ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}) }).format(new Date(v))
      },
      cat: (id) => boot?.categories.find((c: Row) => c.id === id),
    }
  }, [lang, boot, session, refresh, service])

  if (failed) return <div className="fullpage"><p>{app!.t('err.network')}</p><button className="btn" onClick={load}>{app!.t('retry')}</button></div>
  if (!boot || session.user === undefined) return <div className="fullpage" role="status" aria-label="Loading"><div className="spinner" /></div>
  return <Ctx.Provider value={app!}>{children}<div className="toasts" role="status" aria-live="polite">{msg && <div key={msg.id} className={'toast' + (msg.bad ? ' bad' : '')}>{msg.text}</div>}</div></Ctx.Provider>
}

export function useApi<T = any>(path: string | null) {
  const [s, set] = useState<{ data?: T; error?: ApiError; path?: string | null }>({})
  const [n, bump] = useState(0)
  useEffect(() => {
    if (!path) return
    let live = true
    api<T>('GET', path).then((data) => live && set({ data, path }), (error) => live && set({ error, path }))
    return () => { live = false }
  }, [path, n])
  const reload = useCallback(() => bump((x) => x + 1), [])
  const fresh = s.path === path
  return { data: fresh ? s.data : undefined, error: fresh ? s.error : undefined, reload }
}

/** 버튼 한 번에 요청 한 번. 처리 중에는 다시 눌러도 무시한다. */
export function useAction() {
  const { t, toast } = useApp()
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusy(true)
    try {
      await fn()
      if (done) toast(done)
      return true
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      if (e.code !== 'cancelled') toast(t('err.' + e.code), true)
      return false
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }, [t, toast])
  return { busy, run }
}
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''))
export const isoDay = (offset = 0, tz = 'Asia/Ho_Chi_Minh') => new Date(Date.now() + offset * 864e5).toLocaleDateString('sv-SE', { timeZone: tz })
/** 그 언어로 옮긴 리포트의 글. 예시는 옮긴 글이 둘이다 */
export const textsIn = (d: Row, lang: Lang): Row | null => (d.translations ?? [d.translation]).find((x: Row | null) => x?.lang === lang)?.texts ?? null
