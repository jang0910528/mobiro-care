// MOBIRO CHECK 전용. /check/sw.js로 받아 /check/ 아래만 맡는다. Care는 sw.js를 쓴다
// 정적 파일만 캐시한다. /api 응답(개인정보·가격)은 절대 저장하지 않는다.
// 설치와 교체는 통신을 기다리지 않고, 열린 창을 건드리지 않는다. 하나라도 끝나지 않으면 브라우저가 화면을 열지 못한 채 멈춘다
const CACHE = 'check-v7'
const PRO = '/check/expert', isPro = (p) => /^\/check\/expert(\/|$)/.test(p)
const within = (ms, job) => Promise.race([job.catch(() => {}), new Promise((ok) => setTimeout(ok, ms))])
/** 화면이 쓰는 파일을 모두 받은 뒤에 화면을 저장한다. 반쯤 받은 새 버전이 열리는 일을 막는다 */
const keep = async (key, res, more = []) => {
  const c = await caches.open(CACHE), html = await res.clone().text()
  const need = [...new Set([...[...html.matchAll(/(?:src|href)="(\/check\/assets\/[^"]+)"/g)].map((m) => m[1]), ...more])]
  await Promise.all(need.map(async (a) => (await c.match(a)) || c.add(a)))
  await c.put(key, res)
}
// 쓰이는 중인 일꾼을 억지로 바꾸지 않는다(skipWaiting을 쓰지 않는다). 창이 모두 닫히면 바뀐다
self.addEventListener('activate', (e) => e.waitUntil(within(3000, caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('check-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))))
// 전문가의 "현장 준비"
self.addEventListener('message', (e) => {
  if (e.data?.keep === PRO) e.waitUntil(within(20000, fetch(PRO).then((r) => { if (!r.ok) throw new Error('shell'); return keep(PRO, r, e.data.assets) }).then(() => e.ports[0].postMessage(true), () => e.ports[0].postMessage(false))))
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/check/api/')) return
  if (u.pathname.startsWith('/check/assets/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}) } return r })))
  } else if (e.request.mode === 'navigate') {
    const key = isPro(u.pathname) ? PRO : '/check'
    let saved
    const net = fetch(e.request).then((r) => { if (r.ok) saved = keep(key, r.clone()); return r })
    e.waitUntil(within(10000, net.then(() => saved)))
    // 신호가 약하거나 서버가 깨어나는 동안에는 저장한 화면을 연다. 그 화면이 옛 버전이면 앱이 스스로 다시 연다(update.ts)
    const slow = new Promise((ok) => setTimeout(ok, 5000)).then(() => caches.match(key)).then((hit) => hit || net)
    e.respondWith(Promise.race([net, slow]).catch(() => caches.match(key).then((hit) => hit || Response.error())))
  }
})
