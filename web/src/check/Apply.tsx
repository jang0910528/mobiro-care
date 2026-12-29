import { BANKS } from '../../../shared/banks.ts'
import { Camera, FileText, Lock, Plus, ShieldCheck, Upload, UserRound, X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { CHECK_EQUIPMENT, EXPERT_MIN_YEARS } from '../../../shared/check.ts'
import { api, ApiError, fileUrl, upload, useAction, useApp, type Row } from '../lib.tsx'
import { Btn, Files, Hours, Load, Sheet } from '../ui.tsx'
import { Brand } from './Brand.tsx'
import { useCatalog } from './Home.tsx'

const STEPS = [['intro', 'career_years', 'career', 'certificates', 'brands', 'docs', 'photo'], ['equipment', 'excluded_classes', 'ev', 'regions']]
const HOURS = Object.fromEntries([1, 2, 3, 4, 5, 6].map((x) => [x, ['08:00', '18:00']]))
export type Fees = Record<string, number>
/** 고른 제조사와 함께 바로 보여 줄 제조사 수. 나머지는 '추가'에서 고른다 */
const SHOWN = 3

/** 갈 수 있는 지역과 지역마다 받을 출장비 */
export function RegionFees({ fees, setFees }: { fees: Fees; setFees: (f: Fees) => void }) {
  const { t, L, boot } = useApp()
  // 처음에 고른 지역이 있는 도시만 펼친다. 고르는 동안 저절로 접히지 않게 다시 계산하지 않는다
  const [first] = useState(() => boot.regions.filter((r: Row) => r.id in fees).map((r: Row) => r.city))
  return <>{['HCM', 'HN'].map((city) => { const list = boot.regions.filter((r: Row) => r.city === city), n = list.filter((r: Row) => r.id in fees).length
    return <details key={city} open={first.includes(city)}><summary>{t(`ck.city_${city.toLowerCase()}`)}{n > 0 && ` (${n})`}</summary>{list.map((r: Row) => <div className="fee" key={r.id}><label className="check"><input type="checkbox" checked={r.id in fees} onChange={(e) => { const n = { ...fees }; if (e.target.checked) n[r.id] = 0; else delete n[r.id]; setFees(n) }} /><span>{L(r, 'name')}</span></label>{r.id in fees && <input inputMode="numeric" aria-label={`${L(r, 'name')} ${t('ck.travel_fee')}`} value={fees[r.id].toLocaleString('vi-VN')} onChange={(e) => setFees({ ...fees, [r.id]: Number(e.target.value.replace(/\D/g, '').slice(0, 9)) })} />}</div>)}</details> })}</>
}
/** 전문가 신청은 세 단계, 내 정보 수정은 같은 칸을 한 화면에 이어서 보여 준다 */
export function ProfileForm({ prev = {}, had = [], regions = [], apply, done }: { prev?: Row; had?: Row[]; regions?: Row[]; apply: boolean; done: () => void }) {
  const cat = useCatalog()
  return <Load q={cat}>{(c) => <Fields c={c} prev={prev} had={had} regions={regions} apply={apply} done={done} />}</Load>
}
function Fields({ c, prev, had, regions, apply, done }: { c: Row; prev: Row; had: Row[]; regions: Row[]; apply: boolean; done: () => void }) {
  const { t, L } = useApp()
  const id = useId()
  const [v, setV] = useState<Row>({ intro: '', career_years: '', career: '', certificates: '', notice: '', photo: '', ev: false, not_dealer: false, ...prev, brands: prev.brands ?? [], equipment: prev.equipment ?? [], excluded_classes: prev.excluded_classes ?? [], docs: [] })
  const [fees, setFees] = useState<Fees>(Object.fromEntries(regions.map((r) => [r.region_id, r.travel_fee])))
  const [hours, setHours] = useState<Row>(Object.keys(prev.hours ?? {}).length ? prev.hours : HOURS)
  const [bank, setBank] = useState<Row>({ bin: prev.bank_bin ?? '', account: prev.bank_account ?? '', holder: prev.bank_holder ?? '' })
  const [step, setStep] = useState(1)
  const [bad, setBad] = useState<{ msg: string; fields: string[] }>({ msg: '', fields: [] })
  const [up, setUp] = useState('')
  const [more, setMore] = useState(false)
  const { busy, run } = useAction()
  const set = (k: string, x: unknown) => setV((o) => ({ ...o, [k]: x }))
  const flip = (k: string, x: string) => setV((o) => ({ ...o, [k]: o[k].includes(x) ? o[k].filter((y: string) => y !== x) : [...o[k], x] }))
  const hasBank = !!(bank.bin || bank.account || bank.holder)
  const go = (n: number) => { setStep(n); scrollTo(0, 0) }
  // 관리자가 차종을 추가하면 그 제조사도 여기에 저절로 나온다
  const makes = [...new Set<string>(c.models.map((m: Row) => m.make))]
  // 목록이 생기기 전에 직접 적은 이름도 대소문자만 다르면 같은 제조사로 본다
  const has = (m: string) => v.brands.some((b: string) => b.toLowerCase() === m.toLowerCase())
  const pickBrand = (m: string) => set('brands', has(m) ? v.brands.filter((b: string) => b.toLowerCase() !== m.toLowerCase()) : [...v.brands, m])
  const lead = ['Toyota', 'Hyundai', 'VinFast'].filter((m) => makes.includes(m)).slice(0, SHOWN)
  const chips = [...lead, ...v.brands.filter((b: string) => !lead.some((m) => m.toLowerCase() === b.toLowerCase()))]

  const pick = async (k: 'docs' | 'photo', files: FileList | null) => {
    if (!files?.length) return
    setUp(k); setBad({ msg: '', fields: [] })
    try {
      for (const file of Array.from(files)) {
        const r = await upload(k === 'docs' ? 'expert_doc' : 'expert_photo', file)
        setV((o) => ({ ...o, [k]: k === 'photo' ? r.id : [...o.docs, r].slice(0, 8) }))
      }
    } catch (e) { setBad({ msg: t('err.' + (e as ApiError).code), fields: [k] }) } finally { setUp('') }
  }
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    setBad({ msg: '', fields: [] })
    if (apply && step === 1) {
      if (!v.docs.length && !had.length) return setBad({ msg: t('err.docs_required'), fields: ['docs'] })
      return go(2)
    }
    if (apply && step === 2) return Object.keys(fees).length ? go(3) : setBad({ msg: t('cp.need_region'), fields: ['regions'] })
    if (apply && !Object.keys(hours).length) return setBad({ msg: t('cp.need_hours'), fields: ['hours'] })
    run(async () => {
      try {
        const { hours: _h, closed_dates, ...rest } = v
        const body = { ...rest, career_years: Number(v.career_years), photo: v.photo || null, docs: v.docs.map((x: Row) => x.id) }
        const plan = { hours, closed_dates: closed_dates ?? [], regions: Object.entries(fees).map(([k, x]) => ({ region_id: Number(k), travel_fee: x })) }
        await (apply ? api('POST', '/check/pro/apply', { ...body, schedule: plan, bank: hasBank ? { ...bank, account: bank.account.replace(/[\s.-]/g, '') } : null }) : api('PUT', '/check/pro/profile', body))
        done()
      } catch (err) {
        if (!(err instanceof ApiError)) throw err
        const fields = err.code === 'docs_required' ? ['docs'] : err.fields
        setBad({ msg: err.code === 'cancelled' ? '' : t('err.' + err.code), fields })
        const n = STEPS.findIndex((ks) => fields.some((f) => ks.includes(f.split('.')[0]) || (ks.includes('regions') && f.startsWith('schedule.regions'))))
        if (apply && n >= 0) go(n + 1)
      }
    })
  }
  const at = (k: string) => ({ id: id + k, value: v[k], 'aria-invalid': bad.fields.includes(k) || undefined, onChange: (e: React.ChangeEvent<any>) => set(k, e.target.value) })
  const field = (k: string, label: string, input: ReactNode, req = false, hint = '') => <div className={'field' + (bad.fields.includes(k) ? ' bad' : '')}><label htmlFor={id + k}>{label}{req && <span className="req" aria-hidden> *</span>}</label>{input}{hint && <small id={id + k + 'h'}>{hint}</small>}</div>
  const choices = (k: string, label: string, opts: [string, string][]) => <div className="field"><span className="label" id={id + k}>{label}</span><div className="chips" role="group" aria-labelledby={id + k}>{opts.map(([a, b]) => <button type="button" key={a} className="chip" aria-pressed={v[k].includes(a)} onClick={() => flip(k, a)}>{b}</button>)}</div></div>
  const brand = (m: string) => <button type="button" key={m} className="chip" aria-pressed={has(m)} onClick={() => pickBrand(m)}><Brand name={m} /></button>

  return <>
    {apply && step === 1 && <div className="ahow"><ShieldCheck size={32} aria-hidden /><p>{t('cp.how')}</p></div>}
    <form className="aform" onSubmit={send}>
      {(!apply || step === 1) && <>
        <article>
          <h2>{t('cp.g_profile')}<span className="abadge">{t('cp.public')}</span></h2>
          <div className="aphoto"><span className="aface">{v.photo ? <img src={fileUrl(v.photo)} alt={t('cp.photo')} /> : <UserRound size={58} strokeWidth={1.4} aria-hidden />}<i><Camera size={18} aria-hidden /></i></span>
            <label className="btn line">{up === 'photo' && <span className="spinner small" aria-hidden />}{t(v.photo ? 'cp.photo_change' : 'cp.photo_add')}<input className="sr" type="file" accept="image/*" onChange={(e) => { pick('photo', e.target.files); e.target.value = '' }} /></label></div>
          {field('intro', t('cp.intro'), <textarea {...at('intro')} rows={3} required minLength={5} maxLength={1000} placeholder={t('cp.intro_ph')} aria-describedby={id + 'introh'} />, true, t('cp.intro_hint'))}
          <div className="field"><span className="label" id={id + 'b'}>{t('cp.brands')}</span><div className="chips" role="group" aria-labelledby={id + 'b'}>{chips.map(brand)}<button type="button" className="chip more" onClick={() => setMore(true)}><Plus size={18} aria-hidden />{t('add')}</button></div></div>
        </article>
        <article>
          <h2>{t('cp.g_career')}</h2>
          {field('career_years', t('cp.years'), <span className="ayears"><input {...at('career_years')} type="number" inputMode="numeric" step="1" min={EXPERT_MIN_YEARS} max={70} required placeholder={String(EXPERT_MIN_YEARS)} aria-describedby={id + 'career_yearsh'} /><span aria-hidden>{t('cp.year_unit')}</span></span>, true, t('cp.years_hint'))}
          {field('career', t('cp.career'), <textarea {...at('career')} className="one" rows={1} required minLength={2} maxLength={2000} placeholder={t('cp.career_hint')} />, true)}
          {field('certificates', t('cp.certs'), <textarea {...at('certificates')} className="one" rows={1} maxLength={1000} placeholder={t('cp.certs_ph')} />)}
        </article>
        <article className={bad.fields.includes('docs') ? 'bad' : ''}>
          <h2>{t('cp.docs')}{apply && <span className="req" aria-hidden> *</span>}<span className="abadge"><Lock size={16} aria-hidden />{t('cp.docs_only')}</span></h2>
          <p className="small muted">{t('cp.docs_hint')}</p>
          <Files list={had} />
          {v.docs.length > 0 && <div className="files">{v.docs.map((x: Row) => <span key={x.id} className="thumb">{x.mime.startsWith('image/') ? <img src={fileUrl(x.id)} alt="" /> : <FileText aria-label="PDF" />}<button type="button" aria-label={t('remove')} onClick={() => set('docs', v.docs.filter((y: Row) => y !== x))}><X size={14} /></button></span>)}</div>}
          <label className="adrop">{up === 'docs' ? <span className="spinner small" aria-hidden /> : <Upload size={26} aria-hidden />}{t('cp.docs_add')}<input className="sr" type="file" multiple accept="image/*,application/pdf" onChange={(e) => { pick('docs', e.target.files); e.target.value = '' }} /></label>
        </article>
      </>}
      {(!apply || step === 2) && <article>
        <h2>{t('cp.g_tools')}</h2>
        {choices('equipment', t('ck.equipment'), CHECK_EQUIPMENT.map((x) => [x, t('eq.' + x)]))}
        <label className="check"><input type="checkbox" checked={v.ev} onChange={(e) => set('ev', e.target.checked)} /><span>{t('cp.ev')}</span></label>
        {choices('excluded_classes', t('cp.excluded'), c.classes.map((x: Row) => [x.code, L(x, 'name')]))}
      </article>}
      {apply && step === 2 && <article>
        <h2>{t('cp.g_regions')}<span className="req" aria-hidden> *</span></h2>
        <p className="small muted">{t('cp.regions_hint')}</p>
        <div className="field"><RegionFees fees={fees} setFees={setFees} /></div>
      </article>}
      {apply && step === 3 && <>
        <article>
          <h2>{t('ck.hours')}<span className="req" aria-hidden> *</span></h2>
          <p className="small muted">{t('cp.hours_hint')}</p>
          <div className="field"><Hours hours={hours} setHours={setHours} /></div>
        </article>
        <article>
          <h2>{t('cp.g_bank')}<span className="abadge"><Lock size={16} aria-hidden />{t('cp.docs_only')}</span></h2>
          <p className="small muted">{t('cp.bank_later')}</p>
          <label className="field">{t('cka.bank')}<select value={bank.bin} required={hasBank} onChange={(e) => setBank({ ...bank, bin: e.target.value })}><option value="">{t('cp.bank_pick')}</option>{Object.entries(BANKS).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <label className="field">{t('cka.account')}<input value={bank.account} required={hasBank} pattern="[0-9A-Za-z\s.\-]{4,30}" maxLength={30} autoComplete="off" onChange={(e) => setBank({ ...bank, account: e.target.value })} /></label>
          <label className="field">{t('cka.holder')}<input value={bank.holder} required={hasBank} minLength={2} maxLength={80} autoComplete="off" placeholder={t('cpo.holder_hint')} onChange={(e) => setBank({ ...bank, holder: e.target.value })} /></label>
        </article>
      </>}
      {(!apply || step === 3) && <article>
        {field('notice', t('cp.notice'), <textarea {...at('notice')} rows={3} maxLength={1000} />)}
        <label className="check"><input type="checkbox" checked={v.not_dealer} required onChange={(e) => set('not_dealer', e.target.checked)} /><span>{t('cp.not_dealer')}</span></label>
      </article>}
      {bad.msg && <p className="error" role="alert">{bad.msg}</p>}
      <div className="ago">{apply && step > 1 && <Btn kind="line" onClick={() => go(step - 1)}>{t('back')}</Btn>}<Btn type="submit" busy={busy} disabled={!!up}>{t(!apply ? 'save' : step < 3 ? 'ck.next' : 'cp.send')}{apply && step < 3 && <small>{step}/3</small>}</Btn></div>
    </form>
    {more && <Sheet title={t('cp.brands')} onClose={() => setMore(false)}><div className="aform"><div className="chips">{makes.map(brand)}</div><Btn onClick={() => setMore(false)}>{t('cp.brands_done')}</Btn></div></Sheet>}
  </>
}
