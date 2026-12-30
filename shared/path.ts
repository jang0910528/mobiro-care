/** CHECK은 모비로 주소 뒤의 /check, Care는 /care 아래에 산다. 화면, 요청, 파일이 모두 그 아래에 있어 모비로 서버가 두 곳만 넘겨주면 된다 */
export const BASE = '/check'
/** 주소가 어느 자리 아래인지. 앱 주소로 바로 연 Care와 관리자는 빈 값 */
export const mountOf = (url: string) => /^\/(check|care)(?=\/|\?|$)/.exec(url)?.[0] ?? ''
/** /check/api/…, /care/assets/…, /check/icon.svg처럼 함께 쓰는 것은 앞을 떼고 받는다. 처음 주소는 originalUrl에 남는다 */
export const rewriteUrl = (req: { url?: string }) => (req.url ?? '/').replace(/^\/check\/sw\.js(?=\?|$)/, '/check-sw.js').replace(/^\/(check|care)(?=\/(api\/|assets\/|trial(\?|$)|[^/?]+\.\w+(\?|$)))/, '')
