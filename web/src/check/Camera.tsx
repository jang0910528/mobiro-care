// 현장 사진: 앱 안 카메라, 사진 넣기 팝업, 전체 화면 보기
import { Camera as CameraIcon, Check, ChevronLeft, ChevronRight, Flashlight, FlashlightOff, Images, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../lib.tsx'
import { Sheet } from '../ui.tsx'
import './camera.css'

/** 앱 안 카메라를 쓸 수 없는 창(일부 앱 안 브라우저)이거나 권한을 거부해 휴대폰 카메라를 고른 뒤에는 휴대폰 카메라를 바로 연다 */
let phoneOnly = false
const inApp = () => !phoneOnly && !!navigator.mediaDevices?.getUserMedia
type Add = (files: Iterable<Blob> | null) => Promise<boolean>

/** 파일을 고르는 버튼. 갤러리는 허용을 묻지 않고 휴대폰의 사진 고르기를 연다 */
function Pick({ label, text, cls, phone, many, busy, onPick, icon: I }: { label: string; text: string; cls: string; phone?: boolean; many?: boolean; busy?: boolean; onPick: (x: FileList) => void; icon: typeof Images }) {
  return <label className={cls + ' filepick'}><I size={20} aria-hidden /><span>{text}</span><input type="file" accept="image/*" {...(phone ? { capture: 'environment' as const } : {})} multiple={many} disabled={busy} aria-label={`${label} ${text}`} onChange={(e) => { if (e.target.files?.length) onPick(e.target.files); e.target.value = '' }} /></label>
}

/** 늘 보이는 두 버튼: 직접 촬영(파랑)은 카메라를 바로 열고, 갤러리(흰색)는 여러 장을 고른다 */
export function Take({ label, busy, add, onCamera }: { label: string; busy: boolean; add: Add; onCamera: () => void }) {
  const { t } = useApp()
  return <div className="take">{inApp() ? <button type="button" className="cam" disabled={busy} aria-label={`${label} ${t('ci.camera')}`} onClick={onCamera}>{busy ? <span className="spinner small" /> : <CameraIcon size={20} aria-hidden />}<span>{t('ci.camera')}</span></button>
    : <Pick label={label} text={t('ci.camera')} cls="cam" phone busy={busy} onPick={add} icon={CameraIcon} />}
    <Pick label={label} text={t('ci.gallery')} cls="gal" many busy={busy} onPick={add} icon={Images} /></div>
}

/** 사진 넣기 팝업: 직접 촬영, 갤러리에서 선택, 취소 */
export function AddSheet({ title, one, add, onCamera, onClose }: { title: string; one?: boolean; add: Add; onCamera: () => void; onClose: () => void }) {
  const { t } = useApp(), pick = (x: FileList) => { void add(x); onClose() }
  return <Sheet title={title} onClose={onClose}><div className="addsheet">{inApp() ? <button type="button" className="btn" onClick={() => { onClose(); onCamera() }}><CameraIcon size={20} aria-hidden /><span>{t('ci.camera')}</span></button> : <Pick label={title} text={t('ci.camera')} cls="btn" phone onPick={pick} icon={CameraIcon} />}
    <Pick label={title} text={t('ci.gallery_pick')} cls="btn line" many={!one} onPick={pick} icon={Images} /><button type="button" className="btn ghost" onClick={onClose}>{t('ci.cam_cancel')}</button></div></Sheet>
}

type State = 'opening' | 'live' | 'denied' | 'none'
/** 후면 카메라. 찍고 나서 다시 찍거나 쓰고, 쓰면 바로 저장된다. one이면 한 장을 쓴 뒤 닫고, 아니면 이어서 찍는다 */
export function Camera({ title, one, has, max, busy, add, onClose }: { title: string; one?: boolean; has: number; max: number; busy: boolean; add: Add; onClose: () => void }) {
  const { t } = useApp(), box = useRef<HTMLDialogElement>(null), video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null)
  const [state, setState] = useState<State>('opening'), [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null), [torch, setTorch] = useState<boolean | null>(null), [turn, setTurn] = useState(0), [bad, setBad] = useState(false)
  const taking = useRef(false)
  useEffect(() => { const d = box.current!; if (!d.open) d.showModal() }, [])
  useEffect(() => {
    let live = true
    setState('opening'); setTorch(null)
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } }).then((s) => {
      if (!live) return s.getTracks().forEach((x) => x.stop())
      stream.current = s
      const v = video.current!, track = s.getVideoTracks()[0]
      v.srcObject = s
      v.play().catch(() => {})
      if ((track?.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(false)
    }, (e: DOMException) => { if (live) setState(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied' : 'none') })
    return () => { live = false; stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null }
  }, [turn])
  // 전화를 받거나 다른 앱에 다녀오면 카메라가 꺼져 있을 수 있어 다시 켠다
  useEffect(() => {
    const f = () => { const x = stream.current?.getVideoTracks()[0]; if (document.visibilityState === 'visible' && x && (x.readyState === 'ended' || x.muted)) setTurn((n) => n + 1) }
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [])
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])
  const snap = () => {
    const v = video.current!
    if (taking.current || !v.videoWidth) return
    taking.current = true
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    c.toBlob((blob) => { taking.current = false; setBad(!blob); if (blob) setShot({ blob, url: URL.createObjectURL(blob) }) }, 'image/jpeg', .95)
  }
  const use = async () => {
    const ok = await add([shot!.blob])
    setBad(!ok)
    if (!ok) return
    setShot(null)
    if (one || has + 1 >= max) onClose()
  }
  const light = () => { const x = stream.current?.getVideoTracks()[0], on = !torch; x?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).then(() => setTorch(on), () => setTorch(null)) }
  const files = async (x: FileList) => { if (await add(x)) onClose(); else setBad(true) }
  const off = state === 'denied' || state === 'none'
  return <dialog ref={box} className="camera" aria-label={`${title} ${t('ci.camera')}`} onCancel={(e) => { e.preventDefault(); onClose() }}>
    <header><button type="button" className="icon" aria-label={t('close')} onClick={onClose}><X size={24} /></button><b>{title}</b><span className="nshot">{!one && `${has}/${max}`}</span></header>
    <div className="finderbox">{off ? <div className="camoff" role="alert"><CameraIcon size={40} strokeWidth={1.5} aria-hidden /><h2>{t(`ci.cam_${state}`)}</h2><p>{t(`ci.cam_${state}_how`)}</p>
      <div onClick={() => { phoneOnly = true }}><Pick label={title} text={t('ci.cam_phone')} cls="btn" phone busy={busy} onPick={files} icon={CameraIcon} /></div><Pick label={title} text={t('ci.gallery_pick')} cls="btn line" many={!one} busy={busy} onPick={files} icon={Images} /><button type="button" className="link" onClick={() => setTurn((n) => n + 1)}>{t('retry')}</button></div>
      : <><video ref={video} playsInline muted autoPlay hidden={!!shot} onLoadedData={() => setState('live')} />{shot && <img src={shot.url} alt={t('ci.cam_check')} />}{state === 'opening' && <p className="opening" role="status"><span className="spinner small" /> {t('ci.cam_opening')}</p>}</>}</div>
    {!off && <footer>{bad && <p className="cambad" role="alert">{t('ci.cam_failed')}</p>}{shot ? <div className="two"><button type="button" className="btn line" disabled={busy} onClick={() => { setBad(false); setShot(null) }}><RotateCcw size={20} aria-hidden /> {t('ci.retake')}</button><button type="button" className="btn" disabled={busy} onClick={use}>{busy ? <span className="spinner small" /> : <Check size={20} aria-hidden />} {t('ci.cam_use')}</button></div>
      : <div className="camrow"><span>{torch !== null && <button type="button" className="icon" aria-pressed={torch} aria-label={t('ci.cam_light')} onClick={light}>{torch ? <Flashlight size={24} /> : <FlashlightOff size={24} />}</button>}</span><button type="button" className="shutter" disabled={state !== 'live'} aria-label={t('ci.cam_shoot')} onClick={snap}><i /></button><span>{!one && <button type="button" className="camdone" onClick={onClose}>{t('ci.cam_done')}</button>}</span></div>}</footer>}
  </dialog>
}

/** 전체 화면으로 보기. 사진을 누르면 확대되고 밀어서 다른 곳을 본다 */
export function Viewer({ title, url, n, all, onMove, onSwap, onDrop, onClose }: { title: string; url: string; n: number; all: number; onMove: (by: number) => void; onSwap?: () => void; onDrop?: () => void; onClose: () => void }) {
  const { t } = useApp(), box = useRef<HTMLDialogElement>(null), pane = useRef<HTMLDivElement>(null), [big, setBig] = useState(false)
  useEffect(() => { const d = box.current!; if (!d.open) d.showModal() }, [])
  useEffect(() => setBig(false), [url])
  const zoom = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const r = pane.current!.getBoundingClientRect(), x = e.detail ? (e.clientX - r.left) / r.width : .5, y = e.detail ? (e.clientY - r.top) / r.height : .5
    setBig((b) => { if (!b) requestAnimationFrame(() => { const p = pane.current; p?.scrollTo((p.scrollWidth - p.clientWidth) * x, (p.scrollHeight - p.clientHeight) * y) }); return !b })
  }, [])
  return <dialog ref={box} className="camera viewer" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}>
    <header><button type="button" className="icon" aria-label={t('close')} onClick={onClose}><X size={24} /></button><b>{title}</b><span className="nshot">{all > 1 && `${n + 1}/${all}`}</span></header>
    <div className="finderbox"><div ref={pane} className={'zoompane' + (big ? ' big' : '')}><button type="button" aria-label={t(big ? 'ci.zoom_out' : 'ci.zoom_in')} onClick={zoom}><img className="bigshot" src={url || undefined} alt={title} /></button></div>
      {all > 1 && !big && <><button type="button" className="icon shotnav l" aria-label={t('ci.before')} disabled={!n} onClick={() => onMove(-1)}><ChevronLeft size={26} /></button><button type="button" className="icon shotnav r" aria-label={t('ci.after')} disabled={n + 1 >= all} onClick={() => onMove(1)}><ChevronRight size={26} /></button></>}</div>
    {onDrop && onSwap && <footer><div className="two"><button type="button" className="btn line" onClick={onDrop}><Trash2 size={20} aria-hidden /> {t('ci.drop')}</button><button type="button" className="btn" onClick={onSwap}><RefreshCw size={20} aria-hidden /> {t('ci.swap')}</button></div></footer>}
  </dialog>
}
