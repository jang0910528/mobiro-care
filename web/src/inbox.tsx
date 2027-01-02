// 체크의 알림 목록. 누르면 그 알림만, 모두 읽기를 누르면 이 앱의 알림 전부를 읽은 것으로 한다
import { CheckCheck, ChevronRight } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api, useAction, useApi, useApp, type Row, type Side } from './lib.tsx'
import { Load } from './ui.tsx'
import './inbox.css'

/** 저장된 링크를 그 앱 안의 주소로 바꾼다. /pro는 전문가 앱, /admin은 관리자다 */
const PREFIX = { customer: '', expert: '/pro', admin: '/admin' }
const pathOf = (side: Side, link: string) => link.slice(PREFIX[side].length) || '/'

/** 어느 길로 들어왔든 예약이나 신청의 상세를 보면 그 알림은 읽은 것이다 */
export function useSeen(side: Side, path: string) {
  const { me, unread, refresh } = useApp(), link = PREFIX[side] + path, on = !!me && unread > 0 && /[0-9a-f]{8}-[0-9a-f]{4}-/.test(path)
  useEffect(() => { if (on) api('POST', '/notifications/read', { app: side, link }).then(refresh).catch(() => {}) }, [on, side, link, refresh])
}

export function Inbox({ side }: { side: Side }) {
  const { t, unread, refresh, date, lang } = useApp(), q = useApi<Row[]>(`/notifications?app=${side}`), { busy, run } = useAction()
  useEffect(() => { if (q.data) q.reload() }, [unread])
  const day = (v: Date | string) => date(v), today = day(new Date()), before = day(new Date(Date.now() - 864e5))
  const group = (n: Row) => { const d = day(n.created_at); return d === today ? 'today' : d === before ? 'yesterday' : 'older' }
  const read = (n: Row) => { if (!n.read_at) api('POST', '/notifications/read', { app: side, id: n.id }).then(refresh).catch(() => {}) }
  const item = (n: Row, inside: ReactNode) => n.link && !n.link.startsWith(PREFIX[side]) ? <a key={n.id} href={n.link} className={n.read_at ? '' : 'new'} onClick={() => read(n)}>{inside}</a> : n.link ? <Link key={n.id} to={pathOf(side, n.link)} className={n.read_at ? '' : 'new'} onClick={() => read(n)}>{inside}</Link> : <button key={n.id} type="button" className={n.read_at ? '' : 'new'} onClick={() => read(n)}>{inside}</button>
  return <div className="inbox"><Load q={q} empty={<p className="nempty">{t('empty.notifications')}</p>}>{(d: Row[]) => <>
    <div className="nhead"><p>{unread ? t('ib.unread', { n: unread }) : t('ib.none')}</p><button type="button" className="nall" disabled={busy || !unread} onClick={() => run(async () => { await api('POST', '/notifications/read', { app: side }); await refresh() }, t('ib.done'))}><CheckCheck size={18} aria-hidden />{t('ib.all')}</button></div>
    {['today', 'yesterday', 'older'].map((g) => { const list = d.filter((n) => group(n) === g); return list.length > 0 && <div key={g} className="ngroup"><h2>{t(`ib.${g}`)}</h2><div className="nlist">{list.map((n) => item(n, <><i aria-hidden /><span><b>{t('nt.' + n.type, { ...n.params, service: n.params['service_' + lang] })}</b><time>{date(n.created_at, { time: true })}{!n.read_at && <em>{t('ib.new')}</em>}</time></span>{n.link && <ChevronRight size={18} aria-hidden />}</>))}</div></div> })}</>}</Load></div>
}
