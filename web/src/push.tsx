// 휴대폰 푸시 알림 켜기와 끄기. 고객, 전문가, 관리자 화면이 함께 쓴다(CHECK 주소에서만)
import { Bell, BellRing } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, ApiError, useApp } from './lib.tsx'
import { Btn } from './ui.tsx'
import './push.css'

export type PushApp = 'customer' | 'expert' | 'admin'
const SCOPE = { customer: '/push/', expert: '/expert/push/', admin: '/admin/push/' } as const
const mark = (app: PushApp) => 'push-' + app // 켠 사람의 id. 다른 사람이 로그인하면 이어받지 않는다
const kept = (app: PushApp) => { try { return localStorage.getItem(mark(app)) } catch { return null } }
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
const installed = () => (navigator as any).standalone === true || matchMedia('(display-mode: standalone)').matches
/** 카카오톡, 잘로, 페이스북 안에서 열린 창에는 푸시가 없다 */
const inside = () => /KAKAOTALK|Zalo|FBAN|FBAV|Instagram|Line\//i.test(navigator.userAgent)
const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
type State = 'on' | 'off' | 'blocked' | 'install' | 'browser'
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

async function worker(app: PushApp): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register('/push-sw.js', { scope: SCOPE[app] })
  if (!reg.active) await new Promise<void>((ok, no) => {
    const w = reg.installing ?? reg.waiting; if (!w) return ok()
    const id = setTimeout(() => no(new ApiError('push_failed')), 10_000)
    const see = () => { if (w.state === 'activated') { clearTimeout(id); ok() } else if (w.state === 'redundant') { clearTimeout(id); no(new ApiError('push_failed')) } }
    w.addEventListener('statechange', see); see()
  })
  return reg
}
/** 브라우저에 등록하고 서버에 알린다. 서버의 열쇠가 바뀌었으면 다시 등록한다 */
async function join(app: PushApp, lang: string, user: string) {
  const reg = await worker(app), { key } = await api('GET', '/push/key'), k = bytes(key)
  let sub = await reg.pushManager.getSubscription()
  const had = sub?.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey)
  if (sub && had && (had.length !== k.length || had.some((x, i) => x !== k[i]))) { await sub.unsubscribe(); sub = null }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k })
  const { endpoint, keys } = sub.toJSON()
  await api('POST', '/push', { user, app, lang, endpoint, keys: { p256dh: keys!.p256dh, auth: keys!.auth } })
  return sub
}
const subOf = async (app: PushApp) => (await navigator.serviceWorker.getRegistration(SCOPE[app]))?.pushManager.getSubscription() ?? null

/** 켜 둔 사람이 앱을 열 때마다 주소와 로그인을 새로 이어 준다. 알림을 누르면 그 화면으로 간다 */
export function usePush(app: PushApp) {
  const { me, lang, refresh, boot } = useApp(), id = me?.id, here = location.origin === boot.check?.url
  useEffect(() => { if (here && id && kept(app) === id && able() && Notification.permission === 'granted') join(app, lang, id).catch(() => {}) }, [here, id, lang, app])
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const on = (e: MessageEvent) => {
      if (e.data?.push === 'new') refresh().catch(() => {})
      if (e.data?.push === 'open' && new URL(e.data.url).origin === location.origin) location.assign(e.data.url)
    }
    navigator.serviceWorker.addEventListener('message', on); navigator.serviceWorker.startMessages?.()
    return () => navigator.serviceWorker.removeEventListener('message', on)
  }, [refresh])
}
export function PushCard({ app }: { app: PushApp }) {
  const { t, me, lang, toast, boot } = useApp()
  const [state, setState] = useState<State | null>(null), [busy, setBusy] = useState(false)
  const look = useCallback(async () => {
    if (inside()) return setState('browser')
    if (!able()) return setState(ios() && !installed() ? 'install' : 'browser')
    if (Notification.permission === 'denied') return setState('blocked')
    setState(Notification.permission === 'granted' && kept(app) === me!.id && await subOf(app).catch(() => null) ? 'on' : 'off')
  }, [app, me])
  useEffect(() => { look() }, [look])
  if (!me || !state || location.origin !== boot.check?.url) return null
  const act = async (f: () => Promise<void>) => { setBusy(true); try { await f() } catch (e) { toast(t(e instanceof ApiError ? 'err.' + e.code : 'err.push_failed'), true) } finally { setBusy(false); look() } }
  const on = () => act(async () => {
    // 허락을 묻는 창은 누른 직후에만 뜬다
    if (await Notification.requestPermission() !== 'granted') return
    await join(app, lang, me.id); localStorage.setItem(mark(app), me.id); toast(t('pu.done'))
  })
  const off = () => act(async () => { localStorage.removeItem(mark(app)); const s = await subOf(app); if (s) { await api('DELETE', '/push', { endpoint: s.endpoint }); await s.unsubscribe() } })
  const test = () => act(async () => { const s = await subOf(app); if (s) { await api('POST', '/push/test', { endpoint: s.endpoint }); toast(t('pu.sent')) } })
  return <div className={'pushcard ' + state}>{state === 'on' ? <BellRing size={24} aria-hidden /> : <Bell size={24} aria-hidden />}
    <div><h2>{t(`pu.${state}`)}</h2>{state === 'install' ? <><p>{t('pu.install_d')}</p><ol><li>{t('pu.i1')}</li><li>{t('pu.i2')}</li><li>{t('pu.i3')}</li></ol></> : <p>{t(state === 'browser' ? (ios() ? 'pu.browser_ios' : 'pu.browser_d') : state === 'off' ? `pu.off_${app}` : `pu.${state}_d`)}</p>}
      {state === 'off' && <Btn busy={busy} onClick={on}>{t('pu.turn_on')}</Btn>}
      {state === 'on' && <p className="pushact"><button type="button" className="link" disabled={busy} onClick={test}>{t('pu.test')}</button><button type="button" className="link" disabled={busy} onClick={off}>{t('pu.turn_off')}</button></p>}</div></div>
}
