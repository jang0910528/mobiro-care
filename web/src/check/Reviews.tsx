import { ChevronRight, Star } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { fileUrl, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Load } from '../ui.tsx'
import { MakePick } from './MakePick.tsx'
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
      <span className="five" role="img" aria-label={`${r.rating}/5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={17} className={n <= r.rating ? 'on' : ''} aria-hidden />)}</span><q>{r.body}</q>{r.photos?.length > 0 && <span className="rmini">{r.photos.slice(0, 3).map((x: string) => <img key={x} src={fileUrl(x)} alt="" loading="lazy" />)}</span>}<small className="by">{r.author} · {date(r.created_at)}{r.by_mobiro && <> · {t('cv.by_mobiro_s')}</>}</small></Link>)}</div>
    {list.length > 1 && <div className="rdots" aria-hidden>{list.map((r, i) => <i key={r.id} className={i === at ? 'on' : ''} />)}</div>}</section>
}
const STARS = ['5', '4', 'low'] as const
/** 후기 전체 보기. 별점과 제조사로 거르고, 고르지 않으면 최신순으로 모두 보인다 */
export default function Reviews() {
  const { t } = useApp(), [sp, setSp] = useSearchParams(), stars = STARS.find((x) => x === sp.get('stars')) ?? '', make = sp.get('make') ?? '', on = !!stars || !!make
  const put = (k: string, v: string) => setSp((p) => { if (v) p.set(k, v); else p.delete(k); return p }, { replace: true })
  const q = useApi(`/check/reviews?${new URLSearchParams({ ...(stars && { stars }), ...(make && { make }) })}`), makes: string[] = q.data?.makes ?? []
  return <Page title={t('cv.home')}><p className="muted rwhy">{t('cv.home_d')}</p>{(makes.length > 0 || on) && <div className="rfilter"><select aria-label={t('cv.stars')} value={stars} onChange={(e) => put('stars', e.target.value)}><option value="">{t('cv.f_stars')}</option>{STARS.map((x) => <option key={x} value={x}>{t(`cv.f_${x}`)}</option>)}</select>
    <MakePick makes={[...new Set([...makes, ...(make ? [make] : [])])]} value={make} blank={t('cv.f_make')} onChange={(x) => put('make', x)} /></div>}
    <Load q={q}>{(d) => d.reviews.length ? <section className="heard rall">{d.reviews.map((r: Row) => <Review key={r.id} r={r} />)}</section> : <div className="state"><p>{t(on ? 'cv.f_none' : 'cv.none')}</p>{on && <Btn kind="line" onClick={() => setSp({}, { replace: true })}>{t('cv.f_all')}</Btn>}</div>}</Load></Page>
}
