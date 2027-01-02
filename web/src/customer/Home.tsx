import { ArrowRight, BadgeCheck, CalendarDays, ChevronRight, MapPin, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useApi, useApp, type Row } from '../lib.tsx'
import { CarTile, CatIcon, Load, Photo, Stars, Status } from '../ui.tsx'
import { fileUrl } from '../lib.tsx'
import { BellLink } from '../shell.tsx'
import { TRACK } from '../../../shared/status.ts'

export const useRegion = (): [number, (id: number) => void] => {
  const { boot } = useApp()
  const [id, set] = useState(() => { const s = Number(localStorage.getItem('region')); return boot.regions.some((r: Row) => r.id === s) ? s : boot.regions[0].id })
  return [id, (x) => { localStorage.setItem('region', String(x)); set(x) }]
}
export const RegionSelect = ({ value, onChange, all }: { value: number | ''; onChange: (id: any) => void; all?: boolean }) => {
  const { boot, L, t } = useApp()
  return <label className="region"><MapPin size={17} aria-hidden /><select aria-label={t('f.region')} value={value} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}>{all && <option value="">{t('all_regions')}</option>}{boot.regions.map((r: Row) => <option key={r.id} value={r.id}>{L(r, 'name')}</option>)}</select></label>
}
export const ProductPrice = ({ p }: { p: Row }) => {
  const { t, money } = useApp()
  if (p.price_type === 'quote') return <span className="price q">{t('pt.quote')}</span>
  return <span className="price">{p.sale_price < p.price && <s>{money(p.price)}</s>}<b>{money(p.sale_price)}</b>{p.price_type !== 'fixed' && <small>{t('pt.' + p.price_type)}</small>}</span>
}
export const ShopRow = ({ s, picked }: { s: Row; picked?: boolean }) => {
  const { t, money } = useApp()
  return <Link to={`/gara/${s.id}`} className={'shoprow' + (picked ? ' picked' : '')}><Photo id={s.photo} /><span className="grow">
    <b>{s.name}{s.verified && <BadgeCheck size={17} className="teal" aria-label={t('verified')} />}</b>
    <span className="meta"><Stars value={s.stats.rating} count={s.stats.reviews} /><span>{s.km} km</span>{s.done > 0 && <span>{t('done_count', { n: s.done })}</span>}</span>
    <span className="muted clip">{s.address}</span>{s.from_price != null && <span className="from">{t('from_price', { price: money(s.from_price) })}</span>}</span></Link>
}

/** 진행 중인 정비. 앱을 다시 열었을 때 가장 먼저 찾는 것이라 맨 위에 둔다 */
function Ongoing() {
  const { t, L, date } = useApp()
  const q = useApi<Row[]>('/bookings')
  const b = q.data?.find((x) => !['closed', 'cancelled', 'no_show'].includes(x.status))
  if (!b) return null
  const next = TRACK[TRACK.indexOf(b.status) + 1]
  return <div className="block"><div className="blockhead"><h2>{t('home.ongoing')}</h2><Link to="/bookings">{t('ck.see_all')}<ChevronRight size={18} aria-hidden /></Link></div>
    <Link to={`/bookings/${b.id}`} className="job card"><CarTile /><span className="grow"><b className="name">{L(b, 'title')}</b><Status s={b.status} />{TRACK.includes(b.status) && next && <span className="then"><ArrowRight size={18} aria-hidden /><span>{t('ck.next_step', { v: t('st.' + next) })}</span></span>}
      <span className="small muted withicon"><CalendarDays size={17} aria-hidden />{date(b.slot_start, { time: true, tz: b.timezone })}</span></span><ChevronRight size={22} className="muted" aria-hidden /></Link></div>
}
export default function Home() {
  const { t, L, boot, date, me } = useApp()
  const [region, setRegion] = useRegion()
  const home = useApi(`/home?region=${region}`)
  const nav = useNavigate()
  const banner = (pos: string) => home.data?.banners.filter((b: Row) => b.position === pos).map((b: Row) => (
    <Link key={b.id} to={b.link} className="banner">{b.photo && <img src={fileUrl(b.photo)} alt="" />}<span><b>{L(b, 'title')}</b>{L(b, 'body')}</span>{b.sponsored && <em className="ad">{t('ad')}</em>}</Link>))
  return <>
    <header className="hero">
      <div className="top"><Link to="/" className="logo">MOBIRO<span>Care</span></Link><RegionSelect value={region} onChange={setRegion} /><BellLink /></div>
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); nav('/gara?q=' + encodeURIComponent(String(new FormData(e.currentTarget).get('q') ?? ''))) }}><Search size={20} aria-hidden /><input name="q" type="search" placeholder={t('search.ph')} aria-label={t('search.ph')} /></form>
    </header>
    <main className="care">
      {me && <Ongoing />}
      <nav className="cats" aria-label={t('services')}>{boot.categories.map((c: Row) => c.slug === 'inspection' && boot.check?.open ? <a key={c.id} href={boot.check.url}><CatIcon name={c.icon} /><span>{L(c, 'name')}</span></a> : <Link key={c.id} to={c.mode === 'quote' ? `/quotes/new?category=${c.id}` : `/gara?category=${c.id}`}><CatIcon name={c.icon} /><span>{L(c, 'name')}</span></Link>)}</nav>
      {banner('top')}
      <Link to="/quotes/new" className="quotecta"><span><b>{t('home.quote')}</b>{t('home.quote_why')}</span><span className="btn">{t('home.quote_btn')}</span></Link>
      <Load q={home}>{(d) => <>
        {d.products.length > 0 && <section><h2>{t('home.products')}</h2><div className="strip">{d.products.map((p: Row) => <Link key={p.id} to={`/book/${p.shop_id}/${p.id}`}><Photo id={p.photo} icon={boot.categories.find((c: Row) => c.id === p.category_id)?.icon} /><b>{L(p, 'name')}</b><span className="muted clip">{p.shop_name}, {p.km} km</span><ProductPrice p={p} /></Link>)}</div></section>}
        {banner('middle')}
        <section><h2>{t('home.shops')}</h2>{d.shops.length ? <div className="rows">{d.shops.map((s: Row) => <ShopRow key={s.id} s={s} />)}</div> : <p className="state">{t('empty.shops')}</p>}</section>
        {d.reviews.length > 0 && <section><h2>{t('home.reviews')}</h2><div className="quotes">{d.reviews.map((r: Row) => <Link key={r.id} to={`/gara/${r.shop_id}`}><Stars value={r.overall} /><p>{r.body}</p><span className="muted">{r.shop_name}</span></Link>)}</div></section>}
        {d.notices[0] && <Link to="/notices" className="noticebar"><b>{t('notices')}</b><span className="clip">{L(d.notices[0], 'title')}</span><time className="muted">{date(d.notices[0].created_at)}</time></Link>}
      </>}</Load>
    </main>
  </>
}
