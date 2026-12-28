import { useEffect, useState } from 'react'
import { api, ApiError, useApp } from '../lib.tsx'
import { Form, Sheet } from '../ui.tsx'

/* 주요 작업은 비밀번호를 다시 확인한 뒤 같은 요청을 한 번 더 보낸다 */
let askPassword: () => Promise<void> = async () => { throw new ApiError('cancelled') }
export async function secure(method: string, path: string, body?: unknown) {
  try { return await api(method, path, body) } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'elevation_required') throw e
    await askPassword()
    return api(method, path, body)
  }
}
export function Elevate() {
  const { t } = useApp()
  const [p, setP] = useState<{ ok: () => void; no: (e: Error) => void } | null>(null)
  useEffect(() => { askPassword = () => new Promise((ok, no) => setP({ ok, no })) }, [])
  return p && <Sheet title={t('elevate.title')} onClose={() => { p.no(new ApiError('cancelled')); setP(null) }}><p>{t('elevate.why')}</p><Form submit={t('confirm')} fields={[{ k: 'password', label: t('f.password'), type: 'password', req: true, auto: 'current-password' }]} onSubmit={async (v) => { await api('POST', '/auth/elevate', v); p.ok(); setP(null) }} /></Sheet>
}
export const H = ({ title, children }: { title: string; children?: React.ReactNode }) => { useEffect(() => { document.title = `${title} | MOBIRO Care Admin` }, [title]); return <div className="split head"><h1>{title}</h1>{children}</div> }
