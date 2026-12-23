// 저장소 접근이나 확인창이 막힌 화면에서도 앱 코드가 그대로 돌게 한다
for (const k of ['localStorage', 'sessionStorage'] as const) {
  try { window[k].setItem('_t', '1'); window[k].removeItem('_t') } catch {
    const m = new Map<string, string>()
    Object.defineProperty(window, k, { value: { getItem: (x: string) => m.get(x) ?? null, setItem: (x: string, v: string) => m.set(x, String(v)), removeItem: (x: string) => m.delete(x) } })
  }
}
if (!localStorage.getItem('lang')) { localStorage.setItem('lang', 'ko'); localStorage.setItem('region', '5') }
window.confirm = () => true
