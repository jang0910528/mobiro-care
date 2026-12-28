import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { fileUrl, useApi, useApp, type Row } from '../lib.tsx'
import { Page } from '../shell.tsx'
import { Btn, Load, Sheet, Stars } from '../ui.tsx'
import { Finder, useCatalog } from './Home.tsx'

export const Face = ({ e, big }: { e: Row; big?: boolean }) => e.photo ? <img className={'face' + (big ? ' big' : '')} src={fileUrl(e.photo)} alt="" loading="lazy" /> : <span className={'face' + (big ? ' big' : '')} aria-hidden><svg viewBox="0 0 24 24"><circle cx="12" cy="7.6" r="4.4" /><path d="M3.4 21.4c0-5 3.6-7.7 8.6-7.7s8.6 2.7 8.6 7.7c0 .4-.3.6-.7.6H4.1c-.4 0-.7-.2-.7-.6Z" /></svg></span>
export function ExpertRow({ e, to }: { e: Row; to: string }) {
  const { t, L, money } = useApp()
  return <Link className="expert" to={to}><Face e={e} /><span className="grow"><b>{e.name}</b><span className="small">{t('ck.career_years', { n: e.career_years })}{e.ev && `, ${t('ck.sees_ev')}`}</span>
    <span className="small">{e.stats.reviews ? <Stars value={e.stats.rating} count={e.stats.reviews} /> : <span className="fresh">{t('cv.new')}</span>}{e.stats.completed > 0 && ` ${t('cv.completed', { n: e.stats.completed })}`}</span>
    {e.brands.length > 0 && <span className="small muted">{t('ck.good_at', { v: e.brands.join(', ') })}</span>}<span className="small muted">{(e.regions ?? []).slice(0, 4).map((r: Row) => L(r, 'name')).join(', ')}</span></span>
    {e.price != null && <span className="cost"><b>{money(e.price)}</b><small className="muted">{t('ck.travel_included')}</small></span>}</Link>
}
export function Experts() {
  const { t, L, boot, date } = useApp()
  const [sp, setSp] = useSearchParams()
  const [edit, setEdit] = useState(false)
  const cat = useCatalog()
  const p = Object.fromEntries(sp) as Record<string, string>
  const q = useApi('/check/experts?' + sp)
  const put = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }
  const m = cat.data?.models.find((x: Row) => String(x.id) === p.model)
  const r = boot.regions.find((x: Row) => String(x.id) === p.region)
  const chosen = [m && `${m.make} ${m.model}`, r && L(r, 'name'), p.date && date(p.date)].filter(Boolean).join(', ')
  const keep = new URLSearchParams(Object.entries(p).filter(([k]) => ['model', 'region', 'date'].includes(k)))
  return <Page title={t('ck.experts')} back={false}>
    <div className="query"><span>{chosen || t('ck.no_filter')}</span><Btn kind="line small" onClick={() => setEdit(true)}>{t('ck.change')}</Btn></div>
    <div className="filters"><select aria-label={t('ck.sort')} value={p.sort ?? 'recommended'} onChange={(e) => put('sort', e.target.value)}>{['recommended', 'career', 'new'].map((s) => <option key={s} value={s}>{t(`ck.sort_${s}`)}</option>)}</select><button type="button" className="chip" aria-pressed={p.ev === '1'} onClick={() => put('ev', p.ev === '1' ? '' : '1')}>{t('ck.sees_ev')}</button></div>
    <section><Load q={q}>{(d) => d.experts.length ? d.experts.map((e: Row) => <ExpertRow key={e.id} e={e} to={`/experts/${e.id}?${keep}`} />) : <div className="state"><p>{t('ck.no_match')}</p>{p.date && <Btn kind="line" onClick={() => put('date', '')}>{t('ck.any_date')}</Btn>}</div>}</Load></section>
    {edit && <Sheet title={t('ck.finder')} onClose={() => setEdit(false)}><Finder init={p} done={() => setEdit(false)} /></Sheet>}
  </Page>
}
export function Expert() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const { t, L, money, boot, date } = useApp()
  const q = useApi(`/check/experts/${id}`)
  const cat = useCatalog()
  return <Page title={t('ck.expert')}><Load q={q}>{({ expert: e, reviews }) => <>
    <section className="xhead"><Face e={e} big /><div><h2>{e.name}</h2><p className="muted">{t('ck.career_years', { n: e.career_years })}</p><p>{e.stats.reviews ? <Stars value={e.stats.rating} count={e.stats.reviews} /> : <span className="fresh">{t('cv.new')}</span>}{e.stats.completed > 0 && ` ${t('cv.completed', { n: e.stats.completed })}`}</p></div></section>
    <section><p className="pre">{e.intro}</p>{e.notice && <p className="note pre">{e.notice}</p>}</section>
    <section><h2>{t('ck.background')}</h2><p className="pre">{e.career}</p>{e.certificates && <p className="pre">{e.certificates}</p>}<p className="small muted">{t('ck.reviewed_note')}</p>
      {e.brands.length > 0 && <><h3>{t('ck.brands')}</h3><ul className="tags">{e.brands.map((b: string) => <li key={b}>{b}</li>)}</ul></>}
      {e.equipment.length > 0 && <><h3>{t('ck.equipment')}</h3><ul className="tags">{e.equipment.map((x: string) => <li key={x}>{t('eq.' + x)}</li>)}</ul></>}
      <h3>{t('ck.cannot')}</h3><p>{[...e.excluded_classes.map((c: string) => L(cat.data?.classes.find((x: Row) => x.code === c), 'name')), !e.ev && t('ck.ev_cars')].filter(Boolean).join(', ') || t('none')}</p></section>
    {reviews.length > 0 && <section><h2>{t('cv.list')}</h2>{reviews.map((r: Row) => <article className="creview" key={r.id}><div className="between"><Stars value={r.rating} /><time className="small muted">{date(r.created_at)}</time></div><p className="small muted">{r.author}, {r.model}{r.grade && `, ${t('cv.result', { g: r.grade, n: r.defects })}`}</p>{r.keywords.length > 0 && <ul className="tags">{r.keywords.map((k: string) => <li key={k}>{t(`cv.k_${k}`)}</li>)}</ul>}<p className="pre">{r.body}</p>{r.reply && <p className="note pre"><b>{t('cv.expert_said')}</b> {r.reply}</p>}</article>)}</section>}
    <section><h2>{t('ck.travel')}</h2><table className="tariff"><tbody>{(e.regions ?? []).map((r: Row) => <tr key={r.region_id}><th scope="row">{L(r, 'name')}</th><td>{r.travel_fee ? money(r.travel_fee) : t('ck.free')}</td></tr>)}</tbody></table></section>
    <section><h2>{t('ck.hours')}</h2><table className="hours"><tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => <tr key={d}><th scope="row">{t('day.' + d)}</th><td>{e.hours[d]?.join('–') ?? t('closed_day')}</td></tr>)}</tbody></table></section>
    <div className="dock">{boot.check.open ? <Link className="btn" to={`/book/${e.id}?${sp}`}>{t('ck.book')}</Link> : <Btn disabled>{t('ck.opening')}</Btn>}</div>
  </>}</Load></Page>
}
