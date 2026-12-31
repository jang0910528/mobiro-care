import { ArrowLeft, Bell } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { api, useApi, useApp, type Row } from './lib.tsx'
import { PushCard } from './push.tsx'
import { Lang, Load, Login, Notifications } from './ui.tsx'

/** sub를 주면 위에는 로고를, 본문 첫머리에 제목과 설명을 놓는다 */
export function Page({ title, children, back = true, action, sub }: { title: string; sub?: string; children: ReactNode; back?: boolean; action?: ReactNode }) {
  const nav = useNavigate()
  const { t, service } = useApp()
  const loc = useLocation()
  useEffect(() => { document.title = `${title} | ${service === 'check' ? 'MOBIRO CHECK' : 'MOBIRO Care'}` }, [title, service])
  // 외부에서 바로 들어온 화면은 되돌아갈 기록이 없으므로 홈으로
  return <><header className="bar">{back && <button type="button" className="icon" aria-label={t('back')} onClick={() => (loc.key === 'default' ? nav('/') : nav(-1))}><ArrowLeft size={22} /></button>}{sub == null ? <h1>{title}</h1> : <b className="wordmark">MOBIRO <i>Check</i></b>}{action}</header><main>{sub != null && <div className="headline"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>}{children}</main></>
}
export function Auth({ children, why }: { children: ReactNode; why?: string }) {
  const { me, t } = useApp()
  if (me) return children
  return <Page title={t('login')}><div className="pad narrow"><p className="lead">{t(why ?? 'login.why')}</p><Login legal="/legal" /><Lang /></div></Page>
}
/** 알림 링크. 고객 화면과 전문가 화면은 서로 다른 앱이라 건너갈 때는 새로 연다 */
function Go({ to, children }: { to: string; children: ReactNode }) {
  // 저장된 링크에서 /pro로 시작하는 것은 전문가 화면이다
  const here = /^\/expert(\/|$)/.test(location.pathname), pro = /^\/pro(\/|$)/.test(to), at = pro ? to.slice(4) : to
  if (/^\/admin(\/|$)/.test(to)) return <a href={to}>{children}</a>
  return here === pro ? <Link to={at || '/'}>{children}</Link> : <a href={(pro ? '/expert' : '') + at}>{children}</a>
}
/** push는 푸시를 켜는 카드를 보일 앱(CHECK) */
export function Alerts({ push }: { push?: 'customer' | 'expert' }) {
  const { t, refresh } = useApp()
  const q = useApi<Row[]>('/notifications')
  useEffect(() => { if (q.data?.some((n) => !n.read_at)) api('POST', '/notifications/read').then(refresh).catch(() => {}) }, [q.data, refresh])
  return <Page title={t('notifications')}>{push && <PushCard app={push} />}<div className="rows"><Load q={q} empty={<p>{t('empty.notifications')}</p>}>{(d) => d.map((n: Row) => n.link ? <Go key={n.id} to={n.link}><Notifications items={[n]} /></Go> : <Notifications key={n.id} items={[n]} />)}</Load></div></Page>
}
export const BellLink = () => { const { unread, t } = useApp(); return <Link to="/notifications" className="icon bell" aria-label={t('notifications')}><Bell size={22} />{unread > 0 && <i>{unread > 9 ? '9+' : unread}</i>}</Link> }
