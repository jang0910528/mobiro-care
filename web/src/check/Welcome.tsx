// 전문가 앱의 첫 화면: 로그인과 신규 신청(docs/SCREENS.md)
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useApp } from '../lib.tsx'
import { Lang, Login } from '../ui.tsx'
import hero from './hero.webp'
import { Seg } from './parts.tsx'

export function Welcome() {
  const { t } = useApp()
  const nav = useNavigate()
  const [on, setOn] = useState<'login' | 'new'>('login')
  useEffect(() => { document.title = `${t('cp.wel_title')} | MOBIRO CHECK` }, [t])
  return <><header className="bar phead"><b className="wordmark">MOBIRO <i>Check</i></b><Lang short /></header>
    <main><div className="welcome"><div className="whero"><img src={hero} width={719} height={408} alt="" /><h1>{t('cp.wel_title')}</h1><p>{t('cp.wel_sub')}</p></div>
      <Seg label={t('cp.wel_title')} on={on} flip={setOn} list={[['login', t('login')], ['new', t('cp.wel_new')]]} />
      {on === 'new' && <><h2>{t('cp.wel_how')}</h2><ol className="steps">{(['1', '2', '3'] as const).map((n) => <li key={n}><div><b>{t(`cp.wel_s${n}`)}</b><p>{t(`cp.wel_s${n}d`)}</p></div></li>)}</ol></>}
      <div className="wform"><Login key={on} legal="/legal" done={on === 'new' ? () => nav('/', { replace: true }) : undefined} /></div>
      {on === 'login' && <p className="wnew">{t('cp.wel_first')} <button type="button" className="link" onClick={() => setOn('new')}>{t('cp.wel_go')}</button></p>}
      <a className="link wback" href="/">{t('cp.to_customer')}</a></div></main></>
}
