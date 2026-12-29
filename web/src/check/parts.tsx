// 리포트의 부품 그림과 분류 그림. 부품 그림은 설명용이고 실제 차의 사진이 아니다
import { Armchair, BatteryCharging, Car, CarBattery, Cog, Disc3, Droplet, FileText, Leaf, SprayCan } from 'lucide-react'
import type { ComponentType } from 'react'
import belt from './parts/belt.webp'
import brake from './parts/brake.webp'
import bumper from './parts/bumper.webp'
import cabin from './parts/cabin.webp'
import door from './parts/door.webp'
import engine from './parts/engine.webp'
import link from './parts/link.webp'
import paint from './parts/paint.webp'
import speaker from './parts/speaker.webp'
import tire from './parts/tire.webp'
import under from './parts/under.webp'

const ITEM: Record<string, string> = {
  body1: bumper, body2: bumper, body4: door, body5: door, body13: door, frame13: door, flood10: door, engine11: belt, under6: link, under7: tire, cabin7: speaker,
  brake6: brake, brake7: brake, brake8: brake, brake9: brake, brake10: brake, elec3: cabin, flood5: cabin, flood9: under, frame5: under, frame14: paint,
}
const GROUP: Record<string, string> = { body: paint, engine, under, brake: tire, cabin }

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>
const draw = (d: string): Icon => ({ size = 24, strokeWidth = 2 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
const Engine = draw('M8 5h6M11 5v3M6 8h8l2 3h2v-1.500h3v8h-3V16h-1l-2 3H9l-3-3H4M4 10.500v7M4 13.500h2V8')
const Shock = draw('M18.500 3.500l2 2M19.500 4.500l-3 3M3.500 18.500l2 2M4.500 19.500l3-3M13.500 6.500l4 4M12 8l4 4M10 10l4 4M8 12l4 4M6.500 13.500l4 4')
const Wheel = draw('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3.300 10.500 10 11.500M20.700 10.500 14 11.500M12 14v7')
const ICON: Record<string, Icon> = { doc: FileText, frame: Car, body: SprayCan, flood: Droplet, engine: Engine, drive: Cog, ev: BatteryCharging, hybrid: Leaf, under: Shock, brake: Disc3, elec: CarBattery, cabin: Armchair, road: Wheel }

export function GroupIcon({ code, size = 24 }: { code: string; size?: number }) { const I = ICON[code] ?? FileText; return <I size={size} strokeWidth={1.7} /> }
export function PartImage({ item, group }: { item: string; group: string }) {
  const src = ITEM[item] ?? GROUP[group]
  return <span className="ptile">{src ? <img src={src} alt="" loading="lazy" /> : <GroupIcon code={group} size={32} />}</span>
}
/** 한 화면 안의 작은 탭. 건수를 함께 보여 준다 */
export function Seg<K extends string>({ label, on, flip, list }: { label: string; on: K; flip: (k: K) => void; list: (readonly [K, string, number?])[] }) {
  return <div className="seg pseg" role="tablist" aria-label={label}>{list.map(([k, name, n]) => <button key={k} type="button" role="tab" aria-selected={on === k} onClick={() => flip(k)}><span>{name}</span>{n != null && <small>{n}</small>}</button>)}</div>
}
