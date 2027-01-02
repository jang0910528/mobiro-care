import { Car } from 'lucide-react'
import type { ReactNode } from 'react'
import { useApp } from '../lib.tsx'
import { ALL_BRANDS } from '../../../shared/check.ts'

const files = import.meta.glob<string>('./logos/*.webp', { eager: true, import: 'default' })
/** 전문가가 직접 적는 이름이라 'Mercedes-Benz', 'mercedes benz', 'Benz'를 모두 같은 로고로 본다. 없으면 이름만 보인다 */
export function logoOf(name: string) {
  const k = name.toLowerCase().replace(/[^a-z]/g, '')
  return files[`./logos/${/^(mercedes(benz)?|benz)$/.test(k) ? 'mercedes' : k}.webp`]
}
export function Brand({ name }: { name: string }): ReactNode {
  const { t } = useApp(), src = logoOf(name)
  if (name === ALL_BRANDS) return <>{t('ck.all_brands')}</>
  return <>{src && <img className="maker" src={src} alt="" />}{name}</>
}
/** 차를 나타내는 그림. 차마다 사진이 있고 없고 하지 않게 모두 제조사 로고로 통일한다. 로고가 없는 제조사는 이름을 쓴다 */
export function MakeLogo({ make }: { make: string }) {
  const logo = logoOf(make)
  return logo ? <img className="rlogo" src={logo} alt="" /> : make ? <span className="rlogo rname" aria-hidden>{make}</span> : <Car className="rlogo" strokeWidth={1.7} aria-hidden />
}
