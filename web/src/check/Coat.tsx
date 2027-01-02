// 도막 두께 그래프. 리포트와 쇼룸이 함께 쓴다
import type { ReportItem } from '../../../shared/inspection.ts'
import { paintOf, type Range } from '../../../shared/paint.ts'
import { useApp } from '../lib.tsx'

/** 0에서 시작하는 막대. 범위는 낮은 값까지 진하게, 높은 값까지 연하게. 읽을 수 있는 값이 없으면 아무것도 없다 */
export function Coat({ i }: { i: ReportItem }) {
  const { t } = useApp(), p = paintOf(i)
  if (!p) return null
  const max = Math.max(p.own[1], p.others?.[1] ?? 0) * 1.04
  const bar = (label: string, r: Range, k: string) => <div className={k}><dt>{label}</dt><dd><span className="coatbar" aria-hidden><i style={{ width: `${r[1] / max * 100}%` }} /><i style={{ width: `${r[0] / max * 100}%` }} /></span><b>{r[0] === r[1] ? r[0] : r.join('~')} µm</b></dd></div>
  return <div className="coat"><p className="coathead">{t(p.others ? 'sr.coat' : 'sr.coat_one')}</p><dl>{bar(i.spots?.length === 1 ? t(`sr.p_${i.spots[0]}`) : t('sr.here'), p.own, 'own')}{p.others && bar(t('sr.others'), p.others, 'others')}</dl></div>
}
