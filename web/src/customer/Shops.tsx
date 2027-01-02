import { BadgeCheck, List, LocateFixed, Map as MapIcon, MapPin, Phone, SlidersHorizontal } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { api, fileUrl, isoDay, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Load, Sheet, Stars } from '../ui.tsx'
import { ProductPrice, RegionSelect, ShopRow, useRegion } from './Home.tsx'
import { Page } from '../shell.tsx'
const MapView = lazy(() => import('../Map.tsx'))

export function Shops() {
  const { t, L, boot, toast } = useApp()
  const [sp, setSp] = useSearchParams()
  const [region, setRegion] = useRegion()
  const [at, setAt] = useState<{ lat: number; lng: number } | null>(null)
  const [everywhere, setEverywhere] = useState(false)
  const [map, setMap] = useState(false)
  const [filter, setFilter] = useState(false)
  const [picked, setPicked] = useState<string>()
  const p = new URLSearchParams(sp)
  if (at) { p.set('lat', String(at.lat)); p.set('lng', String(at.lng)) } else if (!everywhere) p.set('region', String(region))
  const q = useApi(`/shops?${p}`)
  const put = (k: string, v: string) => setSp((o) => { const n = new URLSearchParams(o); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })
  const extra = ['kind', 'brand', 'ev', 'verified', 'max', 'date'].filter((k) => sp.get(k)).length
  const locate = () => at ? setAt(null) : navigator.geolocation ? navigator.geolocation.getCurrentPosition((x) => setAt({ lat: x.coords.latitude, lng: x.coords.longitude }), () => toast(t('err.location'), true), { timeout: 10000 }) : toast(t('err.location'), true)
  return <Page title={t('nav.shops')} back={false} action={<button type="button" className="icon" aria-pressed={map} aria-label={t(map ? 'view.list' : 'view.map')} onClick={() => setMap(!map)}>{map ? <List /> : <MapIcon />}</button>}>
    <div className="filters shopbar">
      <RegionSelect all value={everywhere || at ? '' : region} onChange={(v) => { setAt(null); setEverywhere(v === ''); if (v) setRegion(v) }} />
      <button type="button" className="chip" aria-pressed={!!at} onClick={locate}><LocateFixed size={16} aria-hidden />{t('near_me')}</button>
      <button type="button" className="chip" aria-pressed={extra > 0} onClick={() => setFilter(true)}><SlidersHorizontal size={16} aria-hidden />{t('filter')}{extra > 0 && ` ${extra}`}</button>
      <select aria-label={t('f.category')} value={sp.get('category') ?? ''} onChange={(e) => put('category', e.target.value)}><option value="">{t('all_services')}</option>{boot.categories.map((c: Row) => <option key={c.id} value={c.id}>{L(c, 'name')}</option>)}</select>
      <select aria-label={t('sort')} value={sp.get('sort') ?? 'distance'} onChange={(e) => put('sort', e.target.value)}>{['distance', 'price', 'rating', 'recommended'].map((s) => <option key={s} value={s}>{t('sort.' + s)}</option>)}</select>
    </div>
    {sp.get('q') && <p className="pad tight">{t('search.result', { q: sp.get('q') })} <button type="button" className="link" onClick={() => put('q', '')}>{t('clear')}</button></p>}
    <Load q={q}>{(d) => <>
      {map && <Suspense fallback={<div className="map" />}><MapView center={d.center} pins={d.shops} picked={picked} onPick={setPicked} /></Suspense>}
      {d.shops.length ? <div className="rows">{(map && picked ? [...d.shops].sort((a: Row, b: Row) => +(b.id === picked) - +(a.id === picked)) : d.shops).map((s: Row) => <ShopRow key={s.id} s={s} picked={map && s.id === picked} />)}</div>
        : <div className="state"><p>{t('empty.shops')}</p>{!everywhere && <Btn kind="line" onClick={() => { setAt(null); setEverywhere(true) }}>{t('search_everywhere')}</Btn>}</div>}
    </>}</Load>
    {filter && <Sheet title={t('filter')} onClose={() => setFilter(false)}><Form submit={t('apply')} init={{ ...Object.fromEntries(sp), ev: sp.get('ev') === '1', verified: sp.get('verified') === '1', max: sp.get('max') ? Number(sp.get('max')) : '' }}
      fields={[{ k: 'kind', label: t('f.kind'), type: 'select', opts: [['official', t('kind.official')], ['independent', t('kind.independent')]] }, { k: 'brand', label: t('f.brand') }, { k: 'date', label: t('f.available_on'), type: 'date', min: isoDay(), max: isoDay(60) }, { k: 'max', label: t('f.max_price'), type: 'money' }, { k: 'ev', label: t('f.ev'), type: 'check' }, { k: 'verified', label: t('f.verified_only'), type: 'check' }]}
      onSubmit={async (v) => { for (const [k, x] of Object.entries(v)) put(k, x === true ? '1' : x === false || x == null ? '' : String(x)); setFilter(false) }} foot={<Btn kind="line" onClick={() => { setSp(sp.get('category') ? { category: sp.get('category')! } : {}); setFilter(false) }}>{t('reset')}</Btn>} /></Sheet>}
  </Page>
}

export const Hours = ({ hours }: { hours: Row }) => {
  const { t } = useApp()
  return <table className="hours"><tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => <tr key={d}><th scope="row">{t('day.' + d)}</th><td>{hours[d] ? `${hours[d][0]} - ${hours[d][1]}` : t('closed_day')}</td></tr>)}</tbody></table>
}
export function Shop() {
  const { id } = useParams()
  const { t, L, date, boot, me } = useApp()
  const q = useApi(`/shops/${id}`)
  const [report, setReport] = useState<string>()
  const { run } = useAction()
  return <Page title={q.data?.shop.name ?? t('nav.shops')}><Load q={q}>{({ shop: s, photos, products, reviews }) => <>
    {photos.length > 0 && <div className="gallery">{photos.map((p: string) => <img key={p} src={fileUrl(p)} alt={s.name} loading="lazy" />)}</div>}
    <section className="shophead">
      <h2>{s.name}</h2>
      <p className="meta"><Stars value={s.stats.rating} count={s.stats.reviews} />{s.done > 0 && <span>{t('done_count', { n: s.done })}</span>}<span>{t('kind.' + s.kind)}</span>{s.ev && <span>{t('f.ev')}</span>}</p>
      {s.verified && <p className="verified"><BadgeCheck size={18} aria-hidden />{t('verified_why')}</p>}
      <p>{L(s, 'description')}</p>
      <div className="links"><a href={`https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`} target="_blank" rel="noopener"><MapPin size={18} aria-hidden />{s.address}</a><a href={`tel:${s.phone}`}><Phone size={18} aria-hidden />{s.phone}</a></div>
    </section>
    <section><h2>{t('shop.services')}</h2>{products.length ? <div className="rows">{products.map((p: Row) => <div key={p.id} className="product"><div className="grow"><b>{L(p, 'name')}</b>{L(p, 'desc') && <p className="muted">{L(p, 'desc')}</p>}<span className="meta">{p.part_brand && <span>{p.part_brand}</span>}<span>{t('minutes', { n: p.duration_min })}</span>{p.warranty && <span>{t('f.warranty')}: {p.warranty}</span>}</span><ProductPrice p={p} /></div>
      <Link className="btn" to={p.price_type === 'quote' ? `/quotes/new?category=${p.category_id}` : `/book/${s.id}/${p.id}`}>{t(p.price_type === 'quote' ? 'ask_quote' : 'book')}</Link></div>)}</div> : <p className="state">{t('empty.products')}</p>}</section>
    <section><h2>{t('shop.info')}</h2><dl className="info"><dt>{t('f.hours')}</dt><dd><Hours hours={s.hours} /></dd>{s.brands.length > 0 && <><dt>{t('f.brands')}</dt><dd>{s.brands.join(', ')}</dd></>}{s.category_ids.length > 0 && <><dt>{t('f.specialties')}</dt><dd>{boot.categories.filter((c: Row) => s.category_ids.includes(c.id)).map((c: Row) => L(c, 'name')).join(', ')}</dd></>}{s.equipment && <><dt>{t('f.equipment')}</dt><dd>{s.equipment}</dd></>}<dt>{t('f.mechanics')}</dt><dd>{s.mechanics}</dd>{s.warranty && <><dt>{t('f.warranty')}</dt><dd>{s.warranty}</dd></>}</dl></section>
    <section><h2>{t('reviews')}</h2>{reviews.length ? <div className="reviews">{reviews.map((r: Row) => <article key={r.id}><header><Stars value={r.overall} /><b>{r.author}</b><time className="muted">{date(r.created_at)}</time></header><p className="muted small">{L(r, 'title')}, {t('review.verified')}</p><p>{r.body}</p>
      <p className="scores">{['price', 'quality', 'kindness', 'punctual', 'clean'].map((k) => <span key={k}>{t('rv.' + k)} <b>{r[k]}</b></span>)}</p>
      {r.photos && <div className="files">{r.photos.map((f: string) => <a key={f} className="thumb" href={fileUrl(f)} target="_blank" rel="noopener"><img src={fileUrl(f)} alt="" loading="lazy" /></a>)}</div>}
      {r.reply && <blockquote><b>{s.name}</b><br />{r.reply}</blockquote>}{me && <button type="button" className="link small" onClick={() => setReport(r.id)}>{t('report')}</button>}</article>)}</div> : <p className="state">{t('no_reviews')}</p>}</section>
    <div className="dock"><Link className="btn line" to={`/quotes/new`}>{t('ask_quote')}</Link>{products.some((p: Row) => p.price_type !== 'quote') && <a className="btn" href="#services" onClick={(e) => { e.preventDefault(); document.querySelector('.product')?.scrollIntoView({ block: 'center' }) }}>{t('choose_service')}</a>}</div>
  </>}</Load>
    {report && <Sheet title={t('report')} onClose={() => setReport(undefined)}><Form submit={t('report')} fields={[{ k: 'reason', label: t('f.reason'), type: 'area', req: true }]} onSubmit={async (v) => { await api('POST', `/reviews/${report}/report`, v); setReport(undefined); run(async () => {}, t('ok.reported')) }} /></Sheet>}
  </Page>
}
