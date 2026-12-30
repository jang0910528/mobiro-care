// 전문가 앱의 첫 화면: 로그인(잘로·이메일)과 신규 전문가 신청(docs/SCREENS.md)
import { ArrowLeft, Mail } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api, BASE, useApp, type ApiError, type Row } from '../lib.tsx'
import { Btn, Form, joinFields, Lang, Login } from '../ui.tsx'
import hero from './pro-hero.webp'
import { Seg } from './parts.tsx'

/** 잘로에서 돌아온 결과. 한 번 읽고 주소에서 지운다 */
const result = () => {
  const u = new URL(location.href), r = u.searchParams.get('zalo')
  if (r) { u.searchParams.delete('zalo'); history.replaceState(history.state, '', u) }
  return r
}
const NOTE = { off: 'cp.wel_zalo_off', off_new: 'cp.wel_join_off', failed: 'cp.wel_zalo_failed', failed_new: 'cp.wel_join_failed', blocked: 'err.account_blocked' } as Record<string, string>

export function Welcome({ start }: { start: () => void }) {
  const { t, lang, me, boot, toast, refresh } = useApp()
  // 신규 신청은 주소가 따로 있다(/check/expert/apply)
  const go = useNavigate(), on = useLocation().pathname === '/apply' ? 'new' : 'login', [mail, setMail] = useState(false)
  const [note, setNote] = useState(''), [zalo, setZalo] = useState<string | null>(null)
  useEffect(() => { document.title = `${t('cp.wel_title')} | MOBIRO CHECK` }, [t])
  useEffect(() => {
    const r = result()
    if (r) setNote((on === 'new' && NOTE[r + '_new']) || (NOTE[r] ?? NOTE.failed))
    if (boot.zalo) api('GET', '/auth/zalo/link').then((x) => setZalo(x.name), () => {})
  }, [boot.zalo])
  const flip = (x: 'login' | 'new') => { if (x !== on) go(x === 'new' ? '/apply' : '/', { replace: true }); setMail(false); setNote('') }
  /** 본인 확인이 끝난 계정에 기다리던 잘로를 연결한다. 연결하지 못해도 로그인은 그대로다 */
  const link = async () => {
    if (!zalo) return
    setZalo(null)
    try { await api('POST', '/auth/zalo/link'); toast(t('cp.wel_zalo_linked')) } catch (e) { const c = (e as ApiError).code; toast(t(c === 'ticket_expired' ? NOTE.failed : 'err.' + c), true) }
  }
  const cancel = () => { setMail(false); if (zalo) { setZalo(null); api('DELETE', '/auth/zalo/link').catch(() => {}) } }
  const join = async (v: Row) => {
    await api('POST', '/auth/zalo/signup', { ...v, country: boot.countries[0].code, source: sessionStorage.getItem('source') || undefined })
    setZalo(null); await refresh(); start()
  }
  const mark = <span className="zmark" aria-hidden>Zalo</span>
  return <><header className="bar phead"><b className="wordmark">MOBIRO <i>Check</i></b><Lang short /></header>
    <main><div className="welcome"><div className="whero"><img src={hero} width={877} height={441} alt="" /><h1>{t('cp.wel_title')}</h1><p>{t('cp.wel_sub')}</p></div>
      <Seg label={t('cp.wel_title')} on={on} flip={flip} list={[['login', t('login')], ['new', t('cp.wel_new')]]} />
      {on === 'login' ? <div className="wform">
        {note && <p className="note warn" role="alert">{t(note)}</p>}
        {zalo && <p className="note">{t('cp.wel_zalo_link', { name: zalo })}</p>}
        {mail || zalo ? <><Login emailOnly done={async () => { await link(); go('/apply', { replace: true }) }} /><button type="button" className="link" onClick={cancel}>{t('cp.wel_other')}</button></>
          : <>{boot.zalo ? <a className="wbtn zalo" href={BASE + '/api/auth/zalo'}>{mark}{t('cp.wel_zalo')}</a> : <button type="button" className="wbtn zalo" onClick={() => setNote(NOTE.off)}>{mark}{t('cp.wel_zalo')}</button>}
            <button type="button" className="wbtn" onClick={() => { setNote(''); setMail(true) }}><Mail size={26} strokeWidth={1.8} aria-hidden />{t('cp.wel_mail')}</button></>}
      </div> : <><h2>{t('cp.wel_how')}</h2><ol className="steps">{(['1', '2', '3'] as const).map((n) => <li key={n}><div><b>{t(`cp.wel_s${n}`)}</b><p>{t(`cp.wel_s${n}d`)}</p></div></li>)}</ol>
        <div className="wform">{note && <p className="note warn" role="alert">{t(note)}</p>}{me ? <><p className="note">{t('cp.wel_not_yet', { name: me.name })}</p><Btn onClick={start}>{t('cp.wel_write')}</Btn><button type="button" className="link" onClick={() => flip('login')}>{t('cp.acc_change')}</button></>
          : zalo ? <><p className="note">{t('cp.wel_zalo_new', { name: zalo })}</p>
            <Form submit={t('cp.wel_join_go')} init={{ lang, name: zalo === 'Zalo' ? '' : zalo }} fields={[{ k: 'name', label: t('f.name'), req: true, auto: 'name' }, { k: 'phone', label: t('cp.wel_phone'), type: 'tel', req: true, auto: 'tel', hint: t('cp.wel_phone_d') }, ...joinFields(t)]} foot={<a className="link" href={BASE + '/legal'} target="_blank" rel="noopener">{t('consent.read')}</a>} onSubmit={join} />
            <button type="button" className="link" onClick={cancel}>{t('cp.wel_zalo_other')}</button></>
          : boot.zalo ? <a className="wbtn zalo" href={BASE + '/api/auth/zalo?for=new'}>{mark}{t('cp.wel_join')}</a> : <button type="button" className="wbtn zalo" onClick={() => setNote(NOTE.off_new)}>{mark}{t('cp.wel_join')}</button>}</div></>}
      <a className="link wback" href={BASE}><ArrowLeft size={20} aria-hidden />{t('cp.back_customer')}</a></div></main></>
}
