// 푸시 알림만 맡는 일꾼. 화면이나 파일을 가로채지 않는다. 화면이 없는 주소(…/push/)에 등록하므로 앱을 여는 데 끼어들지 않는다
self.addEventListener('install', () => self.skipWaiting())
const ROOT = new URL(self.registration.scope).pathname.replace(/push\/$/, '') // '/', '/expert/', '/admin/'
/** 같은 앱의 열린 창 */
const mine = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => { const p = new URL(c.url).pathname; return ROOT === '/' ? !/^\/(expert|admin)(\/|$)/.test(p) : (p + '/').startsWith(ROOT) })
self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch { /* 내용이 없어도 알림은 띄워야 한다 */ }
  const icon = ROOT === '/expert/' ? 'pro' : ROOT === '/admin/' ? 'admin' : 'check'
  e.waitUntil(Promise.all([
    self.registration.showNotification(m.title || 'MOBIRO CHECK', { body: m.body || '', tag: m.tag, icon: `/${icon}-icon-192.png`, badge: '/check-icon-tab.png', data: { url: m.url || ROOT } }),
    mine().then((l) => l.forEach((c) => c.postMessage({ push: 'new' }))),
  ]))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const u = new URL(e.notification.data?.url || ROOT, location.origin), url = u.origin === location.origin ? u.href : location.origin + ROOT
  e.waitUntil(mine().then(async (l) => {
    const c = l.find((x) => x.visibilityState === 'visible') ?? l[0]
    if (!c) return self.clients.openWindow(url)
    c.postMessage({ push: 'open', url }); await c.focus().catch(() => {})
  }))
})
