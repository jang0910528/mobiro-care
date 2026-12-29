// 전문가 앱의 여러 화면이 함께 쓰는 조각
import { Link, useNavigate } from 'react-router'
import { useApp, type Row } from '../lib.tsx'
import { CarTile, Load, Status } from '../ui.tsx'
import { ApplyHow, ProfileForm } from './Apply.tsx'
import { carName, Left } from './Bookings.tsx'

export const Banner = ({ e }: { e: Row }) => {
  const { t } = useApp()
  return e.status === 'approved' ? null : <div className={'next' + (['applied', 'reviewing'].includes(e.status) ? ' calm' : '')}><b>{t(`cp.is_${e.status}`)}</b>{e.review_note && <span>{e.review_note}</span>}</div>
}
export function Job({ b }: { b: Row }) {
  const { t, L, date, money } = useApp()
  return <Link className="job" to={`/bookings/${b.id}`}><CarTile /><span className="grow"><b>{carName(b)}</b><span>{date(b.slot_start, { time: true })}</span><span className="small muted">{L(b, 'region')}, {t(`ck.mode_${b.mode}`)}</span>{b.status === 'requested' && <span className="small warn-text"><Left until={b.accept_by} /></span>}</span><span className="end"><Status s={b.status} ns="cst" />{!['cancelled', 'no_show'].includes(b.status) && <b>{money(b.share)}</b>}</span></Link>
}
export const revising = (b: Row) => !!(b.revise_requested_at || b.revising_at)
export const GROUPS = ['new', 'work', 'done', 'off'] as const
export const groupOf = (b: Row): (typeof GROUPS)[number] => (['requested', 'accepted'].includes(b.status) ? 'new' : ['cancelled', 'no_show'].includes(b.status) ? 'off' : b.status === 'completed' && !revising(b) ? 'done' : 'work')
/** 가입 양식. 처음 신청할 때와 보완해서 다시 낼 때 쓴다 */
export function ApplyForm({ q }: { q: Row }) {
  const { t, refresh, toast } = useApp()
  const go = useNavigate()
  const sent = () => { toast(t('cp.sent')); refresh(); q.reload(); go('/') }
  if (!q.data) return <div className="apply"><ApplyHow /><ProfileForm apply done={sent} /></div>
  const { expert: e, certs, docs, photos } = q.data
  return <><Banner e={e} /><div className="apply"><p className="note">{t('cp.again')}</p><ProfileForm key={e.id} apply had={docs} hadCerts={certs} prev={{ ...e, photo: photos.at(-1)?.id ?? '' }} done={sent} /></div></>
}
