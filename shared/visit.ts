// 방문 기록: 화면 이름, 어디서 왔는지, 무슨 기기인지 가르는 규칙. 앱과 서버가 함께 쓴다
export const AREAS = ['customer', 'expert'] as const
export type Area = (typeof AREAS)[number]
export const PAGES = ['home', 'experts', 'expert', 'book', 'bookings', 'booking', 'reports', 'showroom', 'price', 'guide', 'refund', 'reviews', 'example', 'me', 'support', 'notifications', 'legal', 'shared',
  'pro_home', 'pro_apply', 'pro_bookings', 'pro_working', 'pro_inspect', 'pro_payouts', 'pro_profile', 'other'] as const
export type PageName = (typeof PAGES)[number]
/** 주소를 화면 이름으로 바꾼다. 예약 번호나 공유 링크의 열쇠가 기록에 남지 않는다 */
export function pageOf(area: Area, path: string): PageName {
  const [a = '', b] = path.split('/').filter(Boolean), is = (x: string) => (PAGES as readonly string[]).includes(x)
  if (area === 'expert') return !a ? 'pro_home' : is('pro_' + a) ? ('pro_' + a as PageName) : ['notifications', 'legal'].includes(a) ? (a as PageName) : 'other'
  return !a ? 'home' : a === 's' ? 'shared' : a === 'experts' && b ? 'expert' : a === 'bookings' && b ? 'booking' : is(a) && !a.startsWith('pro_') && !['home', 'expert', 'booking', 'shared', 'other'].includes(a) ? (a as PageName) : 'other'
}

/** 이름을 따로 보여 주는 인입경로. 이 밖의 곳은 사이트 주소나 링크에 적은 이름이 그대로 나온다 */
export const SOURCES = ['zalo', 'facebook', 'instagram', 'tiktok', 'youtube', 'kakao', 'telegram', 'google', 'coccoc', 'naver', 'bing', 'mobiro', 'care', 'email', 'app', 'direct'] as const
const KNOWN: [RegExp, (typeof SOURCES)[number]][] = [
  [/zalo/, 'zalo'], [/^care\.mobiro\.|^mobiro.?care$/, 'care'], [/(^|\.)mobiro\.co$|^mobiro$/, 'mobiro'], [/mail|outlook\.live|outlook\.office/, 'email'], [/instagram|^ig$/, 'instagram'], [/facebook|^fb$|(^|\.)fb\.(com|me)$|messenger/, 'facebook'],
  [/tiktok/, 'tiktok'], [/youtube|(^|\.)youtu\.be$/, 'youtube'], [/kakao/, 'kakao'], [/telegram|^t\.me$/, 'telegram'], [/coccoc/, 'coccoc'], [/google/, 'google'], [/naver/, 'naver'], [/bing/, 'bing'],
]
const INSIDE: [RegExp, (typeof SOURCES)[number]][] = [[/zalo/i, 'zalo'], [/kakaotalk/i, 'kakao'], [/instagram/i, 'instagram'], [/FBAN|FBAV|FB_IAB/, 'facebook'], [/tiktok|musical_ly|bytedance/i, 'tiktok'], [/naver\(inapp/i, 'naver']]
const named = (s: string) => KNOWN.find(([re]) => re.test(s))?.[1] ?? s.replace(/^www\./, '').slice(0, 60)
export type From = { ref?: string; utm?: string; click?: string; app?: boolean }
/** 링크에 적은 이름(utm_source), 광고 표시, 앞 사이트, 앱 안의 브라우저, 홈 화면 앱 순서로 본다 */
export function sourceOf(f: From, ua: string): string {
  const utm = f.utm?.trim().toLowerCase(), ref = f.ref?.trim().toLowerCase()
  return utm ? named(utm) : f.click ? f.click : ref ? named(ref) : INSIDE.find(([re]) => re.test(ua))?.[1] ?? (f.app ? 'app' : 'direct')
}
/** 로그인하느라 다녀온 곳. 여기서 돌아온 것은 새로 들어온 것이 아니다 */
export const LOGIN_HOSTS = ['oauth.zaloapp.com', 'id.zalo.me', 'oauth.zalo.me']
export const DEVICES = ['phone', 'tablet', 'pc'] as const
export const deviceOf = (ua: string): (typeof DEVICES)[number] => (/ipad|tablet|android(?!.*mobile)/i.test(ua) ? 'tablet' : /mobi|iphone|android/i.test(ua) ? 'phone' : 'pc')
