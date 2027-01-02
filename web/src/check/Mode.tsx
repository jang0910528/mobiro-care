// 검수 방식: 고객이 함께 가는 동행 검수와 전문가만 가는 대리 검수. 고르는 칸과 이름표를 모든 앱이 함께 쓴다
import { ClipboardCheck, UsersRound } from 'lucide-react'
import { useApp } from '../lib.tsx'
import './mode.css'

const MODES = [['accompany', UsersRound], ['proxy', ClipboardCheck]] as const
/** bare: 홈처럼 설명이 따로 있는 곳에서 버튼만 보인다 */
export function ModePick({ value, onChange, bare }: { value: string; onChange: (m: string) => void; bare?: boolean }) {
  const { t } = useApp()
  return <fieldset className="mdpick"><legend className={bare ? 'sr' : undefined}>{t('ck.modes')}</legend>{MODES.map(([m, I]) => <label key={m}><input type="radio" name="mode" value={m} checked={value === m} onChange={() => onChange(m)} /><I size={20} strokeWidth={1.9} aria-hidden /><b>{t(`ck.mode_${m}`)}</b></label>)}{!bare && <p aria-live="polite">{t(`ck.mode_${value}_d`)}</p>}</fieldset>
}
/** 두 방식을 색과 그림으로 나눠 보이는 이름표. 관리자와 전문가의 카드와 상세에 쓴다 */
export function ModeTag({ m }: { m: string }) {
  const { t } = useApp(), I = m === 'proxy' ? ClipboardCheck : UsersRound
  return <span className={'mdtag ' + m}><I size={14} strokeWidth={2.1} aria-hidden />{t(`ck.mode_${m}`)}</span>
}
