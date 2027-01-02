// PC 화면의 틀. 1024px 이상에서만 쓰고, 그보다 좁으면 휴대폰 화면 그대로다. 메뉴는 두 화면이 같은 것을 쓴다
import { UserRound } from 'lucide-react'
import { useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useApp } from '../lib.tsx'
import { BellLink } from '../shell.tsx'
import './check.css' // pc.css가 늘 뒤에 오게 한다
import './showroom/banner.css'
import './pc.css'

const wide = matchMedia('(min-width: 1024px)')
const watch = (f: () => void) => { wide.addEventListener('change', f); return () => wide.removeEventListener('change', f) }
export const usePc = () => useSyncExternalStore(watch, () => wide.matches)

/** 고객: 위쪽 줄에 로고, 메뉴, 알림과 로그인 상태를 둔다 */
export function PcTop({ children }: { children: ReactNode }) {
  const { t, me } = useApp()
  return <header className="pctop"><div><Link to="/" className="logo">MOBIRO <span>CHECK</span></Link>{children}{me && <BellLink />}
    <Link to="/me" className={'pcacct' + (me ? '' : ' in')}>{me && <UserRound size={18} strokeWidth={2} aria-hidden />}<b>{me ? me.name : t('login')}</b></Link></div></header>
}
/** 전문가: 왼쪽에 로고와 메뉴를 세로로 둔다 */
export const PcSide = ({ children }: { children: ReactNode }) => <aside className="pcside"><b className="wordmark">MOBIRO <i>Check</i></b>{children}</aside>
