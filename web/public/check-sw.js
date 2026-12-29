// MOBIRO CHECK 전용. Care는 sw.js를 쓴다
// 정적 파일만 캐시한다. /api 응답(개인정보·가격)은 절대 저장하지 않는다.
const CACHE = 'check-v5', OLD = ['care-v2', 'care-v3', 'check-v4']
const ENTRY = /^\/assets\/(pro|check)-/
const isPro = (p) => /^\/pro(\/|$)/.test(p)
/** 화면이 쓰는 파일을 모두 받은 뒤에 화면을 저장한다. 반쯤 받은 새 버전이 열리는 일을 막는다 */
const keep = async (key, res, more = []) => {
  const c = await caches.open(CACHE), html = await res.clone().text()
  const need = [...new Set([...[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]), ...more])]
  await Promise.all(need.map(async (a) => (await c.match(a)) || c.add(a)))
  await c.put(key, res)
}
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add('/'))); self.skipWaiting() })
// 옛 앱은 열어 둔 창을 스스로 새로 열지 못한다. 저장해 둔 옛 화면을 새것으로 바꾸고, 열려 있는 창을 한 번 다시 연다
const move = async () => {
  const old = (await caches.keys()).filter((k) => OLD.includes(k)), to = await caches.open(CACHE)
  for (const name of old) {
    const from = await caches.open(name)
    for (const key of ['/', '/pro']) if ((await from.match(key)) && !(await to.match(key))) await Promise.race([fetch(key, { cache: 'no-store' }).then((r) => r.ok && keep(key, r)).catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))])
    // 새 화면을 받지 못했으면 현장에서 열 수 있게 옛것이라도 옮긴다
    for (const k of await from.keys()) if (!(await to.match(k))) await to.put(k, await from.match(k))
  }
  // 옛 화면이 바뀌는 사이에 뒤늦게 뜨는 창도 알아보도록, 새 화면이 쓰지 않는 옛 시작 파일을 적어 둔다
  const now = (await Promise.all(['/', '/pro'].map(async (k) => (await to.match(k))?.text() ?? ''))).join('')
  const gone = (await to.keys()).map((k) => new URL(k.url).pathname).filter((p) => ENTRY.test(p) && !now.includes(p))
  if (gone.length) await to.put('/old-entries', new Response(JSON.stringify(gone)))
  await Promise.all((await caches.keys()).filter((k) => k !== CACHE).map((k) => caches.delete(k)))
  await self.clients.claim()
  // 기다리면 안 된다. 창을 여는 요청은 이 일이 끝나야 처리된다
  if (old.length) for (const c of await self.clients.matchAll({ type: 'window' })) if (!c.url.includes('/inspect/')) c.navigate(c.url).catch(() => {})
}
self.addEventListener('activate', (e) => e.waitUntil(move()))
const reopen = async (id, path) => {
  const gone = await (await caches.match('/old-entries'))?.json()
  if (!gone?.includes(path)) return
  await new Promise((ok) => setTimeout(ok, 1000))
  const c = await self.clients.get(id)
  if (c && !c.url.includes('/inspect/')) await c.navigate(c.url).catch(() => {})
}
// 전문가의 "현장 준비"
self.addEventListener('message', (e) => {
  if (e.data?.keep === '/pro') e.waitUntil(fetch('/pro').then((r) => { if (!r.ok) throw new Error('shell'); return keep('/pro', r, e.data.assets) }).then(() => e.ports[0].postMessage(true), () => e.ports[0].postMessage(false)))
})
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || /^\/(partner|admin)(\/|$)/.test(u.pathname)) return
  if (u.pathname.startsWith('/assets/')) {
    if (ENTRY.test(u.pathname)) e.waitUntil(reopen(e.clientId, u.pathname))
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) } return r })))
  } else if (e.request.mode === 'navigate') {
    const key = isPro(u.pathname) ? '/pro' : '/'
    const net = fetch(e.request).then((r) => { if (r.ok) saved = keep(key, r.clone()).catch(() => {}); return r })
    let saved
    e.waitUntil(net.then(() => saved, () => {}))
    // 신호가 약하거나 서버가 깨어나는 동안 빈 화면을 오래 보이지 않고 저장한 화면을 연다. 저장한 것이 옛 버전이면 앱이 스스로 다시 연다(update.ts)
    const slow = new Promise((ok) => setTimeout(ok, 4000)).then(() => caches.match(key)).then((hit) => hit || net)
    e.respondWith(Promise.race([net, slow]).catch(() => caches.match(key).then((hit) => hit || Response.error())))
  }
})
