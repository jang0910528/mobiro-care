// 고객 로그인: 잘로와 이메일 두 가지(docs/SCREENS.md). 전화번호는 인증하지 않고 연락처로만 받는다
import { Mail } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { api, useApp, type ApiError, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Form, joinFields, LangRow, Login, type F } from '../ui.tsx'
import { ZaloButton } from './Zalo.tsx'
import { ZaloDone } from './ZaloDone.tsx'

const NOTE: Record<string, string> = { off: 'ck.si_off', failed: 'ck.si_failed', blocked: 'err.account_blocked' }
/** 잘로나 모비로에서 확인을 마치고 가입을 기다리는 사람 */
type Wait = { by: 'zalo' | 'mobiro'; name: string }

export function SignIn() {
  const { t, lang, setLang, boot, toast, refresh } = useApp()
  const here = useLocation(), [sp, setSp] = useSearchParams()
  const box = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState<'' | 'mail' | 'join'>(''), [note, setNote] = useState(''), [wait, setWait] = useState<Wait | null>(null)
  useEffect(() => {
    const r = sp.get('zalo')
    if (r) { if (r !== 'new') setNote(NOTE[r] ?? NOTE.failed!); setSp((o) => { o.delete('zalo'); return o }, { replace: true }) }
    void (async () => {
      const name = async (path: string) => (await api('GET', path).catch(() => null))?.name as string | undefined
      const z = boot.zalo && await name('/auth/zalo/link'), m = !z && boot.mobiro.sso && await name('/auth/mobiro/join')
      if (z || m) setWait({ by: z ? 'zalo' : 'mobiro', name: z || m })
      // 예약하던 화면으로 돌아오면 가입 칸이 한참 아래에 있다
      if (r === 'new') setTimeout(() => box.current?.scrollIntoView({ block: 'start' }), 60)
    })()
    // 처음 열 때 한 번만 읽는다
  }, [])
  const reset = () => { setOn(''); setNote(''); if (wait?.by === 'zalo') api('DELETE', '/auth/zalo/link').catch(() => {}); setWait(null) }
  const join = (path: string) => async (v: Row) => {
    try { await api('POST', path, { ...v, country: boot.countries[0].code, source: sessionStorage.getItem('source') || undefined }) } catch (e) {
      if ((e as ApiError).code !== 'ticket_expired') throw e
      reset(); return setNote('ck.si_expired')
    }
    setLang(v.lang)
    await refresh()
  }
  /** 쓰던 계정으로 로그인하면 기다리던 잘로를 이어 둔다. 잇지 못해도 로그인은 그대로다 */
  const link = async () => {
    if (wait?.by !== 'zalo') return
    try { await api('POST', '/auth/zalo/link'); toast(t('cp.wel_zalo_linked')) } catch (e) { const c = (e as ApiError).code; toast(t(c === 'ticket_expired' ? 'ck.si_expired' : 'err.' + c), true) }
  }
  const name: F = { k: 'name', label: t('f.name'), req: true, auto: 'name' }, phone: F = { k: 'phone', label: t('cp.wel_phone'), type: 'tel', req: true, auto: 'tel', hint: t('ck.si_phone_d') }
  const other = <button type="button" className="link" onClick={reset}>{t('cp.wel_other')}</button>
  const have = <button type="button" className="link" onClick={() => { setNote(''); setOn('mail') }}>{t('ck.si_have')}</button>
  const mark = <span className="zmark" aria-hidden>Zalo</span>
  return <div className="signin" ref={box}>{note && <p className="note warn" role="alert">{t(note)}</p>}
    {on === 'mail' ? <>{wait?.by === 'zalo' && <p className="note">{t('ck.si_link', { name: wait.name })}</p>}<Login emailOnly done={link} />{!wait && <button type="button" className="link" onClick={() => setOn('join')}>{t('ck.si_join')}</button>}{other}</>
      : wait ? <>{wait.by === 'zalo' ? <ZaloDone name={wait.name} text={t('ck.si_zalo')} other={() => { reset(); setNote('ck.zl_switch') }} /> : <p className="note">{t('ck.si_mobiro', { name: wait.name })}</p>}<Form key={wait.by} submit={t('signup')} init={{ lang, name: wait.name === 'Zalo' ? '' : wait.name }} fields={[name, ...(wait.by === 'zalo' ? [phone] : []), ...joinFields(t, true)]} onSubmit={join(`/auth/${wait.by}/signup`)} />{wait.by === 'zalo' && have}{other}</>
      : on === 'join' ? <><h2>{t('ck.si_join')}</h2><Form key="join" submit={t('signup')} init={{ lang }} fields={[name, { k: 'email', label: t('f.email'), type: 'email', req: true, auto: 'username' }, { k: 'password', label: t('f.password'), type: 'password', req: true, auto: 'new-password', hint: t('password_hint') }, phone, ...joinFields(t, true)]} onSubmit={join('/auth/email/signup')} />{have}{other}</>
      : <>{boot.zalo ? <ZaloButton href={`/api/auth/zalo?to=${encodeURIComponent(here.pathname + here.search)}`} label={t('cp.wel_zalo')} wait={(name) => setWait({ by: 'zalo', name })} /> : <button type="button" className="wbtn zalo" onClick={() => setNote(NOTE.off!)}>{mark}{t('cp.wel_zalo')}</button>}
        <button type="button" className="wbtn" onClick={() => { setNote(''); setOn('mail') }}><Mail size={26} strokeWidth={1.8} aria-hidden />{t('cp.wel_mail')}</button>
        <p className="sifirst">{t('ck.si_first')} <button type="button" className="link" onClick={() => { setNote(''); setOn('join') }}>{t('ck.si_join')}</button></p></>}</div>
}
/** 로그인해야 보는 화면. 로그인하면 그 자리에서 바로 이어진다. 언어는 마이에서만 바꾼다 */
export function Auth({ children, lang }: { children: ReactNode; lang?: boolean }) {
  const { me, t } = useApp()
  return me ? children : <Page title={t('login')}><div className="pad narrow"><p className="lead">{t('ck.login_why')}</p><SignIn />{lang && <LangRow />}</div></Page>
}
