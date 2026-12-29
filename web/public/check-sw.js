// MOBIRO CHECK 전용. Care는 sw.js를 쓴다
// 정적 파일만 캐시한다. /api 응답(개인정보·가격)은 절대 저장하지 않는다.
const CACHE = 'care-v3', OLD = 'care-v2'
const isPro = (p) => /^\/pro(\/|$)/.test(p)
/** 화면이 쓰는 파일을 모두 받은 뒤에 화면을 저장한다. 반쯤 받은 새 버전이 열리는 일을 막는다 */
const keep = async (key, res, more = []) => {
  const c = await caches.open(CACHE), html = await res.clone().text()
  const need = [...new Set([...[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]), ...more])]
  await Promise.all(need.map(async (a) => (await c.match(a)) || c.add(a)))
  await c.put(key, res)
}
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add('/'))); self.skipWaiting() })
// v2까지의 앱은 열어 둔 창을 스스로 새로 열지 못한다. 현장 준비로 저장한 것은 옮기고, 열려 있는 창을 한 번 다시 연다
const move = async () => {
  const old = (await caches.keys()).includes(OLD)
  if (old) {
    const from = await caches.open(OLD), to = await caches.open(CACHE)
    for (const k of await from.keys()) if (!(await to.match(k))) await to.put(k, await from.match(k))
  }
  await Promise.all((await caches.keys()).filter((k) => k !== CACHE).map((k) => caches.delete(k)))
  await self.clients.claim()
  // 기다리면 안 된다. 창을 여는 요청은 이 일이 끝나야 처리된다
  if (old) for (const c of await self.clients.matchAll({ type: 'window' })) if (!c.url.includes('/inspect/')) c.navigate(c.url).catch(() => {})
}
self.addEventListener('activate', (e) => e.waitUntil(move()))
// 전문가의 "현장 준비"
self.addEventListener('message', (e) => {
  if (e.data?.keep === '/pro') e.waitUntil(fetch('/pro').then((r) => { if (!r.ok) throw new Error('shell'); return keep('/pro', r, e.data.assets) }).then(() => e.ports[0].postMessage(true), () => e.ports[0].postMessage(false)))
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || /^\/(partner|admin)(\/|$)/.test(u.pathname)) return
  if (u.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) } return r })))
  } else if (e.request.mode === 'navigate') {
    const key = isPro(u.pathname) ? '/pro' : '/'
    const net = fetch(e.request).then((r) => { if (r.ok) saved = keep(key, r.clone()).catch(() => {}); return r })
    let saved
    e.waitUntil(net.then(() => saved, () => {}))
    // 신호가 아주 약한 현장에서는 오래 기다리지 않고 저장한 화면을 연다
    const slow = isPro(u.pathname) ? new Promise((ok) => setTimeout(ok, 5000)).then(() => caches.match(key)).then((hit) => hit || net) : net
    e.respondWith(Promise.race([net, slow]).catch(() => caches.match(key).then((hit) => hit || Response.error())))
  }
})
