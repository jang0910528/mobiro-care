import { Globe, ChevronRight, Battery, Camera, CircleDot, ClipboardCheck, Disc3, Droplet, FileText, Paintbrush, Search, ShoppingBag, Snowflake, Sparkles, Star, Sun, Truck, Wrench, X, CarFront, Waves, Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { api, ApiError, fileUrl, upload, useAction, useApp, type Row } from './lib.tsx'
import { LANG_NAME, LANGS } from '../../shared/lang.ts'

const ICONS: Record<string, typeof Wrench> = { droplet: Droplet, 'circle-dot': CircleDot, battery: Battery, snowflake: Snowflake, clipboard: ClipboardCheck, disc: Disc3, wrench: Wrench, paint: Paintbrush, wash: Waves, sparkles: Sparkles, sun: Sun, camera: Camera, bag: ShoppingBag, truck: Truck, search: Search, tow: CarFront }
export const ICON_NAMES = Object.keys(ICONS)
export const CatIcon = ({ name, size = 24 }: { name?: string; size?: number }) => { const I = ICONS[name ?? ''] ?? Wrench; return <I size={size} strokeWidth={1.75} aria-hidden /> }

/** 차량번호판. 앱 전체에서 차량을 가리키는 유일한 표식 */
export const Plate = ({ children, big }: { children: ReactNode; big?: boolean }) => <span className={'plate' + (big ? ' big' : '')}>{children}</span>
/** 차 그림. 뜻이 없는 장식이라 읽지 않는다 */
export const CarArt = () => <svg className="car-art" viewBox="0 0 640 214" aria-hidden>
  <ellipse className="shade" cx="322" cy="204" rx="290" ry="9" />
  <path className="skin" d="M46 168 C36 164 36 128 50 118 C62 110 104 106 152 102 C192 70 228 52 292 50 L372 50 C428 52 462 74 500 98 L572 108 C600 114 608 136 604 164 L544 168 A44 44 0 0 0 456 168 L194 168 A44 44 0 0 0 106 168 Z" />
  <path className="glass" d="M176 100 C206 76 236 65 290 64 L290 102 Z M304 64 L370 64 C412 66 438 80 468 102 L304 102 Z" />
  <path className="lamp" d="M50 124 C64 122 76 124 84 130 L48 136 Z M604 128 L578 124 L580 134 L605 138 Z" />
  <circle className="tyre" cx="150" cy="170" r="34" /><circle className="hub" cx="150" cy="170" r="17" /><circle className="tyre" cx="500" cy="170" r="34" /><circle className="hub" cx="500" cy="170" r="17" />
</svg>
export const CarTile = () => <span className="tile"><CarArt /></span>
export const Stars = ({ value, count }: { value: number | null; count?: number }) => {
  const { t } = useApp()
  return value ? <span className="stars"><Star size={15} fill="currentColor" aria-hidden /> <b>{Number(value).toFixed(1)}</b>{count != null && <span className="muted"> ({count})</span>}</span> : <span className="muted">{t('no_reviews')}</span>
}
const TONE: Record<string, string> = { invited: 'wait', stopped: 'bad', requested: 'wait', accepted: 'warn', awaiting_approval: 'warn', disputed: 'bad', cancelled: 'off', no_show: 'off', closed: 'ok', paid: 'ok', completed: 'ok', approved: 'ok', due: 'warn', waived: 'off', open: 'wait', receiving: 'go', closed_waiting: 'warn', expired: 'off', selected: 'ok', applied: 'wait', reviewing: 'wait', needs_info: 'warn', rejected: 'bad', suspended: 'bad', blocked: 'bad', deleted: 'off', dormant: 'off', reported: 'bad', hidden: 'off', answered: 'ok', active: 'ok', visible: 'ok', received: 'wait', contacted: 'warn', forwarded: 'ok' }
export const Status = ({ s, ns = 'st' }: { s: string; ns?: string }) => { const { t } = useApp(); return <span className={'status ' + (TONE[s] ?? 'go')}>{t(`${ns}.${s}`)}</span> }
export const Photo = ({ id, icon, alt = '', className = '' }: { id?: string | null; icon?: string; alt?: string; className?: string }) =>
  id ? <img className={'photo ' + className} src={fileUrl(id)} alt={alt} loading="lazy" decoding="async" /> : <span className={'photo none ' + className} aria-hidden><CatIcon name={icon} size={26} /></span>

export function Btn({ busy, kind = '', children, ...p }: { busy?: boolean; kind?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} className={`btn ${kind} ${p.className ?? ''}`} disabled={busy || p.disabled} aria-busy={busy || undefined}>{busy && <span className="spinner small" aria-hidden />}{children}</button>
}
export function Load({ q, children, empty }: { q: { data?: any; error?: ApiError; reload: () => void }; children: (d: any) => ReactNode; empty?: ReactNode }) {
  const { t } = useApp()
  if (q.error) return <div className="state" role="alert"><p>{t('err.' + q.error.code)}</p><Btn kind="line" onClick={q.reload}>{t('retry')}</Btn></div>
  if (q.data === undefined) return <div className="skeleton" role="status" aria-label={t('loading')}><i /><i /><i /></div>
  if (empty && Array.isArray(q.data) && !q.data.length) return <div className="state">{empty}</div>
  return <>{children(q.data)}</>
}
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const { t } = useApp()
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal() }, [])
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet-in"><header><h2 id={id}>{title}</h2><button type="button" className="icon" onClick={onClose} aria-label={t('close')}><X size={22} /></button></header>{children}</div>
    </dialog>
  )
}
/** 약관 글. 빈 줄로 나눈 묶음마다 첫 줄이 제목이다 */
export const LegalText = ({ body }: { body: string }) => { return <div className="legal">{body.split('\n\n').map((x) => { const [h, ...p] = x.split('\n'); return <section key={h}><h3>{h}</h3>{p.map((l) => <p key={l}>{l}</p>)}</section> })}</div> }
const langsOf = (service?: 'check') => LANGS.filter((l) => service === 'check' || l !== 'en')
export const Lang = ({ short }: { short?: boolean }) => {
  const { lang, setLang, service } = useApp()
  return <div className="lang" role="group" aria-label="Ngôn ngữ / Language / 언어">{langsOf(service).map((l) => <button type="button" key={l} aria-pressed={lang === l} aria-label={LANG_NAME[l]} onClick={() => setLang(l)}>{short ? l.toUpperCase() : LANG_NAME[l]}</button>)}</div>
}

/** 마이의 언어 설정 한 줄(CHECK) */
export const LangRow = () => <section className="langrow"><b><Globe size={22} strokeWidth={1.9} aria-hidden />{useApp().t('f.lang')}</b><Lang /></section>

/* ── 선언형 폼 ── */
export type F = {
  k: string; label: string; type?: 'text' | 'area' | 'int' | 'money' | 'date' | 'select' | 'check' | 'tags' | 'multi' | 'files' | 'photo' | 'tel' | 'email' | 'password' | 'num'
  opts?: [string | number, string][]; req?: boolean; hint?: string; kind?: string; half?: boolean; min?: string | number; max?: string | number; accept?: string; show?: (v: Row) => boolean; auto?: string; pattern?: string
  /** 입력 칸 대신 그 자리에 보여 줄 내용 */
  view?: (v: Row) => ReactNode
  /** 체크 칸의 약관. 있으면 전체 선택과 보기 버튼이 붙는다 */
  doc?: string
  icon?: ReactNode
}
export function Form({ fields, init = {}, submit, onSubmit, children, foot }: { fields: F[]; init?: Row; submit: string; onSubmit: (v: Row) => Promise<unknown>; children?: (v: Row, set: (k: string, x: any) => void) => ReactNode; foot?: ReactNode }) {
  const { t } = useApp()
  const [v, setV] = useState<Row>(() => Object.fromEntries(fields.map((f) => [f.k, init[f.k] ?? ({ check: false, tags: [], multi: [], files: [] } as Row)[f.type ?? ''] ?? (f.type === 'select' && f.req ? f.opts?.[0]?.[0] : '') ?? ''])))
  const [bad, setBad] = useState<{ msg: string; fields: string[] } | null>(null)
  const [uploading, setUploading] = useState(0)
  const { busy, run } = useAction()
  const id = useId()
  const set = (k: string, x: any) => setV((o) => ({ ...o, [k]: x }))
  const shown = fields.filter((f) => !f.show || f.show(v)), docs = shown.filter((f) => f.doc)
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    setBad(null)
    const out: Row = {}
    for (const f of shown) {
      if (f.view) continue
      const x = v[f.k]
      out[f.k] = ['int', 'money', 'num'].includes(f.type ?? '') ? (x === '' || x == null ? null : Number(x)) : ['date', 'photo'].includes(f.type ?? '') ? x || null : f.type === 'files' ? x.map((y: Row) => y.id) : f.type === 'select' && x === '' ? null : x
      if (f.req && f.type === 'multi' && !x.length) return setBad({ msg: t('err.invalid_input'), fields: [f.k] })
    }
    run(async () => {
      try { await onSubmit(out) } catch (err) {
        if (err instanceof ApiError) setBad({ msg: err.code === 'cancelled' ? '' : t('err.' + err.code), fields: err.fields })
        else throw err
      }
    })
  }
  const pick = async (f: F, files: FileList | null) => {
    if (!files?.length) return
    setUploading((n) => n + 1)
    setBad(null)
    try {
      for (const file of Array.from(files)) {
        const r = await upload(f.kind!, file)
        setV((o) => ({ ...o, [f.k]: f.type === 'photo' ? r.id : [...o[f.k], r].slice(0, Number(f.max ?? 8)) }))
      }
    } catch (e) { setBad({ msg: t('err.' + (e as ApiError).code), fields: [f.k] }) } finally { setUploading((n) => n - 1) }
  }
  const input = (f: F) => {
    const base = { id: id + f.k, required: f.req, 'aria-invalid': bad?.fields.includes(f.k) || undefined, 'aria-describedby': f.hint ? id + f.k + 'h' : undefined }
    const on = (e: React.ChangeEvent<any>) => set(f.k, e.target.value)
    switch (f.type) {
      case 'area': return <textarea {...base} rows={3} value={v[f.k]} onChange={on} />
      case 'select': return <select {...base} value={v[f.k] ?? ''} onChange={(e) => { const o = f.opts!.find((x) => String(x[0]) === e.target.value); set(f.k, o ? o[0] : '') }}>{(!f.req || (v[f.k] ?? '') === '') && <option value="">-</option>}{f.opts!.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
      case 'int': return <input {...base} type="number" inputMode="numeric" step="1" min={f.min ?? 0} max={f.max} value={v[f.k]} onChange={on} />
      case 'num': return <input {...base} type="number" inputMode="decimal" step="any" min={f.min} max={f.max} value={v[f.k]} onChange={on} />
      case 'money': return <input {...base} type="text" inputMode="numeric" value={v[f.k] === '' || v[f.k] == null ? '' : Number(v[f.k]).toLocaleString('vi-VN')} onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 11); set(f.k, d === '' ? '' : Number(d)) }} />
      case 'tags': return <input {...base} type="text" defaultValue={v[f.k].join(', ')} onChange={(e) => set(f.k, e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} />
      case 'multi': return <div className="chips" id={base.id}>{f.opts!.map(([a, b]) => <label key={a} className="chip"><input type="checkbox" checked={v[f.k].includes(a)} onChange={(e) => set(f.k, e.target.checked ? [...v[f.k], a] : v[f.k].filter((x: any) => x !== a))} />{b}</label>)}</div>
      case 'files': case 'photo': {
        const list: Row[] = f.type === 'photo' ? (v[f.k] ? [{ id: v[f.k], mime: 'image/' }] : []) : v[f.k]
        return <div className="files">
          {list.map((x) => <span key={x.id} className="thumb">{x.mime.startsWith('image/') ? <img src={fileUrl(x.id)} alt="" /> : x.mime.startsWith('video/') ? <video src={fileUrl(x.id)} muted playsInline /> : <FileText />}<button type="button" aria-label={t('remove')} onClick={() => set(f.k, f.type === 'photo' ? '' : list.filter((y) => y !== x))}><X size={14} /></button></span>)}
          <label className="pick">{uploading ? <span className="spinner small" /> : <Upload size={20} aria-hidden />}<span>{t('attach')}</span><input id={base.id} type="file" accept={f.accept ?? 'image/*'} multiple={f.type === 'files'} onChange={(e) => { pick(f, e.target.files); e.target.value = '' }} /></label>
        </div>
      }
      default: return <input {...base} type={f.type ?? 'text'} min={f.min} max={f.max} pattern={f.pattern} autoComplete={f.auto ?? 'off'} value={v[f.k] ?? ''} onChange={on} />
    }
  }
  return (
    <form className="form" onSubmit={send}>
      {shown.map((f) => f.view ? <div key={f.k}>{f.view(v)}</div> : f.type === 'check'
        ? f.doc ? f === docs[0] && <Agree key={f.k} docs={docs} v={v} put={(o) => setV((x) => ({ ...x, ...o }))} />
        : <label key={f.k} className="check"><input type="checkbox" checked={v[f.k]} required={f.req} onChange={(e) => set(f.k, e.target.checked)} /><span>{f.label}{f.hint && <small>{f.hint}</small>}</span></label>
        : <div key={f.k} className={'field' + (f.half ? ' half' : '') + (bad?.fields.includes(f.k) ? ' bad' : '')}><label htmlFor={id + f.k}>{f.label}{f.req && <span className="req" aria-hidden> *</span>}</label>{f.icon ? <span className="withicon">{f.icon}{input(f)}</span> : input(f)}{f.hint && <small id={id + f.k + 'h'}>{f.hint}</small>}</div>)}
      {children?.(v, set)}
      {bad?.msg && <p className="error" role="alert">{bad.msg}</p>}
      {foot}
      <Btn type="submit" busy={busy} disabled={!!uploading} className="wide">{submit}</Btn>
    </form>
  )
}

/** 요일별 시작·종료 시각 */
export function Hours({ hours, setHours }: { hours: Row; setHours: (h: Row) => void }) {
  const { t } = useApp()
  return <>{[1, 2, 3, 4, 5, 6, 0].map((x) => <div key={x} className="hour"><label className="check"><input type="checkbox" checked={!!hours[x]} onChange={(e) => { const h = { ...hours }; if (e.target.checked) h[x] = ['08:00', '18:00']; else delete h[x]; setHours(h) }} /><span>{t('day.' + x)}</span></label>{hours[x] ? <><input type="time" required aria-label={t('open')} value={hours[x][0]} onChange={(e) => setHours({ ...hours, [x]: [e.target.value, hours[x][1]] })} /><input type="time" required aria-label={t('close_time')} value={hours[x][1]} onChange={(e) => setHours({ ...hours, [x]: [hours[x][0], e.target.value] })} /></> : <span className="muted">{t('closed_day')}</span>}</div>)}</>
}
export function Files({ list }: { list: Row[] }) {
  if (!list?.length) return null
  return <div className="files">{list.map((x) => x.mime.startsWith('video/') ? <video key={x.id} src={fileUrl(x.id)} controls playsInline preload="metadata" /> : <a key={x.id} className="thumb" href={fileUrl(x.id)} target="_blank" rel="noopener">{x.mime.startsWith('image/') ? <img src={fileUrl(x.id)} alt="" loading="lazy" /> : <FileText aria-label="PDF" />}</a>)}</div>
}

/* ── 로그인·가입: 세 화면이 함께 쓴다 ── */
/** 가입할 때 늘 받는 것: 쓸 언어와 약관 동의. docs면 전체 선택과 약관마다 보기 버튼이 붙는다(CHECK) */
type AgreeDoc = { k: string; label?: ReactNode; req?: boolean; doc?: string }
/** 약관 동의 칸: 전체 동의, 항목마다 [보기]. 활동 서약서는 본문을 펼쳐 보이고 따로 체크한다 */
export function Agree({ docs: every, v, put }: { docs: AgreeDoc[]; v: Row; put: (o: Row) => void }) {
  const { t } = useApp(), [doc, setDoc] = useState(''), docs = every.filter((d) => d.doc !== 'pro_pledge'), pledge = every.find((d) => d.doc === 'pro_pledge'), opt = docs.some((d) => !d.req)
  return <>{docs.length > 0 && <div className="agree" role="group" aria-label={t('consent.h')}><h3>{t('consent.h')}</h3>
    {docs.length > 1 && <label className="check all"><input type="checkbox" checked={docs.every((d) => v[d.k])} onChange={(e) => put(Object.fromEntries(docs.map((d) => [d.k, e.target.checked])))} /><span><b>{t('consent.all')}</b>{opt && <> <small>{t('consent.all_d')}</small></>}</span></label>}
    {docs.map((d) => <div key={d.k}><label className="check"><input type="checkbox" checked={!!v[d.k]} required={d.req} onChange={(e) => put({ [d.k]: e.target.checked })} /><span><b className={d.req ? 'must' : ''}>{t(d.req ? 'consent.req' : 'consent.opt')}</b> {d.label}</span></label><button type="button" className="see" aria-label={`${t('legal.' + d.doc)} ${t('consent.see')}`} onClick={() => setDoc(d.doc!)}><ChevronRight size={22} aria-hidden /></button></div>)}
    {opt && <p>{t('consent.opt_note')}</p>}
    {doc && <Sheet title={t('legal.' + doc)} onClose={() => setDoc('')}><LegalText body={t(`ck.legal_${doc}_body`)} /><Btn className="wide" onClick={() => setDoc('')}>{t('close')}</Btn></Sheet>}</div>}
    {pledge && docs.length > 0 && <div className="plhead"><h3>{t('consent.pledge_h')}</h3><p>{t('consent.pledge_d')}</p></div>}
    {pledge && <div className="agree pledge" role="group" aria-label={t('legal.pro_pledge')}><div className="pltext" tabIndex={0} role="region" aria-label={t('legal.pro_pledge')}><LegalText body={t('ck.legal_pro_pledge_body')} /></div>
      <div><label className="check"><input type="checkbox" checked={!!v[pledge.k]} required onChange={(e) => put({ [pledge.k]: e.target.checked })} /><span><b className="must">{t('consent.req')}</b> {pledge.label}</span></label></div></div>}</>
}
/** docs는 CHECK의 약관 동의 칸을 쓴다는 뜻이고, 'pro'면 전문가용 글을 보인다 */
export const joinFields = (t: (k: string) => string, docs: boolean | 'pro' = false): F[] => { const nameOf = (k: string) => (docs === 'pro' && k !== 'marketing' ? 'pro_' : '') + k; return [{ k: 'lang', label: t('f.lang'), type: 'select', req: true, opts: langsOf(docs ? 'check' : undefined).map((l): [string, string] => [l, LANG_NAME[l]]), icon: docs && <Globe size={22} aria-hidden /> }, ...(['terms', 'privacy', 'marketing'] as const).map((k): F => ({ k, type: 'check', req: k !== 'marketing', label: t((docs ? 'consent.s_' : 'consent.') + nameOf(k)), doc: docs ? nameOf(k) : undefined })), ...(docs === 'pro' ? [{ k: 'pledge', type: 'check', req: true, label: t('consent.s_pro_pledge'), doc: 'pro_pledge' } as F] : [])] }
export function Login({ done, emailOnly, legal }: { done?: () => void; emailOnly?: boolean; legal?: string }) {
  const { t, lang, boot, refresh } = useApp()
  const [step, setStep] = useState<Row>({ s: emailOnly ? 'email' : 'phone' })
  const finish = async () => { await refresh(); done?.() }
  const country = boot.countries[0].code
  if (step.s === 'email') return <>
    <Form key="e" submit={t('login')} fields={[{ k: 'email', label: t('f.email'), type: 'email', req: true, auto: 'username' }, { k: 'password', label: t('f.password'), type: 'password', req: true, auto: 'current-password' }]} onSubmit={async (v) => { await api('POST', '/auth/login', v); await finish() }} />
    {!emailOnly && <button type="button" className="link" onClick={() => setStep({ s: 'phone' })}>{t('login.use_phone')}</button>}
    {emailOnly && boot.mail && <button type="button" className="link" onClick={() => setStep({ s: 'forgot' })}>{t('reset.link')}</button>}
  </>
  const back = <button type="button" className="link" onClick={() => setStep({ s: 'email' })}>{t('reset.back')}</button>
  if (step.s === 'forgot') return <><h2>{t('reset.title')}</h2><p className="lead">{t('reset.lead')}</p>
    <Form key="f" submit={t('login.send_code')} fields={[{ k: 'email', label: t('f.email'), type: 'email', req: true, auto: 'username' }]} onSubmit={async (v) => { await api('POST', '/auth/password/forgot', { ...v, lang }); setStep({ s: 'reset', email: v.email }) }} />{back}</>
  if (step.s === 'reset') return <><h2>{t('reset.title')}</h2><p className="note">{t('reset.sent', { email: step.email })}</p>
    <Form key="r" submit={t('reset.do')} fields={[{ k: 'code', label: t('reset.code'), type: 'tel', req: true, auto: 'one-time-code' }, { k: 'password', label: t('reset.new'), type: 'password', req: true, auto: 'new-password', hint: t(location.pathname.startsWith('/admin') ? 'setup.pw_hint' : 'password_hint') }]} onSubmit={async (v) => { await api('POST', '/auth/password/reset', { ...v, code: v.code.trim(), email: step.email }); await finish() }} />
    <button type="button" className="link" onClick={() => setStep({ s: 'forgot' })}>{t('reset.again')}</button>{back}</>
  if (step.s === 'phone') return <>
    {!boot.otp && <p className="note warn">{t('err.otp_unavailable')}</p>}
    <Form key="p" submit={t('login.send_code')} fields={[{ k: 'phone', label: t('f.phone'), type: 'tel', req: true, auto: 'tel', hint: t('login.phone_hint') }]} onSubmit={async (v) => { const r = await api('POST', '/auth/otp/request', { ...v, country, lang }); setStep({ s: 'code', phone: v.phone, dev: r.devCode }) }} />
    <button type="button" className="link" onClick={() => setStep({ s: 'email' })}>{t('login.use_email')}</button>
  </>
  if (step.s === 'code') return <>
    {step.dev && <p className="note warn">{t('login.dev_code', { code: step.dev })}</p>}
    <Form key="c" submit={t('login.verify')} fields={[{ k: 'code', label: t('login.code', { phone: step.phone }), req: true, auto: 'one-time-code', type: 'tel' }]} onSubmit={async (v) => { const r = await api('POST', '/auth/otp/verify', { phone: step.phone, country, code: v.code.trim() }); if (r.signupTicket) setStep({ s: 'signup', ticket: r.signupTicket }); else await finish() }} />
    <button type="button" className="link" onClick={() => setStep({ s: 'phone' })}>{t('login.change_phone')}</button>
  </>
  return <Form key="s" submit={t('signup')} init={{ lang }} fields={[{ k: 'name', label: t('f.name'), req: true, auto: 'name' }, ...joinFields(t)]}
    foot={legal && <a className="link" href={legal} target="_blank" rel="noopener">{t('consent.read')}</a>}
    onSubmit={async (v) => { await api('POST', '/auth/signup', { ...v, ticket: step.ticket, country, source: sessionStorage.getItem('source') || undefined }); await finish() }} />
}
export const Timeline = ({ events, tz, ns = 'st' }: { events: Row[]; tz?: string; ns?: string }) => {
  const { t, date } = useApp()
  return <ol className="events">{events.map((e, i) => <li key={i}><time>{date(e.at, { time: true, tz })}</time><b>{t(`${ns}.${e.to_status}`)}</b><span className="muted">{e.actor ?? t('actor.' + e.actor_role)}{e.note && ` (${t('note.' + e.note) === 'note.' + e.note ? e.note : t('note.' + e.note)})`}</span></li>)}</ol>
}
export function Notifications({ items }: { items: Row[] }) {
  const { t, date, lang } = useApp()
  return <>{items.map((n) => <span key={n.id} className={'notice' + (n.read_at ? '' : ' new')}><b>{t('nt.' + n.type, { ...n.params, service: n.params['service_' + lang] })}</b><time className="muted">{date(n.created_at, { time: true })}</time></span>)}</>
}
