import type { ReactNode } from 'react'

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
