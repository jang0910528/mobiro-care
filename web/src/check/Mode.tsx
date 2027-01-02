// 검수 방식: 고객이 함께 가는 동행 검수와 전문가만 가는 대리 검수. 고르는 칸과 이름표를 모든 앱이 함께 쓴다
import { Check, ClipboardCheck, UsersRound } from 'lucide-react'
import { useApp } from '../lib.tsx'
import './mode.css'

const MODES = [['accompany', UsersRound], ['proxy', ClipboardCheck]] as const
/** 예약 첫 단계에서만 고른다. 홈에는 두지 않는다(대표 요청) */
export function ModePick({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  const { t } = useApp()
  return <fieldset className="mdpick"><legend>{t('ck.modes')}</legend>{MODES.map(([m, I]) => <label key={m}><input type="radio" name="mode" value={m} checked={value === m} onChange={() => onChange(m)} /><I size={30} strokeWidth={1.7} aria-hidden /><em aria-hidden>{value === m && <Check size={15} strokeWidth={3} />}</em><b>{t(`ck.mode_${m}`)}</b><small>{t(`ck.mode_${m}_s`)}</small></label>)}<p><Check size={18} strokeWidth={2.4} aria-hidden />{t('ck.mode_both')}</p></fieldset>
}
/** 두 방식을 색과 그림으로 나눠 보이는 이름표. 관리자와 전문가의 카드와 상세에 쓴다 */
export function ModeTag({ m }: { m: string }) {
  const { t } = useApp(), I = m === 'proxy' ? ClipboardCheck : UsersRound
  return <span className={'mdtag ' + m}><I size={14} strokeWidth={2.1} aria-hidden />{t(`ck.mode_${m}`)}</span>
}
