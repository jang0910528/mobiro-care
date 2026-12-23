import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import { useApp, type Row } from './lib.tsx'

/** 핀을 눌러 업체를 고르거나(onPick), 지도를 눌러 좌표를 지정한다(onSet) */
export default function MapView({ center, pins = [], picked, onPick, onSet }: { center: { lat: number; lng: number }; pins?: Row[]; picked?: string; onPick?: (id: string) => void; onSet?: (lat: number, lng: number) => void }) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map>(null)
  const layer = useRef<L.LayerGroup>(null)
  const cb = useRef({ onPick, onSet })
  cb.current = { onPick, onSet }
  const { boot, money } = useApp()
  useEffect(() => {
    const m = L.map(el.current!, { attributionControl: true }).setView([center.lat, center.lng], 13)
    m.attributionControl.setPrefix(false)
    L.tileLayer(boot.map.tiles, { attribution: boot.map.attribution, maxZoom: 19 }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    m.on('click', (e) => cb.current.onSet?.(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))))
    map.current = m
    return () => { m.remove(); map.current = null }
    // eslint-disable-next-line
  }, [])
  useEffect(() => { map.current?.setView([center.lat, center.lng]) }, [center.lat, center.lng])
  useEffect(() => {
    const g = layer.current!
    g.clearLayers()
    for (const p of pins) {
      const box = document.createElement('span') // 업체명은 사용자가 입력한 값이므로 textContent로만 넣는다
      box.textContent = p.from_price != null ? money(p.from_price) : p.name
      const m = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'pin' + (p.id === picked ? ' on' : ''), html: box, iconSize: undefined }), title: p.name, alt: p.name })
      m.on('click', () => cb.current.onPick?.(p.id))
      g.addLayer(m)
    }
  }, [pins, picked, money])
  return <div className="map" ref={el} />
}
