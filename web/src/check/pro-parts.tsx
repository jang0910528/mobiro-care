// 전문가 앱의 여러 화면이 함께 쓰는 조각
import { BadgeCheck, ChevronRight, RotateCw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApp, type Row } from '../lib.tsx'
import { ApplyHow, ProfileForm } from './Apply.tsx'
import { Face } from './Experts.tsx'
import { PhotoPick } from './PhotoPick.tsx'
import { BriefCard, groupOf, JobCard, todoOf } from './ProCard.tsx'

export const Banner = ({ e }: { e: Row }) => {
  const { t } = useApp()
  return e.status === 'approved' ? null : <div className={'next' + (['applied', 'reviewing'].includes(e.status) ? ' calm' : '')}><b>{t(`cp.is_${e.status}`)}</b>{e.review_note && <span>{e.review_note}</span>}</div>
}
/** 얼굴, 이름, 경력과 인증. 홈과 내 정보가 함께 쓴다 */
/** pick을 주면 사진을 눌러 바로 바꾼다 */
export function Who({ e, photo, regions, pick }: { e: Row; photo?: string; regions?: number; pick?: (id: string) => Promise<unknown> }) {
  const { t, me } = useApp()
  return <div className="pid">{pick ? <PhotoPick kind="expert_photo" has={!!photo} save={pick}><Face e={{ photo }} /></PhotoPick> : <Face e={{ photo }} />}<div><h2><span>{me!.name}</span>{e.status === 'approved' && <a className="pmark" href={`/experts/${e.id}`} aria-label={t('cp.h_public')} title={t('verified')}><BadgeCheck size={24} aria-hidden /></a>}</h2><p><span>{t('cp.h_job', { n: e.career_years })}</span>{regions != null && <span>{t('cp.h_regions', { n: regions })}</span>}</p></div></div>
}
/** 새로고침. 바뀐 것이 없어도 눌린 줄 알도록 아이콘이 한 바퀴 돈다 */
export function Renew({ go, label, line }: { go: () => void; label: string; line?: boolean }) {
  const [n, setN] = useState(0)
  return <button type="button" className={line ? 'prenew' : 'link'} onClick={() => { setN(n + 1); go() }}><RotateCw key={n} className={n ? 'turn' : ''} size={line ? 19 : 17} aria-hidden />{label}</button>
}
const waits = (b: Row) => todoOf(b).startsWith('wait_')
export const GROUPS = ['new', 'work', 'done', 'off'] as const
export const by = (k: string) => (x: Row, y: Row) => (x[k] ?? '').localeCompare(y[k] ?? '')
/** 고른 칸. 고르지 않았으면 비어 있지 않은 첫 칸 */
export const openGroup = (d: Row[], tab: string | null) => GROUPS.find((k) => k === tab) ?? GROUPS.find((k) => d.some((b) => groupOf(b) === k)) ?? 'new'
/** 홈에서 묶음마다 보이는 최대 건수. 많아져도 길게 내리지 않게 한다 */
const BRIEF = 5
/** 한 단계(접수, 진행, 완료, 취소)의 예약 목록. brief는 홈: 몇 건만 보이고 나머지는 그 탭에서 본다 */
export function JobList({ d, on, empty, sort = by('accept_by'), reload, brief }: { brief?: boolean; d: Row[]; on: (typeof GROUPS)[number]; empty: ReactNode; sort?: (a: Row, b: Row) => number; reload?: () => void }) {
  const { t } = useApp()
  const g = d.filter((b) => groupOf(b) === on)
  const parts: [string, Row[]][] = on === 'new' ? [['cp.g_requested', g.filter((b) => b.status === 'requested').sort(sort)], ['cp.g_accepted', g.filter((b) => b.status === 'accepted').sort(by('pay_by'))]]
    : on === 'work' ? [['cp.g_working', g.filter((b) => b.status !== 'confirmed' && !waits(b))], ['cp.g_confirmed', g.filter((b) => b.status === 'confirmed').sort(by('slot_start'))], ['cp.g_waiting', g.filter(waits)]] : [['', brief ? [...g].sort(by('slot_start')).reverse() : g]]
  if (!g.length) return empty
  // 새 신청만 있으면 화면 제목이 이미 같은 말이라 소제목을 붙이지 않는다
  const shown = parts.filter(([, x]) => x.length), bare = shown.length === 1 && shown[0][0] === 'cp.g_requested', past = ['done', 'off'].includes(on), Card = brief || on !== 'new' ? BriefCard : JobCard
  return <>{shown.map(([k, x]) => <section key={k}>{k && !bare && <h2>{t(k)}</h2>}<div className="prows">{(brief ? x.slice(0, BRIEF) : x).map((b) => <Card key={b.id} b={b} reload={reload} />)}</div></section>)}
    {brief ? (past || shown.some(([, x]) => x.length > BRIEF)) && <p className="center"><Link className="link ball" to={past ? '/working?tab=history' : on === 'new' ? '/bookings' : '/working'}>{past ? t('cp.b_history') : t('cp.b_all', { n: g.length })}<ChevronRight size={18} aria-hidden /></Link></p>
      : past && <p className="center"><Link className="link" to="/working?tab=history">{t('cp.h_find')}</Link></p>}</>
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
