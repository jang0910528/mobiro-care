// 제조사 고르기. 기본 선택 상자는 글자만 보일 수 있어서, 누르면 로고와 이름이 함께 있는 창을 연다
import { Car, Check, ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import { useApp } from '../lib.tsx'
import { Sheet } from '../ui.tsx'
import { logoOf } from './Brand.tsx'

/** 너비가 제각각인 로고를 같은 칸 가운데에 둔다. 로고가 없는 제조사는 자동차 그림을 쓴다 */
const Logo = ({ name }: { name: string }) => { const src = logoOf(name); return <i className="mklogo" aria-hidden>{src ? <img src={src} alt="" /> : <Car size={22} strokeWidth={1.7} />}</i> }
/** blank는 아직 고르지 않았을 때의 안내. required면 고르지 않고는 양식을 넘어갈 수 없다 */
export function MakePick({ makes, value, onChange, blank, required }: { makes: string[]; value: string; onChange: (make: string) => void; blank: string; required?: boolean }) {
  const { t } = useApp(), [open, setOpen] = useState(false), btn = useRef<HTMLButtonElement>(null)
  const pick = (m: string) => { setOpen(false); if (m !== value) onChange(m) }
  return <span className="mkpick">
    <button ref={btn} type="button" name="make" className={!value ? 'none' : value.length > 9 ? 'long' : undefined} aria-haspopup="dialog" aria-label={value ? `${t('f.make')}: ${value}` : t('ck.pick_make')} onClick={() => setOpen(true)}>{value ? <Logo name={value} /> : blank === t('f.make') && <Car className="mklead" size={24} aria-hidden />}<span>{value || blank}</span><ChevronDown size={20} aria-hidden /></button>
    {required && !value && <input className="mkneed" required tabIndex={-1} aria-hidden value="" onChange={() => {}} onFocus={() => btn.current?.focus()} />}
    {open && <Sheet title={t('ck.pick_make')} onClose={() => setOpen(false)}><ul className="mklist">
      {!required && <li className="any"><button type="button" aria-pressed={!value} onClick={() => pick('')}><span>{t('cv.f_make')}</span>{!value && <Check size={18} aria-hidden />}</button></li>}
      {makes.map((m) => <li key={m}><button type="button" aria-pressed={m === value} onClick={() => pick(m)}><Logo name={m} /><span>{m}</span>{m === value && <Check size={18} aria-hidden />}</button></li>)}</ul></Sheet>}
  </span>
}
