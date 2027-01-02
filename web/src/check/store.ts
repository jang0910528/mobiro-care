// 현장 검수의 휴대전화 저장과 전송. 화면은 여기의 값을 보여 주고, 연결되면 아직 보내지 않은 것만 보낸다.
// 고객과 판매자의 이름과 전화번호는 저장하지 않는다.
import type { Lang } from '../../../shared/lang.ts'
import { dropDraft } from './draft.ts'
import { GUIDE, itemsFor, PHOTOS_PER_ITEM, PHOTOS_PER_JOB, PHOTO_SIZE, problems, shotsFor, type AnswerRow, type Checklist, type Item } from '../../../shared/inspection.ts'
import { api, ApiError, newKey, type Row } from '../lib.tsx'

export type Entry = AnswerRow & { rev: number }
export type Shot = { id: string; item: string; file?: string; sent: boolean; gone?: boolean; bad?: boolean }
export type Info = { model_id: number | null; year: number | null; fuel: string | null; color?: string | null; gear?: string | null; odometer: number | null; plate: string; vin: string; summary: string; lang: Lang; rev: number; skips?: Record<string, string> }
export type Job = {
  id: string; user: string; version: number; content: Checklist; booking: Row; models: Row[]; edition: number; /** 찍어야 하는 사진의 묶음. 없으면 8방향이 생기기 전에 시작한 검수다 */ guide?: number; readyAt: string; ai?: boolean
  started: string | null; startSent: boolean; finish: boolean; reportDue: string | null; revising: boolean
  info: Info; infoSent: number; answers: Record<string, Entry>; sent: Record<string, number>; shots: Shot[]
}
/** other_device: 다른 기기로 넘어감, other_tab: 같은 기기의 다른 창, closed: 더는 고칠 수 없는 예약 */
export type Block = '' | 'other_device' | 'other_tab' | 'closed'
export type Net = 'idle' | 'sending' | 'offline' | 'login' | 'error'
export type View = { job: Job | null; block: Block; net: Net; full: boolean; error: string; /** 지금 보내는 사진 */ now?: string }

/* ── IndexedDB ── */
let db: Promise<IDBDatabase> | undefined
const open = () => db ??= new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('check-field', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('jobs', { keyPath: 'id' }); r.result.createObjectStore('shots') }
  r.onsuccess = () => { r.result.onclose = () => { db = undefined }; ok(r.result) }
  r.onerror = () => { db = undefined; no(r.error) }
})
/** 디스크에 다 쓴 뒤에 끝난다 */
async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const d = await open()
  return new Promise<T>((ok, no) => {
    const tx = d.transaction(stores, mode)
    const r = fn(tx)
    tx.oncomplete = () => ok(r ? r.result : undefined as T)
    tx.onerror = tx.onabort = () => no(tx.error ?? new Error('storage'))
  })
}
const allJobs = () => run<Job[]>(['jobs'], 'readonly', (tx) => tx.objectStore('jobs').getAll())
type Blobbed = { type: string; data: ArrayBuffer }
const readShot = (id: string) => run<Blobbed | undefined>(['shots'], 'readonly', (tx) => tx.objectStore('shots').get(id))

export const device = (): string => {
  const has = localStorage.getItem('check-device')
  if (has) return has
  const id = newKey()
  localStorage.setItem('check-device', id)
  return id
}
/** 지운 사진은 응답만 잃고 서버에 도착했을 수 있으므로 늘 지우라고 보낸다 */
const waiting = (s: Shot) => s.gone || (!s.sent && !s.bad)
const dirty = (j: Job) => Object.entries(j.answers).filter(([k, a]) => a.rev > (j.sent[k] ?? 0))
/** 아직 서버에 없는 변경의 수 */
export const pendingOf = (j: Job): number => !j.started ? 0 : (j.startSent ? 0 : 1) + (j.info.rev > j.infoSent ? 1 : 0) + dirty(j).length + j.shots.filter((s) => waiting(s)).length + (j.finish ? 1 : 0)
const newest = (j: Job) => Math.max(j.info.rev, ...Object.values(j.answers).map((a) => a.rev), 0)
export const fuelOf = (j: Job): string | null => j.models.find((m) => m.id === j.info.model_id)?.ev ? 'ev' : j.info.fuel
export const shotsOf = (j: Job, item: string) => j.shots.filter((s) => s.item === item && !s.gone)
/** 서버가 받지 않은 사진. 다시 찍어야 하므로 찍은 것으로 세지 않는다 */
export const badOf = (j: Job): number => j.shots.filter((s) => s.bad && !s.gone).length
const good = (j: Job, item: string) => shotsOf(j, item).filter((s) => !s.bad)
/** 끝내거나 발행하기 전에 남은 것 */
export function lackOf(j: Job) {
  const items = itemsFor(j.content, fuelOf(j))
  const byItem = new Map<string, string[]>()
  for (const i of items) { const p = problems(i, j.answers[i.code], good(j, i.code).length); if (p.length) byItem.set(i.code, p) }
  const base = shotsFor(j.guide).filter((b) => !good(j, 'base:' + b).length && !j.info.skips?.[b])
  const unanswered = [...byItem.values()].filter((p) => p.includes('unanswered')).length
  // 차량 확인에서 꼭 적어야 하는 것: 연식, 연료, 주행거리
  const car = [j.info.year, fuelOf(j), j.info.odometer].filter((x) => x == null).length
  return { items, byItem, base, unanswered, car, summary: j.info.summary.trim().length < 10, onsite: unanswered + base.length + car, all: byItem.size + base.length + car + (j.info.summary.trim().length < 10 ? 1 : 0) }
}

/** 사진을 연다. createImageBitmap이 읽지 못하는 형식(아이폰의 HEIC 등)도 브라우저가 그림으로 보일 수 있으면 쓴다 */
async function read(file: Blob): Promise<{ src: CanvasImageSource; width: number; height: number; done: () => void }> {
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
  if (b) return { src: b, width: b.width, height: b.height, done: () => b.close() }
  const u = URL.createObjectURL(file), i = new Image()
  i.src = u
  try { await i.decode() } catch { URL.revokeObjectURL(u); throw new ApiError('invalid_file') }
  return { src: i, width: i.naturalWidth, height: i.naturalHeight, done: () => URL.revokeObjectURL(u) }
}
/** 긴 쪽을 2048로 줄인다. 서버가 한 번 더 줄여 저장하므로 여기서는 화질을 높게 남긴다 */
async function shrink(file: Blob): Promise<Blob> {
  const img = await read(file)
  const k = Math.min(1, PHOTO_SIZE / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img.src, 0, 0, c.width, c.height)
  img.done()
  return new Promise((ok, no) => c.toBlob((b) => b ? ok(b) : no(new ApiError('invalid_file')), 'image/jpeg', 0.9))
}

export class Field {
  view: View = { job: null, block: '', net: 'idle', full: false, error: '' }
  private subs = new Set<() => void>()
  private urls = new Map<string, string>()
  private saving: Promise<void> | null = null
  private again = false
  private flying: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private base: string
  /** 휴대전화에 저장한 내용을 읽을 때까지 */
  loaded: Promise<void>
  id: string
  user: string
  constructor(id: string, user: string) {
    this.id = id
    this.user = user
    this.base = `/check/pro/bookings/${id}/inspection`
    this.loaded = this.start()
  }
  private async start() {
    // 같은 휴대전화의 두 창이 서로 덮어쓰지 않게 한 창만 쓴다
    if (navigator.locks) await new Promise<void>((ok) => { navigator.locks.request('check-job-' + this.id, { ifAvailable: true }, (l) => { ok(); if (!l) { this.set({ block: 'other_tab' }); return } return new Promise(() => {}) }).catch(() => ok()) })
    if (this.view.block) return
    const j = await run<Job | undefined>(['jobs'], 'readonly', (tx) => tx.objectStore('jobs').get(this.id)).catch(() => undefined)
    if (j && j.user === this.user) this.set({ job: j })
  }
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  snapshot = () => this.view
  private set(v: Partial<View>) { this.view = { ...this.view, ...v }; this.subs.forEach((f) => f()) }

  /** 바꾸는 즉시 화면에 보이고 휴대전화에 저장한다. 저장이 밀리면 마지막 값만 쓴다 */
  private put(patch: Partial<Job>) {
    if (this.view.job) this.set({ job: { ...this.view.job, ...patch } })
    return this.save()
  }
  private save(): Promise<void> {
    if (this.saving) { this.again = true; return this.saving }
    if (!this.view.job) return Promise.resolve()
    return this.saving = (async () => {
      do {
        this.again = false
        const j = this.view.job
        if (j) await run(['jobs'], 'readwrite', (tx) => tx.objectStore('jobs').put(j)).then(() => { if (this.view.full) this.set({ full: false }) }, () => this.set({ full: true }))
      } while (this.again)
      this.saving = null
    })()
  }
  private edit(patch: Partial<Job>) { this.put(patch); if (this.view.job?.started) this.later(700) }
  private rev = () => Math.max(Date.now(), newest(this.view.job!) + 1)
  answer(item: Item, patch: Partial<AnswerRow>) {
    const j = this.view.job!, old = j.answers[item.code] ?? { answer: null, phrases: [], note: '', cost_min: null, cost_max: null }
    this.edit({ answers: { ...j.answers, [item.code]: { ...old, ...patch, rev: this.rev() } } })
  }
  /** 남은 일반 항목만 정상으로 채운다 */
  restOk(items: Item[]) {
    const j = this.view.job!, rev = this.rev(), add = items.filter((i) => i.weight === 'normal' && !j.answers[i.code]?.answer)
    this.edit({ answers: { ...j.answers, ...Object.fromEntries(add.map((i) => [i.code, { answer: 'ok', phrases: [], note: '', cost_min: null, cost_max: null, rev }])) } })
  }
  info(patch: Partial<Info>) { const j = this.view.job!; this.edit({ info: { ...j.info, ...patch, rev: this.rev() } }) }
  begin(lang: Lang) { const j = this.view.job!; this.edit({ started: new Date().toISOString(), info: { ...j.info, lang, rev: this.rev() } }) }
  finish() { this.edit({ finish: true }) }

  /** 찍지 못한 이유. 빈 값이면 지운다 */
  skip(shot: string, reason: string) { const { [shot]: _, ...rest } = this.view.job!.info.skips ?? {}; this.info({ skips: reason ? { ...rest, [shot]: reason } : rest }) }
  /** instead: 다시 찍은 사진이 대신할 것. 새 사진을 저장한 뒤에 지운다 */
  async shoot(item: string, file: Blob, instead?: string) {
    const small = await shrink(file), data = await small.arrayBuffer(), id = crypto.randomUUID()
    const j = this.view.job!, out = instead ? 1 : 0
    if (shotsOf(j, item).length - out >= PHOTOS_PER_ITEM || j.shots.filter((s) => !s.gone).length - out >= PHOTOS_PER_JOB) throw new ApiError('too_many_photos')
    // 사진을 먼저 저장한다. 저장하지 못하면 목록에도 넣지 않고 바로 알린다
    await run(['shots'], 'readwrite', (tx) => { tx.objectStore('shots').put({ type: small.type, data }, id) }).catch(() => { this.set({ full: true }); throw new ApiError('storage_full') })
    this.edit({ shots: [...this.view.job!.shots, { id, item, sent: false }] })
    if (instead) await this.drop(instead)
  }
  /** 보내지 못한 사진을 바로 다시 보낸다 */
  resend(id: string) { this.edit({ shots: this.view.job!.shots.map((s) => (s.id === id ? { ...s, bad: false } : s)) }); this.later(0) }
  async drop(id: string) {
    const j = this.view.job!, s = j.shots.find((x) => x.id === id)
    if (!s) return
    if (!j.startSent) {
      this.edit({ shots: j.shots.filter((x) => x.id !== id) })
      return void run(['shots'], 'readwrite', (tx) => { tx.objectStore('shots').delete(id) }).catch(() => {})
    }
    // 이미 보냈거나 보내는 중일 수도 있으므로 지운 표시를 남기고 전송이 정리하게 한다
    this.edit({ shots: j.shots.map((x) => (x.id === id ? { ...x, gone: true } : x)) })
  }
  async url(s: Shot): Promise<string> {
    const has = this.urls.get(s.id)
    if (has) return has
    const b = await readShot(s.id).catch(() => undefined)
    if (!b) return s.file ? `/api/files/${s.file}` : ''
    const u = URL.createObjectURL(new Blob([b.data], { type: b.type }))
    this.urls.set(s.id, u)
    return u
  }

  /** 서버의 내용을 받아 합친다. 항목마다 더 나중에 쓴 답을 남긴다 */
  async pull(wait = 0): Promise<void> {
    await this.loaded
    // 전송과 겹치면 방금 보낸 사진을 지워진 것으로 볼 수 있어 차례로 한다
    while (this.flying) await this.flying
    const p = this.merge(wait)
    this.flying = p.catch(() => {}).finally(() => { this.flying = null })
    return p
  }
  private async merge(wait = 0) {
    if (this.view.block === 'other_tab') return
    const got = await Promise.all([api('GET', this.base), this.view.job?.models.length ? null : api('GET', '/check/catalog')]).catch((e) => {
      // 시작하기 전에 취소됐거나 담당이 바뀐 예약
      if (this.view.job && e instanceof ApiError && ['invalid_transition', 'not_found'].includes(e.code)) return null
      throw e
    })
    if (!got) return this.close()
    const [p, cat] = got, old = this.view.job, i = p.inspection, st = p.booking.status
    const models = old?.models.length ? old.models : (cat?.models ?? []).map(({ id, make, model, ev }: Row) => ({ id, make, model, ev }))
    const v = i?.vehicle ?? p.booking.vehicle
    const mine: Info = i ? { model_id: v.model_id, year: v.year, fuel: v.fuel, color: v.color ?? null, gear: v.gear ?? null, odometer: i.odometer, plate: i.plate, vin: i.vin, summary: i.summary, lang: i.lang, rev: i.rev, skips: i.skips } : { model_id: v.model_id, year: v.year, fuel: v.fuel, color: null, gear: null, odometer: null, plate: '', vin: '', summary: '', lang: 'vi', rev: 0, skips: {} }
    const answers = { ...old?.answers }, sent: Record<string, number> = {}
    for (const { item, rev, ...a } of p.answers) { sent[item] = rev; if (rev >= (answers[item]?.rev ?? 0)) answers[item] = { ...a, rev } }
    const there = new Map<string, Row>(p.photos.map((x: Row) => [x.id, x]))
    // 이 기기에만 있는 것은 아직 보내지 않은 사진이다. 보낸 사진이 서버에 없으면 다른 곳에서 지운 것이다
    const shots = (old?.shots ?? []).filter((s) => there.has(s.id) || !s.sent).map((s) => (there.has(s.id) ? { ...s, sent: true, file: there.get(s.id)!.file_id } : s))
    for (const x of there.values()) if (!shots.some((s) => s.id === x.id)) shots.push({ id: x.id, item: x.item, file: x.file_id, sent: true })
    const editable = ['confirmed', 'inspecting', 'reporting'].includes(st) || (!!i?.revising_at && ['completed', 'disputed'].includes(st))
    const job: Job = {
      id: this.id, user: this.user, booking: p.booking, models, edition: p.edition, ai: p.ai, readyAt: new Date().toISOString(),
      // 통신 없이 시작했으면 그때 쓰던 체크리스트를 유지한다
      ...(old?.started && !i ? { version: old.version, content: old.content } : { version: p.checklist.version, content: p.checklist.content }),
      guide: i?.guide ?? (old?.started ? old.guide : GUIDE),
      started: i?.started_at ?? old?.started ?? null, startSent: !!i, finish: !!old?.finish && (st === 'inspecting' || (!i && st === 'confirmed')), reportDue: i?.report_due ?? null, revising: !!i?.revising_at,
      info: old && old.info.rev > mine.rev ? old.info : mine, infoSent: mine.rev, answers, sent, shots,
    }
    if (!editable && !(old && pendingOf(old))) return this.close()
    this.set({ block: !editable ? 'closed' : i && i.device !== device() ? 'other_device' : '', job, error: '' })
    await this.save()
    this.later(wait)
  }
  /** 더는 고칠 수 없는 예약. 보내지 못한 것이 있으면 알려 준 뒤 지우게 한다 */
  private async close() {
    if (!(this.view.job && pendingOf(this.view.job))) await this.forget()
    this.set({ block: 'closed' })
  }
  async takeOver() { await api('POST', this.base + '/take-over', { device: device() }); this.set({ block: '' }); await this.pull() }
  async revise() { await api('POST', this.base + '/revise', { device: device() }); await this.pull() }
  async publish(x: { name: string; signature: string; agree: true; reason: string; draft_read?: boolean }) {
    await this.sync()
    if (pendingOf(this.view.job!)) throw new ApiError('unsent')
    await api('POST', this.base + '/publish', { ...x, device: device() })
    await this.forget()
  }
  /** 고객이 볼 모습은 서버에 있는 내용으로 만들므로 먼저 모두 보낸다 */
  async flush() { await this.sync(); if (pendingOf(this.view.job!)) throw new ApiError('unsent') }
  /** AI 의견 초안. 적은 것을 모두 보낸 뒤에 부탁한다 */
  async draft(): Promise<string> {
    await this.sync()
    if (pendingOf(this.view.job!)) throw new ApiError('unsent')
    return (await api('POST', this.base + '/draft', { device: device() })).draft
  }
  /** 이 검수를 휴대전화에서 지운다 */
  async forget() {
    clearTimeout(this.timer)
    const ids = this.view.job?.shots.map((s) => s.id) ?? []
    this.set({ job: null })
    await this.saving
    for (const u of this.urls.values()) URL.revokeObjectURL(u)
    this.urls.clear()
    await run(['jobs', 'shots'], 'readwrite', (tx) => { tx.objectStore('jobs').delete(this.id); for (const x of ids) tx.objectStore('shots').delete(x) }).catch(() => {})
  }

  later(ms: number) { clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(), ms) }
  sync(): Promise<void> {
    if (this.flying) return this.flying.then(() => this.sync())
    return this.flying = this.send().finally(() => { this.flying = null })
  }
  private async send() {
    await this.loaded
    clearTimeout(this.timer)
    try {
      while (this.view.job && !this.view.block && pendingOf(this.view.job)) {
        this.set({ net: 'sending' })
        await this.step(this.view.job)
      }
      if (this.view.net !== 'idle') this.set({ net: 'idle', error: '' })
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'server_error'
      if (code === 'other_device') return this.set({ block: 'other_device', net: 'idle' })
      if (code === 'invalid_transition' || code === 'not_found') {
        // 상태가 바뀌었으면 서버에서 다시 받아 이어서 하거나 닫는다. 또 거절될 수 있으니 바로 다시 보내지 않는다
        this.set({ net: 'error', error: 'err.' + code })
        return void this.pull(20_000).catch(() => {})
      }
      this.set({ net: code === 'network' ? 'offline' : code === 'login_required' ? 'login' : 'error', error: code === 'network' ? '' : 'err.' + code })
      this.later(20_000)
    }
  }
  /** 남은 것 하나를 보낸다. 보내는 사이에 고친 것은 다음 차례에 다시 보낸다 */
  private async step(j: Job) {
    const d = device()
    if (!j.startSent) {
      await api('POST', this.base + '/start', { device: d, version: j.version, at: j.started, lang: j.info.lang, guide: j.guide ?? 1 })
      return this.put({ startSent: true })
    }
    if (j.info.rev > j.infoSent) {
      await api('PUT', this.base, { ...j.info, device: d })
      return this.put({ infoSent: j.info.rev })
    }
    const some = dirty(j).slice(0, 25)
    if (some.length) {
      await api('PUT', this.base + '/answers', { device: d, answers: some.map(([item, a]) => ({ item, ...a })) })
      return this.put({ sent: { ...this.view.job!.sent, ...Object.fromEntries(some.map(([k, a]) => [k, a.rev])) } })
    }
    const change = (id: string, f: (s: Shot) => Shot | null) => this.put({ shots: this.view.job!.shots.flatMap((s) => (s.id === id ? f(s) ?? [] : [s])) })
    const shot = j.shots.find(waiting)
    if (shot?.gone) {
      await api('DELETE', `${this.base}/photos/${shot.id}?device=${d}`)
      await run(['shots'], 'readwrite', (tx) => { tx.objectStore('shots').delete(shot.id) }).catch(() => {})
      return change(shot.id, () => null)
    }
    if (shot) {
      const b = await readShot(shot.id)
      if (!b) return change(shot.id, (s) => ({ ...s, bad: true }))
      this.set({ now: shot.id })
      const f = new FormData()
      f.append('file', new Blob([b.data], { type: b.type }), 'photo.jpg')
      try { await api('POST', `${this.base}/photos/${shot.id}?item=${encodeURIComponent(shot.item)}&device=${d}`, f) } catch (e) {
        // 받아들일 수 없는 사진 한 장 때문에 나머지 전송이 멈추지 않게 한다
        if (e instanceof ApiError && ['invalid_file', 'file_too_large', 'too_many_photos', 'invalid_input'].includes(e.code)) return change(shot.id, (s) => ({ ...s, bad: true }))
        throw e
      } finally { this.set({ now: undefined }) }
      return change(shot.id, (s) => ({ ...s, sent: true }))
    }
    if (j.finish) {
      await api('POST', this.base + '/finish', { device: d })
      await this.put({ finish: false })
      await this.merge()
    }
  }
}

/* ── 앱 전체 ── */
const fields = new Map<string, Field>()
export const field = (id: string, user: string): Field => {
  const has = fields.get(id)
  if (has?.user === user) return has
  const f = new Field(id, user)
  fields.set(id, f)
  return f
}
export const localJobs = async (user: string): Promise<Job[]> => (await allJobs().catch(() => [])).filter((j) => j.user === user)
/** 화면을 열지 않은 검수의 남은 전송도 이어서 보낸다 */
export async function syncAll(user: string) {
  for (const j of await localJobs(user)) {
    const f = field(j.id, user)
    // 준비만 한 예약은 그사이 취소되지 않았는지 확인한다
    if (!j.started) f.pull().catch(() => {})
    else if (pendingOf(j) || fields.has(j.id)) f.loaded.then(() => f.later(0))
  }
}
export const unsentTotal = async () => (await allJobs().catch(() => [])).reduce((n, j) => n + pendingOf(j), 0)
export async function wipe() {
  await Promise.all([...fields.values()].map((f) => f.forget()))
  await run(['jobs', 'shots'], 'readwrite', (tx) => { tx.objectStore('jobs').clear(); tx.objectStore('shots').clear() }).catch(() => {})
  localStorage.removeItem('check-boot')
  localStorage.removeItem(READY)
}
const READY = 'field-ready', WORKER = '/sw.js'
/** 화면을 저장해 두는 일꾼(서비스 워커)은 현장 준비를 한 전문가에게만 둔다. 다른 사람에게 있으면 옛 화면이 열리거나 화면이 멈출 수 있어 지운다 */
export async function tidyWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  try {
    const ready = !!localStorage.getItem(READY) || (await allJobs().catch(() => [])).length > 0, regs = await navigator.serviceWorker.getRegistrations()
    const ours = (r: ServiceWorkerRegistration) => new URL((r.active ?? r.waiting ?? r.installing)?.scriptURL ?? location.href).pathname
    const now = regs.find((r) => ours(r) === WORKER)
    await Promise.all(regs.filter((r) => !ready && r === now).map((r) => r.unregister()))
    if (!ready) await Promise.all((await caches.keys()).filter((k) => k.startsWith('check-')).map((k) => caches.delete(k)))
    else if (now) await navigator.serviceWorker.register(WORKER)
    else await keepApp()
  } catch { /* 저장 공간을 못 쓰는 브라우저는 그대로 쓴다 */ }
}
/** 통신이 없어도 열리도록 앱 화면을 저장하고, 브라우저가 함부로 지우지 않게 요청한다 */
export async function keepApp(): Promise<boolean> {
  navigator.storage?.persist?.().catch(() => {})
  if (!('serviceWorker' in navigator)) return false
  try {
    localStorage.setItem(READY, '1')
    if (import.meta.env.PROD) await navigator.serviceWorker.register(WORKER)
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error('no worker')), 8000))])
    return await new Promise<boolean>((ok) => {
      const ch = new MessageChannel()
      setTimeout(() => ok(false), 20_000)
      ch.port1.onmessage = (e) => ok(e.data === true)
      reg.active!.postMessage({ keep: '/expert', assets: performance.getEntriesByType('resource').map((r) => new URL(r.name)).filter((u) => u.origin === location.origin && u.pathname.startsWith('/assets/')).map((u) => u.pathname) }, [ch.port2])
    })
  } catch { return false }
}
/** 로그아웃 전에 보내지 않은 검수를 알리고, 휴대전화의 기록을 지운다 */
export async function leaveSafely(t: (k: string, p?: Row) => string) {
  const n = await unsentTotal()
  if (n > 0 && !confirm(t('ci.leave_warn', { n }))) return false
  await wipe()
  dropDraft()
  return true
}
