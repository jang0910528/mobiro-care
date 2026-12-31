import { ChevronRight, Star } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Load } from '../ui.tsx'
import { MakeLogo } from './Brand.tsx'
import { Review } from './Experts.tsx'

/** 홈의 고객 후기. 실제로 남긴 후기만 보이고, 하나도 없으면 자리를 만들지 않는다 */
export function ReviewStrip() {
  const { t, date } = useApp()
  const list: Row[] = (useApi('/check/reviews').data?.reviews ?? []).slice(0, 6), row = useRef<HTMLDivElement>(null), [at, setAt] = useState(0)
  if (!list.length) return null
  const slide = () => { const r = row.current!, w = (r.children[1] as HTMLElement | undefined)?.offsetLeft ?? 0, first = (r.children[0] as HTMLElement).offsetLeft; setAt(r.scrollLeft + r.clientWidth >= r.scrollWidth - 4 ? list.length - 1 : w ? Math.round(r.scrollLeft / (w - first)) : 0) }
  return <section className="heardhome"><div className="blockhead"><h2>{t('cv.home')}</h2><Link to="/reviews">{t('ck.see_all')}<ChevronRight size={18} aria-hidden /></Link></div>
    <div className={'rstrip' + (list.length === 1 ? ' one' : '')} ref={row} onScroll={slide}>{list.map((r) => <Link key={r.id} className="rhome" to="/reviews"><span className="rhead"><span className="rpic"><MakeLogo make={r.make ?? ''} /></span><span><b>{r.model}</b>{r.year && <small>{t('cv.year', { y: r.year })}</small>}</span></span>
      <span className="five" role="img" aria-label={`${r.rating}/5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={17} className={n <= r.rating ? 'on' : ''} aria-hidden />)}</span><q>{r.body}</q><small className="by">{r.author} · {date(r.created_at)}</small></Link>)}</div>
    {list.length > 1 && <div className="rdots" aria-hidden>{list.map((r, i) => <i key={r.id} className={i === at ? 'on' : ''} />)}</div>}</section>
}
export default function Reviews() {
  const { t } = useApp()
  return <Page title={t('cv.home')}><p className="muted rwhy">{t('cv.home_d')}</p><Load q={useApi('/check/reviews')}>{(d) => d.reviews.length ? <section className="heard rall">{d.reviews.map((r: Row) => <Review key={r.id} r={r} />)}</section> : <p className="state">{t('cv.none')}</p>}</Load></Page>
}
