import { Camera, Check, FileText, Lock, Plus, ShieldCheck, Upload, UserRound, X } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { ALL_BRANDS, CHECK_EQUIPMENT, EXPERT_MIN_YEARS } from '../../../shared/check.ts'
import { api, ApiError, fileUrl, upload, useAction, useApi, useApp, type Row } from '../lib.tsx'
import { Agree, Btn, Files, Hours, Load, Sheet } from '../ui.tsx'
import { Brand } from './Brand.tsx'
import { dropDraft, readDraft, saveDraft } from './draft.ts'
import { useCatalog } from './Home.tsx'

const HOURS = Object.fromEntries([1, 2, 3, 4, 5, 6].map((x) => [x, ['08:00', '18:00']]))
type Fees = Record<string, number>
type Choice = { label: ReactNode; on: boolean; flip: () => void }
const Chip = ({ label, on, flip }: Choice) => <button type="button" className="chip" aria-pressed={on} onClick={flip}>{on && <Check size={17} strokeWidth={2.6} aria-hidden />}{label}</button>

/** 전문가 신청서. 승인된 뒤 '내 정보'를 고칠 때도 같은 양식을 쓴다 */
export function ProfileForm({ prev = {}, had = [], hadCerts = [], apply, done }: { prev?: Row; had?: Row[]; hadCerts?: Row[]; apply: boolean; done: () => void }) {
  const cat = useCatalog()
  return <Load q={cat}>{(c) => <Fields c={c} prev={prev} had={had} hadCerts={hadCerts} apply={apply} done={done} />}</Load>
}
function Fields({ c, prev, had, hadCerts, apply, done }: { c: Row; prev: Row; had: Row[]; hadCerts: Row[]; apply: boolean; done: () => void }) {
  const { t, L, me } = useApp()
  const id = useId(), first = apply && !prev.id
  const [v, setV] = useState<Row>(() => ({ intro: '', career_years: '', career: '', certificates: '', notice: '', photo: '', ev: false, not_dealer: false, ...prev, brands: prev.brands ?? [], equipment: prev.equipment ?? [], excluded_classes: prev.excluded_classes ?? [], certs: [], docs: [], ...(first ? readDraft(me!.id).form : {}) }))
  const [bad, setBad] = useState<{ msg: string; fields: string[] }>({ msg: '', fields: [] })
  const [up, setUp] = useState('')
  // 프로필 공개, 고객에게 제공, 정산 정보는 신청할 때 받는다. 고객으로 가입한 사람은 전문가용 약관도 여기서 처음 본다
  const asked = useApi<{ need: string[] }>(apply ? '/check/pro/agreed' : null), must = (apply && asked.data?.need) || [], [agree, setAgree] = useState<Row>({})
  const [more, setMore] = useState(false)
  const { busy, run } = useAction()
  useEffect(() => { if (first) saveDraft(me!.id, { form: v }) }, [v])
  const set = (k: string, x: unknown) => setV((o) => ({ ...o, [k]: x }))
  const flip = (k: string, x: string) => setV((o) => ({ ...o, [k]: o[k].includes(x) ? o[k].filter((y: string) => y !== x) : [...o[k], x] }))
  // 관리자가 차종을 추가하면 그 제조사도 여기에 저절로 나온다
  const makes = [...new Set<string>(c.models.map((m: Row) => m.make))]
  // 목록이 생기기 전에 직접 적은 이름도 대소문자만 다르면 같은 제조사로 본다
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const has = (m: string) => v.brands.some((b: string) => same(b, m))
  // 전 브랜드와 낱개는 함께 고르지 않는다
  const all = v.brands.includes(ALL_BRANDS), every = <Chip key={ALL_BRANDS} label={<Brand name={ALL_BRANDS} />} on={all} flip={() => set('brands', all ? [] : [ALL_BRANDS])} />
  const lead = ['Toyota', 'Hyundai', 'VinFast'].filter((m) => makes.includes(m))
  const brand = (m: string) => <Chip key={m} label={<Brand name={m} />} on={has(m)} flip={() => set('brands', has(m) ? v.brands.filter((b: string) => !same(b, m)) : [...(all ? [] : v.brands), m])} />

  const pick = async (k: 'certs' | 'docs' | 'photo', files: FileList | null) => {
    if (!files?.length) return
    setUp(k); setBad({ msg: '', fields: [] })
    try {
      for (const file of Array.from(files)) {
        const r = await upload({ certs: 'expert_cert', docs: 'expert_doc', photo: 'expert_photo' }[k], file)
        setV((o) => ({ ...o, [k]: k === 'photo' ? r.id : [...o[k], r].slice(0, 8) }))
      }
    } catch (e) { setBad({ msg: t('err.' + (e as ApiError).code), fields: [k] }) } finally { setUp('') }
  }
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    setBad({ msg: '', fields: [] })
    if (apply && !v.certs.length && !hadCerts.length) return setBad({ msg: t('err.cert_required'), fields: ['certs'] })
    run(async () => {
      try {
        const body = { ...v, career_years: Number(v.career_years), photo: v.photo || null, certs: v.certs.map((x: Row) => x.id), docs: v.docs.map((x: Row) => x.id) }
        const { schedule, bank } = first ? readDraft(me!.id) : {}
        await (apply ? api('POST', '/check/pro/apply', { ...body, schedule, bank, ...(must.length && { agree: must }) }) : api('PUT', '/check/pro/profile', body))
        if (first) dropDraft(me!.id)
        done()
      } catch (err) {
        if (!(err instanceof ApiError)) throw err
        setBad({ msg: err.code === 'cancelled' ? '' : t('err.' + err.code), fields: err.code === 'cert_required' ? ['certs'] : err.fields })
      }
    })
  }
  const at = (k: string) => ({ id: id + k, value: v[k], 'aria-invalid': bad.fields.includes(k) || undefined, onChange: (e: React.ChangeEvent<any>) => set(k, e.target.value) })
  const field = (k: string, label: ReactNode, input: ReactNode, o: { req?: boolean; hint?: string; row?: boolean } = {}) => <div className={'field' + (o.row ? ' arow' : '') + (bad.fields.includes(k) ? ' bad' : '')}><label htmlFor={id + k}>{label}{o.req && <span className="req" aria-hidden> *</span>}</label>{input}{o.hint && <small id={id + k + 'h'}>{o.hint}</small>}</div>
  // 같은 글을 뒤에 깔아 칸의 높이를 정한다. 아이폰은 field-sizing을 몰라 예시와 긴 글이 잘린다
  const grow = (k: string, ph: string, input: ReactNode) => <span className="grow" data-text={(v[k] || ph) + ' '}>{input}</span>
  const choices = (k: string, label: ReactNode, hint: string, list: ReactNode) => <div className="field"><span className="label" id={id + k}>{label}</span>{hint && <small>{hint}</small>}<div className="chips" role="group" aria-labelledby={id + k}>{list}</div></div>
  const files = (k: 'certs' | 'docs', label: ReactNode, hint: string, add: string, old: Row[], req: boolean) => <div className={'field' + (bad.fields.includes(k) ? ' bad' : '')}>
    <span className="label"><span>{label}{req && <span className="req" aria-hidden> *</span>}</span><span className="abadge grey"><Lock size={15} aria-hidden />{t('cp.docs_only')}</span></span>
    <small>{hint}</small>
    <Files list={old} />
    {v[k].length > 0 && <div className="files">{v[k].map((x: Row) => <span key={x.id} className="thumb">{x.mime.startsWith('image/') ? <img src={fileUrl(x.id)} alt="" /> : <FileText aria-label="PDF" />}<button type="button" aria-label={t('remove')} onClick={() => set(k, v[k].filter((y: Row) => y !== x))}><X size={14} /></button></span>)}</div>}
    <label className="adrop">{up === k ? <span className="spinner small" aria-hidden /> : <Upload size={26} aria-hidden />}{add}<input className="sr" type="file" multiple accept="image/*,application/pdf" onChange={(e) => { pick(k, e.target.files); e.target.value = '' }} /></label>
  </div>
  const many = <span className="amany">({t('cp.many')})</span>

  return <>
    <form className="aform" onSubmit={send}>
      <article>
        <h2>{t('cp.g_profile')}<span className="abadge">{t('cp.public')}</span></h2>
        <label className="aphoto"><span className="aface">{v.photo ? <img src={fileUrl(v.photo)} alt={t('cp.photo')} /> : <UserRound size={62} strokeWidth={1.4} aria-hidden />}<i>{up === 'photo' ? <span className="spinner small" aria-hidden /> : <Camera size={18} aria-hidden />}</i></span><b>{t(v.photo ? 'cp.photo_change' : 'cp.photo_add')}</b><input className="sr" type="file" accept="image/*" onChange={(e) => { pick('photo', e.target.files); e.target.value = '' }} /></label>
        {field('intro', t('cp.intro'), <textarea {...at('intro')} rows={3} required minLength={5} maxLength={1000} placeholder={t('cp.intro_ph')} aria-describedby={id + 'introh'} />, { req: true, hint: t('cp.intro_hint') })}
      </article>
      <article>
        <h2>{t('cp.g_career')}</h2>
        {field('career_years', t('cp.years'), <span className="ayears"><input {...at('career_years')} type="number" inputMode="numeric" step="1" min={EXPERT_MIN_YEARS} max={70} required /><span aria-hidden>{t('cp.year_unit')}</span></span>, { req: true, row: true })}
        {field('career', t('cp.career'), grow('career', t('cp.career_hint'), <textarea {...at('career')} rows={1} required minLength={2} maxLength={2000} placeholder={t('cp.career_hint')} />), { req: true, row: true })}
        {field('certificates', <>{t('cp.certs')} <span className="amany">({t('cp.optional')})</span></>, grow('certificates', t('cp.certs_ph'), <textarea {...at('certificates')} rows={1} maxLength={1000} placeholder={t('cp.certs_ph')} />), { row: true })}
        {files('certs', t('cp.cert_file'), t('cp.cert_hint'), t('cp.cert_add'), hadCerts, apply)}
        {files('docs', <>{t('cp.docs')} <span className="amany">({t('cp.optional')})</span></>, t('cp.docs_hint'), t('cp.docs_add'), had, false)}
      </article>
      <article>
        <h2>{t('cp.g_tools')}</h2>
        {choices('b', <>{t('cp.brands')} {many}</>, '', <>{every}{[...lead, ...v.brands.filter((b: string) => b !== ALL_BRANDS && !lead.some((m) => same(m, b)))].map(brand)}<button type="button" className="chip more" onClick={() => setMore(true)}><Plus size={18} aria-hidden />{t('add')}</button></>)}
        {choices('equipment', <>{t('cp.tools')} {many}</>, '', CHECK_EQUIPMENT.map((x) => <Chip key={x} label={t('eq.' + x)} on={v.equipment.includes(x)} flip={() => flip('equipment', x)} />))}
        {choices('excluded_classes', t('cp.excluded'), t('cp.excluded_hint'), c.classes.map((x: Row) => <Chip key={x.code} label={L(x, 'name')} on={v.excluded_classes.includes(x.code)} flip={() => flip('excluded_classes', x.code)} />))}
        <label className="aswitch"><b>{t('cp.ev')}</b><input type="checkbox" role="switch" checked={v.ev} onChange={(e) => set('ev', e.target.checked)} /></label>
        {field('notice', t('cp.notice'), <textarea {...at('notice')} rows={2} maxLength={1000} />)}
        <label className="check"><input type="checkbox" checked={v.not_dealer} required onChange={(e) => set('not_dealer', e.target.checked)} /><span>{t('cp.not_dealer')}</span></label>
      </article>
      {must.length > 0 && <article><Agree docs={must.map((k) => ({ k, doc: k, req: true, label: t(`consent.s_${k}`) }))} v={agree} put={(o) => setAgree((x) => ({ ...x, ...o }))} /></article>}
      {bad.msg && <p className="error" role="alert">{bad.msg}</p>}
      <Btn type="submit" className="wide" busy={busy} disabled={!!up}>{t(apply ? 'cp.send' : 'save')}</Btn>
    </form>
    {more && <Sheet title={t('cp.brands')} onClose={() => setMore(false)}><div className="aform"><div className="chips">{every}{makes.map(brand)}</div><Btn onClick={() => setMore(false)}>{t('cp.brands_done')}</Btn></div></Sheet>}
  </>
}
export const ApplyHow = () => { const { t } = useApp(); return <div className="ahow"><ShieldCheck size={34} aria-hidden /><p><b>{t('cp.how')}</b><span>{t('cp.how2')}</span></p></div> }

/** 갈 수 있는 지역과 지역마다 받을 출장비 */
function RegionFees({ fees, setFees, max }: { fees: Fees; setFees: (f: Fees) => void; max: number }) {
  const { t, L, boot } = useApp()
  // 처음에 고른 지역이 있는 도시만 펼친다. 고르는 동안 저절로 접히지 않게 다시 계산하지 않는다
  const [first] = useState(() => boot.regions.filter((r: Row) => r.id in fees).map((r: Row) => r.city))
  return <>{['HCM', 'HN'].map((city) => { const list = boot.regions.filter((r: Row) => r.city === city), n = list.filter((r: Row) => r.id in fees).length
    return <details key={city} open={first.includes(city)}><summary>{t(`ck.city_${city.toLowerCase()}`)}{n > 0 && ` (${n})`}</summary>{list.map((r: Row) => <div className="fee" key={r.id}><label className="check"><input type="checkbox" checked={r.id in fees} onChange={(e) => { const n = { ...fees }; if (e.target.checked) n[r.id] = 0; else delete n[r.id]; setFees(n) }} /><span>{L(r, 'name')}</span></label>{r.id in fees && <input inputMode="numeric" aria-invalid={fees[r.id] > max || undefined} aria-label={`${L(r, 'name')} ${t('ck.travel_fee')}`} value={fees[r.id].toLocaleString('vi-VN')} onChange={(e) => setFees({ ...fees, [r.id]: Number(e.target.value.replace(/\D/g, '').slice(0, 9)) })} />}</div>)}</details> })}</>
}
/** 활동 시간, 활동 지역, 쉬는 날 */
type Plan = { prev: Row; save: (v: { hours: Row; closed_dates: string[]; regions: { region_id: number; travel_fee: number }[] }) => Promise<unknown> }
export function ScheduleForm(p: Plan) {
  const cat = useCatalog()
  return <Load q={cat}>{(c) => <PlanForm {...p} max={c.travelMax} />}</Load>
}
function PlanForm({ prev, save, max }: Plan & { max: number }) {
  const { t, date, money } = useApp()
  const [hours, setHours] = useState<Row>(Object.keys(prev.hours ?? {}).length ? prev.hours : HOURS)
  const [fees, setFees] = useState<Fees>(Object.fromEntries((prev.regions ?? []).map((r: Row) => [r.region_id, r.travel_fee])))
  const [off, setOff] = useState<string[]>(prev.closed_dates ?? []), [day, setDay] = useState('')
  const [bad, setBad] = useState('')
  const { busy, run } = useAction()
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const miss = !Object.keys(hours).length ? t('cp.need_hours') : !Object.keys(fees).length ? t('cp.need_region') : Object.values(fees).some((x) => x > max) ? t('cp.fee_high', { max: money(max) }) : ''
    setBad(miss)
    if (!miss) run(() => save({ hours, closed_dates: day && !off.includes(day) ? [...off, day].sort() : off, regions: Object.entries(fees).map(([k, x]) => ({ region_id: Number(k), travel_fee: x })) }).then(() => { if (day) { setOff((o) => [...new Set([...o, day])].sort()); setDay('') } }))
  }
  return <form className="aform" onSubmit={send}>
    <article><h2>{t('ck.hours')}<span className="req" aria-hidden> *</span></h2><p className="small muted">{t('cp.hours_hint')}</p><div className="field"><Hours hours={hours} setHours={setHours} /></div></article>
    <article><h2>{t('cp.g_regions')}<span className="req" aria-hidden> *</span></h2><p className="small muted">{t('cp.regions_hint', { max: money(max) })}</p><div className="field"><RegionFees fees={fees} setFees={setFees} max={max} /></div></article>
    <article><h2>{t('cp.off_days')}</h2><p className="small muted">{t('cp.off_hint')}</p>
      {off.length > 0 && <div className="chips">{off.map((d) => <button type="button" className="chip" key={d} aria-label={`${date(d)} ${t('remove')}`} onClick={() => setOff(off.filter((x) => x !== d))}>{date(d)}<X size={15} aria-hidden /></button>)}</div>}
      <div className="aoff field"><input type="date" aria-label={t('cp.off_days')} value={day} onChange={(e) => setDay(e.target.value)} /><Btn kind="line" disabled={!day} onClick={() => { setOff([...new Set([...off, day])].sort()); setDay('') }}>{t('add')}</Btn></div></article>
    {bad && <p className="error" role="alert">{bad}</p>}
    <Btn type="submit" className="wide" busy={busy}>{t('save')}</Btn>
  </form>
}
