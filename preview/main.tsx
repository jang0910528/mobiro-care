import './env.ts'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { onStage, reset, run, save, st, type Role } from './mock.ts'
import '../web/src/style.css'
import '../web/src/app.css'
import './preview.css'

const load = (f: () => Promise<any>) => lazy(f)
const APP = {
  customer: load(() => import('../web/src/customer/main.tsx')),
  partner: load(() => import('../web/src/partner/main.tsx')),
  admin: load(() => import('../web/src/admin/main.tsx')),
}
const ROLES: [Role, string][] = [['customer', '고객'], ['partner', '정비소'], ['admin', '관리자']]
type Step = [Role, string, () => string]
const job = () => '/bookings/' + run().id
const STEPS: Step[] = [
  ['customer', '정비소에서 Phú Mỹ Hưng을 골라 엔진오일 교체를 예약하세요.', () => '/gara?category=1'],
  ['partner', '새 예약이 들어왔습니다. 예약 확정을 누르세요.', job],
  ['partner', '고객이 도착했습니다. 차량 입고를 누르고 확인번호 {code}을 입력하세요.', job],
  ['partner', '점검 시작을 누르세요.', job],
  ['partner', '추가 정비 요청에 부품비 450.000, 공임 100.000을 입력하세요.', job],
  ['customer', '추가 비용 요청이 왔습니다. 확인하고 승인하세요.', job],
  ['partner', '승인됐습니다. 정비 완료를 누르세요.', job],
  ['partner', '결제 등록을 누르고 현금으로 저장하세요.', job],
  ['customer', '결제 금액을 확인하고 거래를 마치세요.', job],
  ['customer', '별 5개로 후기를 남겨 보세요.', job],
  ['admin', '수수료 정산에서 이 거래의 납부를 확인하세요.', () => '/commissions?status=due'],
  ['admin', '거래 한 건이 끝났습니다. 운영 현황에서 수치를 확인하세요.', () => '/'],
]
export const start: Record<Role, string> = { customer: '/', partner: '/partner', admin: '/admin' }
const path = (r: Role, p: string) => (r === 'customer' ? p : `/${r}${p === '/' ? '' : p}`)

function Preview() {
  const [, redraw] = useState(0)
  const [view, setView] = useState(1)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { onStage(() => redraw((n) => n + 1)); window.scrollTo = (() => box.current?.scrollTo(0, 0)) as any }, [])
  const go = (r: Role, p = '/') => { st.role = r; save(); (window as any).__start = path(r, p); setView((n) => n + 1) }
  const [role, text, to] = STEPS[st.stage]
  const App = APP[st.role]
  // 서버 주소로 가는 일반 링크(CSV, 다른 앱)는 미리보기 안에서 처리
  const click = (e: React.MouseEvent) => {
    const a = (e.target as Element).closest('a')
    const h = a?.getAttribute('href') ?? ''
    if (h.startsWith('/api') || h.startsWith('tel:')) e.preventDefault()
  }
  return <>
    <header className="pv">
      <p className="pv-note"><b>미리보기</b> 예시 데이터입니다. 실제 예약이나 결제는 되지 않습니다.</p>
      <div className="pv-row"><div className="pv-tabs" role="group" aria-label="볼 화면">{ROLES.map(([r, n]) => <button key={r} type="button" aria-pressed={r === st.role} onClick={() => go(r)}>{n}{r === role && r !== st.role && <i aria-label="할 일 있음" />}</button>)}</div><button type="button" className="pv-reset" onClick={() => { reset(); go('customer') }}>처음부터</button></div>
      <button type="button" className="pv-step" onClick={() => go(role, to())}><b>{st.stage + 1}/{STEPS.length}</b><span>{ROLES.find((x) => x[0] === role)![1]}: {text.replace('{code}', run().code)}</span><em>이동</em></button>
    </header>
    <div className="pv-box" ref={box} onClickCapture={click}><Suspense fallback={<div className="fullpage"><div className="spinner" /></div>}><App key={view} /></Suspense></div>
  </>
}
;(window as any).__start = start[st.role]
createRoot(document.getElementById('root')!).render(<Preview />)
