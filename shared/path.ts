/** CHECK은 모비로 주소 뒤의 /check 아래에 산다. 화면, 요청, 파일이 모두 이 아래에 있어 모비로 서버가 /check/*만 넘겨주면 된다 */
export const BASE = '/check'
/** /check/api/…, /check/assets/…, /check/icon.svg처럼 Care와 함께 쓰는 것은 앞을 떼고 받는다. 처음 주소는 originalUrl에 남는다 */
export const rewriteUrl = (req: { url?: string }) => (req.url ?? '/').replace(/^\/check\/sw\.js(?=\?|$)/, '/check-sw.js').replace(/^\/check(?=\/(api\/|assets\/|trial(\?|$)|[^/?]+\.\w+(\?|$)))/, '')
