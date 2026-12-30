import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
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
export const H = ({ title, children }: { title: string; children?: React.ReactNode }) => { useEffect(() => { document.title = `${title} | MOBIRO Admin` }, [title]); return <div className="split head"><h1>{title}</h1>{children}</div> }
/** PC에서는 표, 휴대폰에서는 줄마다 카드 하나. 카드에 적을 칸 이름은 표 머리에서 가져온다 */
export function Table({ kind = '', children }: { kind?: string; children: ReactNode }) {
  const ref = useRef<HTMLTableElement>(null)
  useEffect(() => {
    const names = [...ref.current!.querySelectorAll('thead th')].map((x) => x.textContent ?? '')
    for (const r of ref.current!.querySelectorAll<HTMLTableRowElement>('tbody tr, tfoot tr')) {
      let state = false
      for (const [i, c] of [...r.cells].entries()) {
        c.dataset.name = names[i] ?? ''
        const at = i === 0 ? 'title' : !names[i] ? 'do' : !state && c.querySelector('.status') ? 'state' : ['', '-'].includes(c.textContent!.trim()) && !c.querySelector('textarea, input, img') ? 'none' : 'value'
        if (at === 'state') state = true
        c.dataset.at = at
      }
    }
  })
  // 줄 어디를 눌러도 상세가 열린다. 할 일이 둘 이상인 줄은 단추를 직접 누른다
  const press = (e: MouseEvent) => {
    const el = e.target as HTMLElement
    if (el.closest('button, a, input, select, textarea, label') || String(getSelection())) return
    const act = el.closest('tbody tr')?.querySelectorAll<HTMLElement>('td[data-at=do] :is(button, a)')
    if (act?.length === 1 && act[0].dataset.ask == null) act[0].click()
  }
  return <div className="scroll"><table ref={ref} className={'grid ' + kind} onClick={press}>{children}</table></div>
}
