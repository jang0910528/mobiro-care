import { LocateFixed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useApp, type Row } from '../lib.tsx'
import { RegionSelect } from './Home.tsx'

const FAR_KM = 30
const km = (a: Row, b: Row) => { const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371 }

/** 지역 고르기. 휴대전화의 위치로 가장 가까운 지역을 골라 준다. 좌표는 이 화면에서만 쓰고 서버로 보내지 않는다.
 *  ask: 고른 지역이 없으면 화면을 열 때 바로 위치를 묻는다. 없으면 전에 허락한 사람에게만 저절로 채운다 */
export function RegionField({ label, value, onChange, ids, required, ask, bare }: { bare?: boolean; label: string; value: string; onChange: (v: string) => void; ids?: number[]; required?: boolean; ask?: boolean }) {
  const { t, L, boot } = useApp()
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const now = useRef({ value, onChange }), began = useRef(false)
  now.current = { value, onChange }
  const locate = (auto = false) => {
    if (!navigator.geolocation) { if (!auto) setNote(t('err.location')); return }
    setBusy(true); setNote('')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setBusy(false)
      if (auto && now.current.value) return // 기다리는 동안 직접 골랐다
      const at = { lat: coords.latitude, lng: coords.longitude }
      const near = boot.regions.map((r: Row) => ({ r, d: km(at, r) })).sort((a: Row, b: Row) => a.d - b.d)[0]
      if (!near || near.d > FAR_KM) return setNote(t('ck.near_out'))
      const region = L(near.r, 'name')
      if (ids && !ids.includes(near.r.id)) return setNote(t('ck.near_not', { region }))
      now.current.onChange(String(near.r.id)); setNote(t('ck.near_ok', { region }))
    }, () => { setBusy(false); if (!auto || !now.current.value) setNote(t('err.location')) }, { timeout: 10_000, maximumAge: 300_000 })
  }
  useEffect(() => {
    if (value || began.current) return
    began.current = true
    if (ask) return locate(true)
    navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted' && !now.current.value) locate(true) }).catch(() => {})
    // eslint-disable-next-line
  }, [])
  return <div className="nearby"><label className="field">{bare ? <span className="sr">{label}</span> : label}<RegionSelect blank={bare ? t('ck.pick_where') : undefined} required={required} value={value} ids={ids} onChange={(v) => { setNote(''); onChange(v) }} /></label>
    <button type="button" disabled={busy} onClick={() => locate()}><LocateFixed size={18} aria-hidden />{t(busy ? 'ck.near_wait' : 'ck.near_do')}</button><small role="status">{note}</small></div>
}
