import { useApp, type Row } from '../lib.tsx'

/** 시간이 같은 요일끼리 묶는다. 월요일부터 시작한다 */
export function WorkHours({ hours }: { hours: Row }) {
  const { t } = useApp()
  const rows: { from: number; to: number; time: string }[] = []
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const time = hours[d]?.join(' – ') ?? t('closed_day'), last = rows.at(-1)
    if (last && last.time === time) last.to = d
    else rows.push({ from: d, to: d, time })
  }
  return <dl className="worktime">{rows.map((r) => <div key={r.from}><dt className={r.from === 0 ? 'sun' : ''}>{r.from === r.to ? t('ck.day_full', { d: t('day.' + r.from) }) : r.from === 1 && r.to === 0 ? t('ck.every_day') : t('ck.day_range', { a: t('day.' + r.from), b: t('day.' + r.to) })}</dt><dd>{r.time}</dd></div>)}</dl>
}
