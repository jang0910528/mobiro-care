// 전문가 앱의 예약 카드와 예약 상태 표시. 홈, 예약, 진행 관리와 전체 이력이 같은 카드를 쓴다
import { CalendarDays, Check, ChevronRight, CircleAlert, CircleX, Clock, MapPin, UserRound } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useApp, type Row } from '../lib.tsx'
import { carName } from './Bookings.tsx'
import { MakeLogo } from './Brand.tsx'

export const revising = (b: Row) => !!(b.revise_requested_at || b.revising_at)
export const groupOf = (b: Row): 'new' | 'work' | 'done' | 'off' => (['requested', 'accepted'].includes(b.status) ? 'new' : ['cancelled', 'no_show'].includes(b.status) ? 'off' : b.status === 'completed' && !revising(b) ? 'done' : 'work')
/** 이 예약에서 지금 할 일. 기다리기만 하면 되거나 끝난 예약은 빈 문자열 */
export const todoOf = (b: Row) => revising(b) ? 'revise' : answered(b) ? `wait_${b.dispute_step}` : ['requested', 'confirmed', 'inspecting', 'reporting', 'disputed'].includes(b.status) ? b.status as string : ''
/** 문제 제기에 답을 남겨 고객이나 모비로의 확인을 기다리는 예약 */
const answered = (b: Row) => b.status === 'disputed' && b.dispute_answered
const urgent = (todo: string) => ['disputed', 'revise'].includes(todo)

/** 상태 이름표. 색은 홈의 네 칸과 같다: 접수 파랑, 진행 주황, 완료 초록, 취소 회색. 문제 제기만 빨강 */
export const Badge = ({ b }: { b: Row }) => { const { t } = useApp(); return <span className={`status es-${b.status === 'disputed' ? 'bad' : groupOf(b)}`}>{t(`cst.${b.status}`)}</span> }

/** 기한까지 남은 분. 지나면 0이 되고 over를 한 번 부른다 */
export function useLeft(until: string | null, over?: () => void) {
  const left = () => until ? Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 60_000)) : 0
  const [m, set] = useState(left), go = useRef(over)
  go.current = over
  useEffect(() => {
    if (!until) return
    set(left())
    if (!left()) return
    const id = setInterval(() => { const n = left(); set(n); if (!n) { clearInterval(id); go.current?.() } }, 5000)
    return () => clearInterval(id)
  }, [until])
  return m
}
export const DueChip = ({ m }: { m: number }) => {
  const { t } = useApp()
  return <span className={'duechip' + (m ? m <= 30 ? ' soon' : '' : ' over')}><Clock size={15} aria-hidden />{!m ? t('cp.due_over') : m < 60 ? t('cp.due_m', { m }) : t('cp.due_h', { h: Math.floor(m / 60), m: m % 60 })}</span>
}

/** 왜 취소됐는지: 누가 취소했는지와 이유. 이유는 정해진 값이거나 사람이 적은 글이다 */
export function useOff() {
  const { t } = useApp()
  return (b: Row): { title: string; text: string } => {
    if (b.status === 'no_show') return { title: t('cst.no_show'), text: '' }
    const why = b.cancel_reason ?? ''
    if (['accept_timeout', 'pay_timeout', 'slot_passed'].includes(why)) return { title: t(`ck.why_${why}`), text: t(`cp.off_${why}`) }
    return { title: b.cancelled_by === 'expert' && !b.accepted_at ? t('cp.off_declined') : b.cancelled_by ? t(`cp.off_by_${b.cancelled_by}`) : t('cst.cancelled'), text: why }
  }
}

const STEPS = ['confirmed', 'inspecting', 'reporting', 'completed']
/** 진행 중인 예약이 어디까지 왔는지와 지금 해야 할 일 */
function Progress({ b }: { b: Row }) {
  const { t, date } = useApp()
  // done: 마친 단계 수. 확정은 이미 된 일이고, 문제 제기와 보완은 네 단계를 모두 지난 뒤에 온다
  const todo = todoOf(b), done = urgent(todo) || b.status === 'disputed' ? 4 : b.status === 'confirmed' ? 1 : STEPS.indexOf(b.status), now = done === 4 ? 3 : Math.max(STEPS.indexOf(b.status), 0)
  return <><span className="prog">{STEPS.map((s, i) => <i key={s} className={(i < done ? 'past' : '') + (i === now ? ' now' : '')} aria-current={i === now ? 'step' : undefined}><em aria-hidden>{i < done && <Check size={14} strokeWidth={3.5} />}</em>{t(`cp.p_${s}`)}</i>)}</span>
    {(urgent(todo) || todo === 'reporting') && <span className={'wnote' + (urgent(todo) ? ' hot' : '')}><CircleAlert size={19} aria-hidden />{t(`cp.do_${todo}`, { at: b.report_due ? date(b.report_due, { time: true }) : '' })}</span>}</>
}
/** 카드 아래의 금액. 완료된 예약은 문제 제기 기간이 끝나야 금액이 확정된다 */
function Money({ b }: { b: Row }) {
  const { t, money } = useApp()
  const fixed = b.pay && ['ready', 'paid', 'none'].includes(b.pay.state), end = groupOf(b) === 'done'
  return <span className={'emoney' + (end && !fixed ? ' wait' : '')}><span>{t(end ? fixed ? 'cp.pay_fixed' : 'cp.pay_wait' : 'cp.share')}</span><b>{money(end && b.pay ? b.pay.amount : b.share)}</b></span>
}
const Line = ({ icon: I, children, strong }: { icon: typeof MapPin; children: ReactNode; strong?: boolean }) => <span className={'eline' + (strong ? ' strong' : '')}><I size={18} strokeWidth={1.8} aria-hidden /><span>{children}</span></span>

/** 예약 카드 하나. 카드 어디를 눌러도 예약 상세로 간다. reload는 답할 시간이 지났을 때 목록을 새로 받는다 */
export function JobCard({ b, reload }: { b: Row; reload?: () => void }) {
  const { t, L, date } = useApp()
  const g = groupOf(b), todo = todoOf(b), ask = b.status === 'requested', m = useLeft(ask ? b.accept_by : null, reload), off = useOff()(b)
  return <Link className={'job ecard' + (g === 'work' ? ' wcard' : '')} to={`/bookings/${b.id}`}>
    <span className="ehead"><span className="mpic"><MakeLogo make={b.vehicle.make} /></span><span className="ename"><span className="etags"><Badge b={b} /></span><b>{carName(b)}</b></span><ChevronRight className="ego" size={20} aria-hidden /></span>
    <span className="elines"><Line icon={CalendarDays} strong>{date(b.slot_start, { time: true, long: ['new', 'work'].includes(g) })}</Line><Line icon={MapPin}>{L(b, 'region')} · {t(`ck.mode_${b.mode}`)}</Line><Line icon={UserRound}>{b.user_name}</Line></span>
    {g === 'work' && <Progress b={b} />}
    {g === 'off' ? <span className="ewhy"><CircleX size={18} strokeWidth={1.8} aria-hidden /><span>{off.title}{off.text && !['accept_timeout', 'pay_timeout', 'slot_passed'].includes(b.cancel_reason) && <small>{off.text}</small>}</span></span> : <Money b={b} />}
    {ask ? <><span className="edue"><DueChip m={m} />{date(b.accept_by, { time: true })}</span><span className={'btn' + (m ? '' : ' shut')} aria-disabled={!m || undefined}>{t(m ? 'cp.act_requested' : 'cp.due_over')}</span></>
      : todo && todo !== 'confirmed' && <span className={'wdo' + (urgent(todo) ? ' hot' : '')}>{t(`cp.act_${todo}`)}<ChevronRight size={20} aria-hidden /></span>}
    <span className="ecode">{t('f.code')} {b.code}</span></Link>
}

/** 홈의 짧은 카드: 로고, 차(연식은 뺀다), 상태, 일시, 지역만. 나머지는 눌러서 상세에서 본다. 새 신청은 상태 대신 답할 시간이 얼마나 남았는지 보인다 */
export function BriefCard({ b, reload }: { b: Row; reload?: () => void }) {
  const { t, L, date } = useApp(), ask = b.status === 'requested', m = useLeft(ask ? b.accept_by : null, reload)
  return <Link className="job ecard bcard" to={`/bookings/${b.id}`}><span className="mpic"><MakeLogo make={b.vehicle.make} /></span>
    <span className="bcbody"><span className="bchead"><b>{b.vehicle.make} {b.vehicle.model}</b>{ask ? <DueChip m={m} /> : revising(b) ? <span className="status es-bad">{t('cp.act_revise')}</span> : answered(b) ? <span className="status es-work">{t(`cp.act_${todoOf(b)}`)}</span> : <Badge b={b} />}</span>
      <Line icon={CalendarDays} strong>{date(b.slot_start, { time: true, long: true })}</Line><Line icon={MapPin}>{L(b, 'region')} · {t(`ck.mode_${b.mode}`)}</Line></span><ChevronRight className="ego" size={20} aria-hidden /></Link>
}

/** 진행 기록: 무엇이 언제 바뀌었고 누가 왜 바꿨는지. 고객의 예약 이력처럼 최신순이다 */
export function Trail({ events }: { events: Row[] }) {
  const { t, date } = useApp()
  const what = (e: Row) => e.to_status === 'cancelled' && e.actor_role === 'system' ? t('ck.auto_cancelled') : e.to_status === 'completed' && e.from_status === 'disputed' ? t('cp.ev_solved') : t(`cp.ev_${e.to_status}`)
  const why = (e: Row) => ['accept_timeout', 'pay_timeout', 'slot_passed'].includes(e.note) ? t(`ck.why_${e.note}`) : t(`note.${e.note}`) === `note.${e.note}` ? e.note : t(`note.${e.note}`)
  return <ol className="bsteps">{[...events].reverse().map((e, i) => <li key={i} className={['cancelled', 'no_show'].includes(e.to_status) ? 'over' : ''}><b>{what(e)}</b><time>{date(e.at, { time: true })}</time><span>{t(`actor.${e.actor_role}`)}{e.note && ` · ${why(e)}`}</span></li>)}</ol>
}
