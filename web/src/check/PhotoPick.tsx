// 내 사진 고르기. 고르면 바로 올려 저장한다
import { Camera } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { ApiError, upload, useApp } from '../lib.tsx'

export function PhotoPick({ kind, has, save, children }: { kind: 'user_photo' | 'expert_photo'; has: boolean; save: (id: string) => Promise<unknown>; children: ReactNode }) {
  const { t, toast } = useApp()
  const [busy, setBusy] = useState(false)
  const pick = async (file?: File) => {
    if (!file || busy) return
    setBusy(true)
    try { await save((await upload(kind, file)).id); toast(t('ok.photo')) } catch (e) { toast(t('err.' + (e instanceof ApiError ? e.code : 'server_error')), true) } finally { setBusy(false) }
  }
  return <label className="aface mypic">{children}<i>{busy ? <span className="spinner small" aria-hidden /> : <Camera size={16} aria-hidden />}</i>
    <input className="sr" type="file" accept="image/*" disabled={busy} aria-label={t(has ? 'cp.photo_change' : 'cp.photo_add')} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} /></label>
}
