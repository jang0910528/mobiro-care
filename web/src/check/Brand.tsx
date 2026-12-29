import { Car } from 'lucide-react'
import type { ReactNode } from 'react'
import tucson from './parts/tucson.webp'
import vios from './parts/vios.webp'

const files = import.meta.glob<string>('./logos/*.webp', { eager: true, import: 'default' })
/** 전문가가 직접 적는 이름이라 'Mercedes-Benz', 'mercedes benz', 'Benz'를 모두 같은 로고로 본다. 없으면 이름만 보인다 */
export function logoOf(name: string) {
  const k = name.toLowerCase().replace(/[^a-z]/g, '')
  return files[`./logos/${/^(mercedes(benz)?|benz)$/.test(k) ? 'mercedes' : k}.webp`]
}
export function Brand({ name }: { name: string }): ReactNode {
  const src = logoOf(name)
  return <>{src && <img className="maker" src={src} alt="" />}{name}</>
}
/** 그 차종의 실제 사진이 있을 때만 사진을 쓰고, 없으면 제조사 로고, 로고도 없으면 자동차 그림 */
const PHOTOS: Record<string, string> = { 'Hyundai Tucson': tucson, 'Toyota Vios': vios }
export function CarPic({ make, name }: { make: string; name: string }) {
  const photo = PHOTOS[name], logo = logoOf(make)
  return photo ? <img src={photo} alt="" /> : logo ? <img className="rlogo" src={logo} alt="" /> : <Car className="rlogo" strokeWidth={1.7} aria-hidden />
}
