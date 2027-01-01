// 관리자 목록의 상세 필터. 고른 조건은 주소에 남아 상세에 다녀와도 그대로다
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useApi, useApp, type Row } from '../lib.tsx'
import { PeriodPick } from '../period.tsx'

export function usePut(): [URLSearchParams, (o: Record<string, string>) => void] {
  const [sp, setSp] = useSearchParams()
  return [sp, (o) => setSp((was) => { const n = new URLSearchParams(was); for (const [k, v] of Object.entries(o)) if (v) n.set(k, v); else n.delete(k); return n }, { replace: true })]
}
/** 접었다 펴는 필터 묶음. 휴대폰에서는 접혀 있고, 고른 조건이 몇 개인지 보인다. keys는 이 묶음이 쓰는 주소 이름이다 */
export function More({ keys, children }: { keys: string[]; children: ReactNode }) {
  const { t } = useApp(), [sp, put] = usePut(), n = keys.filter((k) => sp.get(k)).length + (sp.get('from') || sp.get('to') ? 1 : 0)
  const [open, setOpen] = useState(() => n > 0 || innerWidth > 860)
  return <details className="afmore" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary>{t('af.more')}{n > 0 && <b>{n}</b>}</summary>
    <div className="afbox">{children}{n > 0 && <button type="button" className="link" onClick={() => put(Object.fromEntries([...keys, 'from', 'to', 'by'].map((k) => [k, ''])))}>{t('af.reset')}</button>}</div></details>
}
export const Field = ({ name, children }: { name: string; children: ReactNode }) => <label className="affield"><span>{name}</span>{children}</label>
/** 전체와 몇 가지 중 하나를 고르는 칸 */
export function Choose({ k, name, list }: { k: string; name: string; list: (readonly [string, string])[] }) {
  const { t } = useApp(), [sp, put] = usePut()
  return <Field name={name}><select name={k} value={sp.get(k) ?? ''} onChange={(e) => put({ [k]: e.target.value })}><option value="">{t('all')}</option>{list.map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
}
export function ChooseRegion() {
  const { t, L } = useApp(), q = useApi('/bootstrap?service=check')
  return <Choose k="region" name={t('f.region')} list={(q.data?.regions ?? []).map((r: Row) => [String(r.id), `${t(`ck.city_${r.city.toLowerCase()}`)} ${L(r, 'name')}`] as const)} />
}
export function ChooseExpert() {
  const { t } = useApp(), q = useApi<Row[]>('/admin/check/experts?status=approved,suspended')
  return <Choose k="expert" name={t('actor.expert')} list={(q.data ?? []).map((e) => [e.id, e.is_test ? `${e.name} (${t('test')})` : e.name] as const)} />
}
export function ChoosePeriod({ children }: { children?: ReactNode }) {
  const { t } = useApp(), [sp, put] = usePut()
  return <div className="affield"><span>{t('kpi.period')}</span><div className="afdays">{children}<PeriodPick from={sp.get('from') ?? ''} to={sp.get('to') ?? ''} put={(p) => put(p)} /></div></div>
}
