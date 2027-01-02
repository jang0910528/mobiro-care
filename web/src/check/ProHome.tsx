// 전문가 앱의 첫 화면. 신청 전에는 가입 양식, 심사 중에는 진행 상태, 승인되면 홈이 나온다
import { Bell, CalendarClock, ChevronRight, CircleCheck, CircleX, ClipboardList, Hourglass, Landmark } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { BellLink } from '../shell.tsx'
import { CarArt, Load } from '../ui.tsx'
import { usePolling } from './Bookings.tsx'
import { hasDraft } from './draft.ts'
import { LocalJobs } from './Inspect.tsx'
import { ApplyForm, Banner, GROUPS, JobList, openGroup, Renew, Who } from './pro-parts.tsx'
import { groupOf } from './ProCard.tsx'
import { leaveSafely } from './store.ts'

const SORTS = { due: (a: Row, b: Row) => a.accept_by.localeCompare(b.accept_by), date: (a: Row, b: Row) => a.slot_start.localeCompare(b.slot_start), price: (a: Row, b: Row) => b.share - a.share }
type Sort = keyof typeof SORTS

/** 새 신청이 없을 때의 그림. 뜻이 없는 장식이라 읽지 않는다 */
const EmptyArt = () => <div className="pempty-art" aria-hidden><svg viewBox="0 0 320 190">
  <circle cx="160" cy="104" r="84" fill="#f1f5ff" /><circle cx="160" cy="104" r="62" fill="#e4ecff" /><circle cx="82" cy="44" r="4" fill="#8eaeff" /><circle cx="242" cy="34" r="5" fill="#8eaeff" />
  <rect x="116" y="38" width="88" height="124" rx="13" fill="#7fa3fb" /><rect x="123" y="47" width="74" height="108" rx="8" fill="#fff" /><rect x="138" y="30" width="44" height="18" rx="7" fill="#2f5df0" />
  {[70, 90, 110, 130].map((y, i) => <g key={y}><rect x="132" y={y} width="12" height="12" rx="3.5" fill={i ? '#dfe8ff' : '#2f5df0'} />{!i && <path d="m135 76 2.600 2.600 4.400-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" />}<rect x="151" y={y + 3} width={i % 2 ? 26 : 35} height="6" rx="3" fill="#c9d8ff" /></g>)}
  <path d="m220 134 25 25" stroke="#2f5df0" strokeWidth="12" strokeLinecap="round" /><circle cx="204" cy="118" r="22" fill="#eff4ff" fillOpacity=".9" stroke="#2f5df0" strokeWidth="6" />
</svg><CarArt /></div>

/** 신청서를 낸 뒤 승인을 기다리는 화면 */
function Waiting({ e, regions }: { e: Row; regions: Row[] }) {
  const { t } = useApp()
  const now = e.status === 'applied' ? 0 : 1, set = regions.length > 0 && Object.keys(e.hours).length > 0
  return <div className="apply"><section className="pwait"><h2>{t('cp.v_title')}</h2><p className="muted">{t(`cp.is_${e.status}`)}</p>
    <ol>{['applied', 'reviewing', 'approved'].map((s, i) => <li key={s} className={i < now ? 'past' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>{t(`cp.v_${s}`)}</li>)}</ol><p className="small muted">{t('cp.v_after')}</p></section>
    <h2>{t('cp.v_ready')}</h2>
    <nav className="menu icons" aria-label={t('cp.v_ready')}>{([['/profile/schedule', CalendarClock, 'cp.st_schedule', set], ['/profile/bank', Landmark, 'cp.st_bank', !!e.bank_account]] as const).map(([to, I, k, ok]) => <Link key={to} to={to}><i><I size={21} aria-hidden /></i><span><b>{t(k)}</b><small className={ok ? 'ok-text' : 'muted'}>{t(ok ? 'cp.st_done' : 'cp.m_unset')}</small></span><ChevronRight size={20} aria-hidden /></Link>)}</nav></div>
}

const BOX = { new: ClipboardList, work: Hourglass, done: CircleCheck, off: CircleX }
function Dash({ e, regions, photo }: { e: Row; regions: Row[]; photo?: string }) {
  const { t } = useApp()
  const list = useApi<Row[]>('/check/pro/bookings')
  const [sort, setSort] = useState<Sort>('due')
  usePolling(list.reload)
  const [sp, setSp] = useSearchParams(), on = openGroup(list.data ?? [], sp.get('tab'))
  // 고를 순서가 없는 0건이나 1건일 때는 정렬 단추를 숨긴다
  const asks = list.data?.filter((b) => b.status === 'requested').length ?? 0
  return <><section className="phero"><div className="pcard"><Who e={e} photo={photo} regions={regions.length} /></div>
    <div className="pcount" role="tablist" aria-label={t('cp.h_steps')}>{GROUPS.map((k) => { const I = BOX[k]; return <button key={k} type="button" role="tab" className={k} aria-selected={on === k} onClick={() => setSp({ tab: k }, { replace: true })}><I size={20} strokeWidth={2} aria-hidden /><span>{t(`cp.b_${k}`)}</span><b>{list.data?.filter((b) => groupOf(b) === k).length ?? '-'}</b></button> })}</div></section>
    <Banner e={e} />
    {['needs_info', 'rejected'].includes(e.status) && <div className="apply"><Link className="btn wide" to="/profile/edit">{t('cp.fix')}</Link></div>}
    {e.status !== 'suspended' && !ready(e, regions) && <div className="next"><b>{t('cp.need_schedule')}</b><Link className="btn" to="/bookings">{t('cp.first_go')}</Link></div>}
    {/* 진행은 아래 목록이 '확인할 업무'와 '다가오는 검수'로 나뉘어 제목이 따로 있다 */}
    {on !== 'work' && <section className="pnew"><div className="between"><h2>{t(`cp.h_${on}`)}</h2><Renew go={list.reload} label={t('renew_do')} /></div>
      {on === 'new' && asks > 1 && <div className="psort" role="group" aria-label={t('cp.h_sort')}>{(Object.keys(SORTS) as Sort[]).map((k) => <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}>{t(`cp.s_${k}`)}</button>)}</div>}</section>}
    <Load q={list}>{(d: Row[]) => <JobList brief d={d} on={on} sort={SORTS[sort]} reload={list.reload} empty={on !== 'new' ? <p className="state">{t(`cp.none_${on}`)}</p>
      : <section className="pempty"><EmptyArt /><b>{t('cp.h_empty')}</b><p>{t('cp.h_empty_d')}</p><p className="ptip"><Bell size={19} aria-hidden />{t('cp.h_tip')}</p></section>} />}</Load>
    <LocalJobs /></>
}
/** 활동 지역과 시간을 다 적었는지. 적기 전에는 고객에게 보이지 않는다 */
export const ready = (e: Row, regions: Row[]) => regions.length > 0 && Object.keys(e.hours).length > 0

/** 고객 계정 등으로 이미 로그인한 사람이 다른 계정으로 바꿀 수 있게 한다 */
function Account() {
  const { t, me, refresh } = useApp()
  const { busy, run } = useAction()
  const change = async () => {
    if (hasDraft(me!.id) && !confirm(t('cp.acc_warn'))) return
    if (await leaveSafely(t)) await run(async () => { await api('POST', '/auth/logout'); await refresh() })
  }
  return <p className="paccount"><span>{t('cp.acc_now', { name: me!.name })}</span><button type="button" className="link" disabled={busy} onClick={change}>{t('cp.acc_change')}</button></p>
}
export function ProHome() {
  const { t } = useApp()
  const q = useApi('/check/pro/profile'), e = q.data?.expert as Row | undefined
  usePolling(q.reload)
  const none = q.error?.code === 'no_expert'
  // 한 번 승인된 전문가는 프로필을 고쳐 다시 심사를 받는 동안에도 홈을 쓴다
  const was = e && (e.approved_at || ['approved', 'suspended'].includes(e.status)), again = e && !was && ['needs_info', 'rejected'].includes(e.status)
  const live = !e ? '' : e.status === 'suspended' ? 'off' : e.status !== 'approved' ? 'wait' : ready(e, q.data.regions) ? 'on' : 'unset'
  const top = <header className="bar phead"><b className="wordmark">MOBIRO <i>Check</i></b><BellLink />{live && <span className={'plive ' + live}>{t(`cp.l_${live}`)}</span>}</header>
  if (none || again) return <>{top}<main><div className="headline"><h1>{t('cp.apply_title')}</h1></div><Account /><ApplyForm q={q} /></main></>
  return <>{top}<main>{q.error && <LocalJobs />}<Load q={q}>{(d) => was ? <Dash e={d.expert} regions={d.regions} photo={d.photos.at(-1)?.id} /> : <Waiting e={d.expert} regions={d.regions} />}</Load></main></>
}
