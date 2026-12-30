// mobiro.co의 /check(고객·전문가·관리자)와 /care(정비예약)만 MOBIRO CHECK 앱으로 넘긴다. 다른 주소는 이 코드를 거치지 않는다(docs/OPERATIONS.md).
// 변수: APP(앱 주소), 비밀값: PROXY_KEY(앱의 PROXY_KEY와 같은 값)
const OURS = /^(care_|zalo_|mobiro_join$)/
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    // 경로 /check*, /care*는 /check?…도 받으려고 넓게 잡은 것이다. /checkin처럼 우리 것이 아닌 주소는 그대로 모비로로 보낸다
    if (!/^\/(check|care)(\/|$)/.test(url.pathname)) return fetch(request)
    const headers = new Headers(request.headers)
    // 모비로 앱의 쿠키는 넘기지 않는다
    const cookies = (headers.get('cookie') ?? '').split(/;\s*/).filter((c) => OURS.test(c.split('=')[0]))
    if (cookies.length) headers.set('cookie', cookies.join('; ')); else headers.delete('cookie')
    headers.set('x-mobiro-ip', request.headers.get('cf-connecting-ip') ?? '')
    headers.set('x-mobiro-key', env.PROXY_KEY)
    try {
      return await fetch(new Request(new Request(env.APP + url.pathname + url.search, request), { headers, redirect: 'manual' }))
    } catch (e) {
      console.error(JSON.stringify({ message: 'app unreachable', path: url.pathname, error: String(e) }))
      return new Response('MOBIRO: 잠시 뒤에 다시 열어 주세요. / Vui lòng thử lại sau.', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
    }
  },
}
