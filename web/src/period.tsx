// 목록을 거르는 기간. 고객·전문가 앱과 관리자가 함께 쓴다. 달은 베트남 날짜로 자른다
import { useState } from 'react'
import { isoDay, useApp } from './lib.tsx'

export type Period = { from: string; to: string }
export const PERIODS: Record<string, () => Period> = {
  today: () => ({ from: isoDay(), to: isoDay() }),
  month: () => ({ from: isoDay().slice(0, 8) + '01', to: isoDay() }),
  last: () => { const end = new Date(Date.parse(isoDay().slice(0, 8) + '01') - 864e5).toISOString().slice(0, 10); return { from: end.slice(0, 8) + '01', to: end } },
  d30: () => ({ from: isoDay(-29), to: isoDay() }),
  d90: () => ({ from: isoDay(-89), to: isoDay() }),
}
/** 목록에서 고르는 기간. 앞으로 있을 검수도 나오도록 이번 달은 말일까지다 */
const PICKS: Record<string, () => Period> = { ...PERIODS, month: () => { const from = isoDay().slice(0, 8) + '01', [y, m] = from.split('-').map(Number) as [number, number]; return { from, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) } } }
/** 이 시각이 기간 안인지. 빈 쪽은 막지 않는다 */
export const inPeriod = (at: string, { from, to }: Period) => { const d = new Date(Date.parse(at) + 7 * 3600e3).toISOString().slice(0, 10); return (!from || d >= from) && (!to || d <= to) }
/** 고르는 상자. 직접 선택을 고르면 시작일과 종료일 칸이 나온다 */
export function PeriodPick({ from, to, put, keys = ['today', 'month', 'last', 'd30'] }: Period & { put: (p: Period) => void; keys?: string[] }) {
  const { t } = useApp(), [own, setOwn] = useState(false)
  const match = keys.find((k) => { const p = PICKS[k]!(); return p.from === from && p.to === to }), now = !from && !to ? '' : own ? 'own' : match ?? 'own'
  return <span className="ppick"><select aria-label={t('kpi.period')} value={now} onChange={(e) => { const k = e.target.value; setOwn(k === 'own'); if (k !== 'own') put(k ? PICKS[k]!() : { from: '', to: '' }); else if (!from && !to) put(PICKS.month!()) }}>
    <option value="">{t('per.all')}</option>{keys.map((k) => <option key={k} value={k}>{t(`per.${k}`)}</option>)}<option value="own">{t('per.own')}</option></select>
    {now === 'own' && <span className="pdays"><input type="date" aria-label={t('ckst.from')} value={from} max={to || undefined} onChange={(e) => put({ from: e.target.value, to })} /><span aria-hidden>~</span><input type="date" aria-label={t('ckst.to')} value={to} min={from || undefined} onChange={(e) => put({ from, to: e.target.value })} /></span>}</span>
}
