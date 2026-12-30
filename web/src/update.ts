import { useEffect, useState } from 'react'

/** 현장 준비로 저장해 둔 화면이 있으면 새 버전으로 바꾼다. 그대로 두면 느린 통신에서 다시 열 때 옛 화면이 또 나온다 */
async function renewSaved(shell: string, html: string, files: string[]) {
  if (!('caches' in window)) return
  for (const k of await caches.keys()) {
    const c = await caches.open(k)
    if (!(await c.match(shell))) continue
    // 파일을 모두 받은 뒤에 화면을 바꾼다. 반쯤 받은 새 버전이 열리지 않게
    await Promise.all(files.map(async (f) => (await c.match(f)) || c.add(f)))
    await c.put(shell, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
  }
}

/** 다시 열면 적거나 고른 것을 잃는 화면인지. 내 예약처럼 적는 칸이 없는 화면은 단추를 누른 적이 있어도 잃을 것이 없다 */
const losing = () => /^\/check\/book(\/|$)/.test(location.pathname) || !!document.querySelector('form, input, select, textarea, dialog[open], [role=dialog]')

/** 열어 둔 앱에 새 버전이 올라왔는지 살핀다. 적던 것이 없으면 바로 다시 열고, 있으면 true를 돌려주어 물어보게 한다 */
export function useUpdate(on: boolean) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!on || !import.meta.env.PROD) return
    const shell = /^\/check(\/expert)?(?=\/|$)/.exec(location.pathname)?.[0] ?? '/'
    let touched = false, last = 0
    const check = async () => {
      // 현장 검수 중에는 화면을 바꾸지 않는다
      if (document.visibilityState !== 'visible' || Date.now() - last < 10_000 || location.pathname.includes('/inspect/')) return
      last = Date.now()
      try {
        const r = await fetch(shell, { cache: 'no-store' })
        if (!r.ok) return
        const html = await r.text(), files = [...html.matchAll(/(?:src|href)="((?:\/check)?\/assets\/[^"]+)"/g)].map((m) => m[1])
        if (!files.some((f) => !document.querySelector(`[src="${f}"],[href="${f}"]`))) return
        await renewSaved(shell, html, files).catch(() => {})
        // 느린 통신에서 저장된 옛 화면이 또 열려도 되풀이하지 않게, 같은 버전으로는 한 번만 저절로 연다
        if ((touched && losing()) || location.pathname.includes('/inspect/') || sessionStorage.getItem('updated') === files[0]) return setReady(true)
        sessionStorage.setItem('updated', files[0])
        location.reload()
      } catch { /* 통신이 없으면 다음에 본다 */ }
    }
    const touch = (e: Event) => { if (e.type !== 'click' || (e.target as Element).closest?.('button')) touched = true }
    const kinds = ['input', 'change', 'click'], id = setInterval(check, 60_000)
    // 다른 화면으로 옮기면 적던 것이 없으므로, 전에 단추를 누른 적이 있어도 바로 새 버전으로 연다
    const link = (e: Event) => { if (!(e.target as Element).closest?.('a')) return void check(); const from = location.pathname; setTimeout(() => { if (location.pathname !== from) touched = false; check() }) }
    check()
    for (const k of kinds) document.addEventListener(k, touch, true)
    document.addEventListener('click', link, true)
    document.addEventListener('visibilitychange', check)
    addEventListener('focus', check)
    return () => { clearInterval(id); for (const k of kinds) document.removeEventListener(k, touch, true); document.removeEventListener('click', link, true); document.removeEventListener('visibilitychange', check); removeEventListener('focus', check) }
  }, [on])
  return ready
}
