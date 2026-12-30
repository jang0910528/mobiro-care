// MOBIRO Care. 정적 파일만 캐시한다. /api 응답(개인정보·가격)은 절대 저장하지 않는다.
// mobiro.co에서는 /care 아래에 산다. 같은 주소를 쓰는 모비로 앱과 CHECK의 저장소는 건드리지 않는다
const BASE = location.pathname.replace(/\/sw\.js$/, ''), HOME = BASE || '/', CACHE = 'care-v3' + BASE.replace('/', '-')
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add(HOME))); self.skipWaiting() })
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('care-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), path = u.pathname.slice(BASE.length)
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(BASE) || /^\/(api|partner|admin|check)(\/|$)/.test(path)) return
  if (path.startsWith('/assets/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) } return r })))
  } else if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(HOME, copy)) } return r }).catch(() => caches.match(HOME).then((hit) => hit || Response.error())))
  }
})
