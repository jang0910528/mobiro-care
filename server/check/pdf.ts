import { LOCALE, nameIn, say, type Lang } from '../../shared/lang.ts'
import { Worker } from 'node:worker_threads'
import ko from '../../shared/i18n/ko.json' with { type: 'json' }
import vi from '../../shared/i18n/vi.json' with { type: 'json' }
import en from '../../shared/i18n/en.json' with { type: 'json' }
import { bookedCar, carTitle, CHECK_TZ } from '../../shared/check.ts'
import { costOf, digest, SHARES, type ReportItem } from '../../shared/inspection.ts'
import { paintOf } from '../../shared/paint.ts'
import { toBuy, todoText } from '../../shared/tobuy.ts'
import { cfg, fail, q, type Row } from '../core.ts'
import { ensure } from '../files.ts'

type Words = (key: string, params?: Row) => string
/** 화면과 같은 문구. 관리자가 고친 문구도 따른다 */
export async function wordsFor(lang: Lang): Promise<Words> {
  const base: Record<string, string> = { ko, vi, en: { ...vi, ...en } }[lang]
  const over = new Map((await q(`SELECT key,value FROM translations WHERE lang=$1 AND (starts_with(key,'cr.') OR starts_with(key,'fuel.'))`, [lang])).map((r) => [r.key, r.value as string]))
  return (key, params = {}) => (over.get(key) ?? base[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''))
}

export type Block =
  | { kind: 'title' | 'head' | 'text' | 'muted' | 'strong'; text: string }
  | { kind: 'grade'; text: string; side: string; sub: string }
  | { kind: 'item'; text: string; side: string; sub: string; answer: string }
  | { kind: 'bar'; parts: { answer: string; n: number; name: string }[] }
  | { kind: 'coat'; text: string; rows: { name: string; low: number; high: number; own: boolean }[] }
  | { kind: 'row'; text: string; side: string }
  | { kind: 'table'; text: string; rows: { name: string; side: string; answer: string }[] }
  | { kind: 'photos'; ids: string[]; labels?: string[] }
  | { kind: 'sign'; text: string; sub: string; path: string }
const vnd = (n: number) => n.toLocaleString('vi-VN') + ' ₫'
const range = ([a, b]: [number, number]) => (a === b ? vnd(a) : `${a.toLocaleString('vi-VN')} ~ ${vnd(b)}`)

/** 문서에 적을 내용과 순서. 그리는 일은 하지 않는다 */
export function outline(d: Row, lang: Lang, t: Words): Block[] {
  const r = d.report, c = r.content, v = c.inspected_vehicle, g = c.result.grade as string | null, x = digest(c.sections), out: Block[] = []
  const add = (...b: Block[]) => { out.push(...b) }
  const day = (at: string | Date, time = false) => new Intl.DateTimeFormat(LOCALE[lang], { timeZone: CHECK_TZ, year: 'numeric', month: '2-digit', day: '2-digit', ...(time ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}) }).format(new Date(at))
  const other = c.lang !== lang, tr = other && d.translation?.lang === lang ? d.translation.texts : null
  /** 다른 언어로 쓴 글: 번역이 있으면 번역 뒤에 원문을 함께 적는다 */
  const said = (text: string, translated?: string) => !other || !text ? text : translated ? `${translated} ${t('cr.auto')}\n${t('cr.original')} ${text}` : `${text} ${t(`cr.wrote_${c.lang}`)}`
  const name = (i: Row) => nameIn(i as ReportItem, lang)
  const item = (i: ReportItem): Block[] => {
    const cost = costOf(i), p = i.answer === 'caution' || i.answer === 'defect' ? paintOf(i) : null
    return [{ kind: 'item', text: name(i), side: t(`cr.a_${i.answer}`), answer: i.answer, sub: [i.phrases.map((p) => say(p, lang)).join(', '), i.spots?.length ? t('cr.spots', { v: i.spots.map((p) => t(`sr.p_${p}`)).join(', ') }) : '', i.measure ? t('cr.measure', { v: i.measure }) : '', said(i.note, tr?.notes?.[i.code]), i.recheck ? t('cr.recheck') : '', cost ? t('cr.cost_one', { v: range(cost) }) : ''].filter(Boolean).join('\n') },
      ...(p ? [{ kind: 'coat' as const, text: t(p.others ? 'sr.coat' : 'sr.coat_one'), rows: [{ name: t(i.spots?.length === 1 ? `sr.p_${i.spots[0]}` : 'sr.here'), low: p.own[0], high: p.own[1], own: true }, ...(p.others ? [{ name: t('sr.others'), low: p.others[0], high: p.others[1], own: false }] : [])] }] : []), ...(i.photos.length ? [{ kind: 'photos' as const, ids: i.photos }] : [])]
  }
  add({ kind: 'title', text: `${carTitle(v)} ${v.year}` }, { kind: 'text', text: [c.odometer != null && `${c.odometer.toLocaleString('vi-VN')} km`, t('fuel.' + v.fuel), t('cr.inspected', { at: day(c.inspected_at) })].filter(Boolean).join(', ') })
  if (r.private.plate || r.private.vin) add({ kind: 'text', text: [r.private.plate, r.private.vin].filter(Boolean).join(', ') })
  if (c.vehicle.mileage != null && c.odometer != null && c.vehicle.mileage !== c.odometer) add({ kind: 'strong', text: t('cr.km_differs', { a: c.vehicle.mileage.toLocaleString('vi-VN'), b: c.odometer.toLocaleString('vi-VN') }) })
  const booked = bookedCar(c.vehicle, v, (f) => t('fuel.' + f))
  if (booked) add({ kind: 'strong', text: t('cr.car_differs', { v: booked }) })
  add({ kind: 'grade', text: g ?? '?', side: t(g ? `cr.g_${g.toLowerCase()}` : 'cr.g_hold'), sub: [g ? t('cr.score', { n: c.result.score.toLocaleString('vi-VN') }) : t('cr.hold_why', { n: c.result.counts.unknown }), ...c.result.caps.map((k: string) => t(`cr.cap_${k}`, { g: g ?? '' }))].join('\n') })
  add({ kind: 'bar', parts: SHARES.map((k) => ({ answer: k, n: c.result.counts[k], name: `${t(`cr.a_${k}`)} ${c.result.counts[k]}` })) })
  if (r.reason) add({ kind: 'strong', text: t('cr.edition_why', { n: r.edition }) }, { kind: 'text', text: said(r.reason, tr?.reason) })
  add({ kind: 'head', text: t('cr.cost') }, { kind: 'strong', text: x.cost ? range(x.cost) : t('cr.cost_none') })
  if (x.unpriced) add({ kind: 'text', text: t('cr.cost_missing', { n: x.unpriced }) })
  add({ kind: 'muted', text: t('cr.cost_note') }, { kind: 'head', text: t('cr.traces') })
  for (const k of ['frame', 'flood'] as const) { const s = x.traces[k]; if (s) add({ kind: 'row', text: t(`cr.trace_${k}`), side: [s.found ? t('cr.trace_found', { n: s.found }) : t('cr.trace_none'), s.miss ? t('cr.trace_miss', { n: s.miss }) : ''].filter(Boolean).join(' ') }) }
  add({ kind: 'muted', text: t('cr.trace_note') }, { kind: 'head', text: t('cr.issues') }, ...(x.issues.length ? x.issues.flatMap(item) : [{ kind: 'text' as const, text: t('cr.issues_none') }]))
  if (x.unknown.length) add({ kind: 'head', text: t('cr.unknown', { n: x.unknown.length }) }, ...x.unknown.flatMap(item))
  add({ kind: 'head', text: t('cr.opinion') }, { kind: 'text', text: said(c.summary, tr?.summary) }, { kind: 'head', text: t('cr.tobuy') })
  const buy = toBuy(c.sections)
  for (const k of buy.list) add({ kind: 'item', text: todoText(k, lang, t), side: t(`cr.act_${k.act}`), answer: k.act === 'replace' || k.act === 'repair' ? 'caution' : 'ask', sub: (other && tr?.notes?.[k.items[0]!.code]) || k.items[0]!.note })
  if (!buy.list.length) add({ kind: 'text', text: t('cr.tobuy_none') })
  if (buy.rest) add({ kind: 'muted', text: t('cr.tobuy_rest', { n: buy.rest }) })
  if (c.base_photos.length) add({ kind: 'head', text: t('cr.photos') }, { kind: 'photos', ids: c.base_photos.map((p: Row) => p.file), labels: c.base_photos.map((p: Row) => t(p.item === 'engine' && v.fuel === 'ev' ? 'cr.p_frunk' : `cr.p_${p.item}`)) })
  if (c.skipped?.length) add({ kind: 'text', text: t('cr.skipped', { v: c.skipped.map((s: Row) => `${t(`cr.p_${s.item}`)} (${t(`ci.skip_${s.reason}`)})`).join(', ') }) })
  add({ kind: 'head', text: t('cr.all', { n: x.all.length }) })
  for (const s of c.sections) add({ kind: 'table', text: name(s), rows: s.items.map((i: Row) => ({ name: name(i), side: t(`cr.a_${i.answer}`), answer: i.answer })) })
  add({ kind: 'head', text: t('cr.limits') }, { kind: 'text', text: t('cr.limits_d') })
  if (tr) add({ kind: 'text', text: t('cr.auto_note') })
  if (!c.checklist.reviewed) add({ kind: 'text', text: t('cr.unreviewed') })
  add({ kind: 'head', text: t('cr.signature') }, { kind: 'sign', path: r.signature, text: `${r.signed_name}, ${day(r.at, true)}`, sub: `${t('cr.signed')}\n${t('cr.report_v', { n: r.edition })}, ${t('cr.checklist_v', { n: c.checklist.version })}` })
  return out
}

let running = 0
/** 글꼴을 읽고 그리는 일이 길어 다른 요청을 막지 않게 따로 돌린다 */
export async function reportPdf(d: Row, lang: Lang, code: string): Promise<Buffer> {
  if (running >= 3) fail(429, 'too_many_requests')
  running++
  try {
    const blocks = outline(d, lang, await wordsFor(lang)), ids = blocks.flatMap((b) => (b.kind === 'photos' ? b.ids : []))
    const files = Object.fromEntries((await q('SELECT id,path FROM files WHERE id=ANY($1)', [ids])).map((f) => [f.id, f.path as string]))
    if (cfg.filesInDb) for (const p of Object.values<string>(files)) await ensure(p)
    return await new Promise<Buffer>((ok, no) => {
      const w = new Worker(new URL('./pdf-draw.ts', import.meta.url), { workerData: { blocks, files, code, uploads: cfg.uploads }, resourceLimits: { maxOldGenerationSizeMb: 512 } })
      const late = setTimeout(() => { w.terminate(); no(new Error('pdf timeout')) }, 60_000)
      w.once('message', (b: Uint8Array) => { clearTimeout(late); ok(Buffer.from(b)) }).once('error', (e) => { clearTimeout(late); no(e) }).once('exit', () => { clearTimeout(late); no(new Error('pdf worker stopped')) })
    })
  } finally { running-- }
}
