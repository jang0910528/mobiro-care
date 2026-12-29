// 전문가 앱의 여러 화면이 함께 쓰는 조각
import { BadgeCheck, ChevronRight, RotateCw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApp, type Row } from '../lib.tsx'
import { CarTile, Load, Status } from '../ui.tsx'
import { ApplyHow, ProfileForm } from './Apply.tsx'
import { carName, Left } from './Bookings.tsx'
import { Face } from './Experts.tsx'

export const Banner = ({ e }: { e: Row }) => {
  const { t } = useApp()
  return e.status === 'approved' ? null : <div className={'next' + (['applied', 'reviewing'].includes(e.status) ? ' calm' : '')}><b>{t(`cp.is_${e.status}`)}</b>{e.review_note && <span>{e.review_note}</span>}</div>
}
/** 이 예약에서 지금 할 일. 기다리기만 하면 되거나 끝난 예약은 빈 문자열 */
export const todoOf = (b: Row) => revising(b) ? 'revise' : answered(b) ? `wait_${b.dispute_step}` : ['requested', 'confirmed', 'inspecting', 'reporting', 'disputed'].includes(b.status) ? b.status as string : ''
/** 문제 제기에 답을 남겨 고객이나 모비로의 확인을 기다리는 예약 */
const answered = (b: Row) => b.status === 'disputed' && b.dispute_answered
export const urgent = (todo: string) => ['disputed', 'revise'].includes(todo)
export const Todo = ({ todo }: { todo: string }) => { const { t } = useApp(); return <span className={'wdo' + (urgent(todo) ? ' hot' : '')}>{t(`cp.act_${todo}`)}<ChevronRight size={20} aria-hidden /></span> }
export function Job({ b }: { b: Row }) {
  const { t, L, date, money } = useApp()
  const todo = todoOf(b)
  return <Link className="job pjob" to={`/bookings/${b.id}`}><CarTile /><span className="grow"><span className="split"><Status s={b.status} ns="cst" />{!['cancelled', 'no_show'].includes(b.status) && <b className="pmoney">{money(b.share)}</b>}</span><b>{carName(b)}</b><span className="small muted">{date(b.slot_start, { time: true })}</span><span className="small muted">{L(b, 'region')} · {t(`ck.mode_${b.mode}`)}</span>{b.status === 'requested' && <span className="small warn-text"><Left until={b.accept_by} /></span>}</span>{todo && <Todo todo={todo} />}</Link>
}
/** 얼굴, 이름, 경력과 인증. 홈과 내 정보가 함께 쓴다 */
export function Who({ e, photo, regions }: { e: Row; photo?: string; regions?: number }) {
  const { t, me } = useApp()
  return <div className="pid"><Face e={{ photo }} /><div><h2>{me!.name}</h2><p><span>{t('cp.h_job', { n: e.career_years })}</span>{regions != null && <span>{t('cp.h_regions', { n: regions })}</span>}</p>
    {e.status === 'approved' && <a className="pbadge" href={`/experts/${e.id}`} aria-label={t('cp.h_public')}><BadgeCheck size={19} aria-hidden />{t('verified')}<ChevronRight size={16} aria-hidden /></a>}</div></div>
}
/** 새로고침. 바뀐 것이 없어도 눌린 줄 알도록 아이콘이 한 바퀴 돈다 */
export function Renew({ go, label, line }: { go: () => void; label: string; line?: boolean }) {
  const [n, setN] = useState(0)
  return <button type="button" className={line ? 'prenew' : 'link'} onClick={() => { setN(n + 1); go() }}><RotateCw key={n} className={n ? 'turn' : ''} size={line ? 19 : 17} aria-hidden />{label}</button>
}
export const revising = (b: Row) => !!(b.revise_requested_at || b.revising_at)
const waits = (b: Row) => todoOf(b).startsWith('wait_')
export const GROUPS = ['new', 'work', 'done', 'off'] as const
export const groupOf = (b: Row): (typeof GROUPS)[number] => (['requested', 'accepted'].includes(b.status) ? 'new' : ['cancelled', 'no_show'].includes(b.status) ? 'off' : b.status === 'completed' && !revising(b) ? 'done' : 'work')
export const by = (k: string) => (x: Row, y: Row) => (x[k] ?? '').localeCompare(y[k] ?? '')
/** 고른 칸. 고르지 않았으면 비어 있지 않은 첫 칸 */
export const openGroup = (d: Row[], tab: string | null) => GROUPS.find((k) => k === tab) ?? GROUPS.find((k) => d.some((b) => groupOf(b) === k)) ?? 'new'
/** 한 단계(접수, 진행, 완료, 취소)의 예약 목록 */
export function JobList({ d, on, empty, sort = by('accept_by') }: { d: Row[]; on: (typeof GROUPS)[number]; empty: ReactNode; sort?: (a: Row, b: Row) => number }) {
  const { t } = useApp()
  const g = d.filter((b) => groupOf(b) === on)
  const parts: [string, Row[]][] = on === 'new' ? [['cp.g_requested', g.filter((b) => b.status === 'requested').sort(sort)], ['cp.g_accepted', g.filter((b) => b.status === 'accepted').sort(by('pay_by'))]]
    : on === 'work' ? [['cp.g_working', g.filter((b) => b.status !== 'confirmed' && !waits(b))], ['cp.g_confirmed', g.filter((b) => b.status === 'confirmed').sort(by('slot_start'))], ['cp.g_waiting', g.filter(waits)]] : [['', g]]
  if (!g.length) return empty
  return <>{parts.filter(([, x]) => x.length).map(([k, x]) => <section key={k}>{k && <h2>{t(k)}</h2>}<div className="prows">{x.map((b) => <Job key={b.id} b={b} />)}</div></section>)}
    {['done', 'off'].includes(on) && <p className="center"><Link className="link" to="/working?tab=history">{t('cp.h_find')}</Link></p>}</>
}
/** 가입 양식. 처음 신청할 때와 보완해서 다시 낼 때 쓴다 */
export function ApplyForm({ q }: { q: Row }) {
  const { t, refresh, toast } = useApp()
  const go = useNavigate()
  const sent = () => { toast(t('cp.sent')); refresh(); q.reload(); go('/') }
  if (!q.data) return <div className="apply"><ApplyHow /><ProfileForm apply done={sent} /></div>
  const { expert: e, certs, docs, photos } = q.data
  return <><Banner e={e} /><div className="apply"><p className="note">{t('cp.again')}</p><ProfileForm key={e.id} apply had={docs} hadCerts={certs} prev={{ ...e, photo: photos.at(-1)?.id ?? '' }} done={sent} /></div></>
}
