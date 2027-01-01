// 잘로 로그인 버튼. 잘로는 Safari와 Chrome에서만 "잘로 앱으로 로그인"을 보여 주므로, 다른 곳에서 열었으면 그 브라우저로 내보낸다(docs/SCREENS.md)
import { CircleCheck, ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api, useApp, type ApiError } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Form } from '../ui.tsx'
import './zalo.css'

/** home은 iPhone 홈 화면 앱, inside는 카카오톡 같은 앱 안의 창, desk는 휴대폰에서 켠 데스크탑 보기 */
type Where = 'pc' | 'phone' | 'desk' | 'inside' | 'home'
const ua = navigator.userAgent, apple = /iPhone|iPod/.test(ua), phone = apple || (/Android/.test(ua) && /Mobile/.test(ua))
const where: Where = apple && (navigator as any).standalone === true && !/Safari\//.test(ua) ? 'home'
  : phone && (/KAKAOTALK|Zalo|FBAN|FBAV|FB_IAB|Instagram|Line\/|NAVER\(|TikTok|musical_ly|BytedanceWebview|; wv\)/i.test(ua) || (apple && !/Safari\//.test(ua))) ? 'inside'
  : phone ? 'phone' : navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 600 ? 'desk' : 'pc'
const browser = apple ? 'Safari' : 'Chrome'
/** 이 주소를 Safari나 Chrome에서 여는 주소 */
const outside = (url: string) => {
  if (/KAKAOTALK/i.test(ua)) return 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url)
  if (apple) return 'x-safari-' + url
  const u = new URL(url)
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.slice(0, -1)};package=com.android.chrome;end`
}
/** 홈 화면 앱이 시작한 로그인. 앱이 꺼졌다 켜져도 번호를 적을 수 있게 잠깐 둔다 */
type Kept = { secret: string; at: number; back: string }
const KEY = 'zalo-app', LIVE = 10 * 60_000
const kept = (): Kept | null => { try { const k = JSON.parse(localStorage.getItem(KEY)!); return k && Date.now() - k.at < LIVE ? k : null } catch { return null } }
const keep = (k: Kept | null) => { try { if (k) localStorage.setItem(KEY, JSON.stringify(k)); else localStorage.removeItem(KEY) } catch { /* 저장을 막아 두어도 이 화면에서는 된다 */ } }
const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, '0')).join('')
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
/** 번호로 로그인한다. 처음 온 사람이면 가입을 기다리는 잘로 이름을 준다 */
const claim = async (secret: string, code: string) => { const r = await api<{ name: string | null }>('POST', '/auth/zalo/app', { secret, code }); keep(null); return r.name }

export function ZaloButton({ href, label, wait }: { href: string; label: string; wait: (name: string) => void }) {
  const { t, lang, toast, refresh } = useApp()
  const [app, setApp] = useState<Kept & { id: string } | null>(null), [open, setOpen] = useState(() => where === 'home' && !!kept()), [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (where !== 'home') return
    const k = kept() ?? { secret: random(), at: Date.now(), back: location.pathname + location.search }
    hash(k.secret).then((id) => setApp({ ...k, id }), () => {})
  }, [])
  // 밖의 브라우저가 열리면 이 화면은 뒤로 물러난다. 그대로 보이면 열리지 않은 것이다
  const pressed = () => {
    if (where === 'home') { if (app) keep({ ...app, at: Date.now() }); return setOpen(true) }
    setTimeout(() => { if (!document.hidden) setStuck(true) }, 1500)
  }
  const mark = <span className="zmark" aria-hidden>Zalo</span>, here = location.origin + href
  const plain = <a className="wbtn zalo" href={href}>{mark}{label}</a>, stay = <a className="link" href={href}>{t('zb.here')}</a>
  const hint = (k: string) => <p className="zhint">{t(k, { browser })}</p>
  if (where === 'pc') return plain
  if (where === 'phone' || where === 'desk') return <div className="zbox">{plain}{hint(where === 'desk' ? 'zb.desk' : 'zb.tap')}{where === 'phone' && <a className="zpic" href={href} tabIndex={-1} aria-hidden><span>Zalo</span>Đăng nhập qua ứng dụng Zalo</a>}</div>
  if (where === 'inside') return <div className="zbox"><a className="wbtn zalo" href={outside(here)} onClick={pressed}>{mark}{label}<ExternalLink size={18} aria-hidden /></a>{hint('zb.out')}
    {stuck && <div className="zstuck" role="status"><b>{t('zb.stuck', { browser })}</b><p>{t('zb.stuck_how', { browser })}</p>
      <button type="button" className="btn line" onClick={() => navigator.clipboard.writeText(here).then(() => toast(t('ck.copied')), () => toast(t('ck.copy_failed'), true))}>{t('zb.copy')}</button>{stay}</div>}</div>
  // 비밀값을 만들지 못하는 기기에서는 보통 로그인으로 둔다
  if (!app) return plain
  const safari = `${here}${href.includes('?') ? '&' : '?'}app=${app.id}&lang=${lang}`
  return <div className="zbox">{!open ? <><a className="wbtn zalo" href={outside(safari)} onClick={pressed}>{mark}{label}<ExternalLink size={18} aria-hidden /></a>{hint('zb.home')}</>
    : <div className="zcode"><p>{t('zb.code_how')}</p><Form submit={t('zb.code_go')} fields={[{ k: 'code', label: t('zb.code'), type: 'tel', req: true, auto: 'one-time-code' }]} onSubmit={async (v) => { const name = await claim(app.secret, String(v.code).replace(/\D/g, '')); if (name) wait(name); else await refresh() }} />
      <a className="link" href={outside(safari)} onClick={pressed}>{t('zb.again')}</a></div>}
    {open && <a className="link" href={href}>{t('zb.here')}</a>}</div>
}

/** Safari에서 잘로를 확인한 뒤의 화면. 앱에 적을 번호를 보여 준다 */
export function AppLogin() {
  const { t, lang, setLang, toast, refresh } = useApp(), go = useNavigate(), at = useLocation()
  const [code] = useState(() => /^#(\d{6})$/.exec(at.hash)?.[1]), [busy, setBusy] = useState(() => !!code && !!kept())
  const want = new URLSearchParams(at.search).get('lang')
  useEffect(() => {
    if ((want === 'ko' || want === 'vi' || want === 'en') && want !== lang) setLang(want)
    // 앱 안에서 그대로 돌아왔으면 번호를 적지 않아도 된다
    const k = kept()
    if (!code || !k) return
    claim(k.secret, code).then(async () => { await refresh(); location.replace(k.back) }, (e: ApiError) => { if (e.code !== 'app_code_wrong') toast(t('err.' + e.code), true); setBusy(false) })
  }, [])
  if (busy) return <div className="fullpage" role="status"><div className="spinner" /></div>
  return <Page title={t('zb.title')}><div className="pad narrow">{!code ? <p className="note warn" role="alert">{t('zb.failed')}</p>
    : <div className="zdone2"><span className="zok"><CircleCheck size={22} aria-hidden />{t('zb.done')}</span><p>{t('zb.done_how', { app: 'MOBIRO CHECK' })}</p>
      <output aria-label={code.split('').join(' ')}>{code.slice(0, 3)} {code.slice(3)}</output>
      <button type="button" className="btn line" onClick={() => navigator.clipboard.writeText(code).then(() => toast(t('ck.copied')), () => toast(t('ck.copy_failed'), true))}>{t('ck.copy')}</button>
      <p className="small muted">{t('zb.done_time')} {t('zb.done_safe')}</p></div>}</div></Page>
}
