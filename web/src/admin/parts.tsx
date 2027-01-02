// 상세 화면과 카드 목록이 함께 쓰는 조각: 뒤로 가기가 있는 제목, 흰 상자, 이름과 값, 상태별 건수, 찾기 줄
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Search, SlidersHorizontal } from 'lucide-react'
import { useApp, type Row } from '../lib.tsx'
import { usePut } from './filters.tsx'
import { H } from './ui.tsx'
import './experts.css'

export const Top = ({ title, back }: { title: string; back: () => void }) => { const { t } = useApp(); return <><button type="button" className="xback" onClick={back}><ArrowLeft size={20} aria-hidden />{t('cx.back')}</button><H title={title} /></> }
export const Box = ({ title, kind = '', children }: { title: string; kind?: string; children: ReactNode }) => <div className={'xbox ' + kind}><h2>{title}</h2>{children}</div>
export const Rows = ({ rows }: { rows: [string, ReactNode][] }) => { const { t } = useApp(); return <dl className="xrows">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl> }
/** 상태별 건수. 누르면 그 상태만 보인다. 할 일에서 온 조건(todo)은 함께 푼다 */
export function Counts({ tabs, ns, counts }: { tabs: readonly (readonly [string, string])[]; ns: string; counts?: Row }) {
  const { t } = useApp(), [sp, put] = usePut(), now = sp.get('todo') ? null : sp.get('status') ?? ''
  return <div className="xcount" role="group" aria-label={t('f.status')} style={{ '--n': tabs.length } as React.CSSProperties}>{tabs.map(([k, v]) => <button key={k} type="button" className={k} aria-pressed={now === v} onClick={() => put({ status: v, todo: '' })}><span>{t(`${ns}.n_${k}`)}</span><b>{counts?.[k] ?? '-'}</b></button>)}</div>
}
/** 찾기 칸과 필터 버튼. 필터는 버튼을 눌러야 펴지고, 고른 조건의 수가 버튼에 보인다. keys는 필터가 쓰는 주소 이름이다 */
export function Find({ hint, keys, n, children }: { hint: string; keys: string[]; n: number; children: ReactNode }) {
  const { t } = useApp(), [sp, put] = usePut(), term = sp.get('q') ?? '', [text, setText] = useState(term), [more, setMore] = useState(false)
  useEffect(() => { const x = text.trim(); if (x === term) return; const id = setTimeout(() => put({ q: x }), 350); return () => clearTimeout(id) }, [text, term])
  return <><div className="xfind" role="search"><label><Search size={20} aria-hidden /><input type="search" placeholder={hint} aria-label={hint} value={text} onChange={(e) => setText(e.target.value)} /></label><button type="button" className="btn" aria-expanded={more} onClick={() => setMore(!more)}><SlidersHorizontal size={19} aria-hidden />{t('cx.filter')}{n > 0 && <i>{n}</i>}</button></div>
    {more && <div className="afbox xfilter">{children}{n > 0 && <button type="button" className="link" onClick={() => put(Object.fromEntries(keys.map((k) => [k, ''])))}>{t('af.reset')}</button>}</div>}</>
}
