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
export const SOURCES = ['zalo', 'facebook', 'instagram', 'tiktok', 'youtube', 'kakao', 'telegram', 'google', 'coccoc', 'naver', 'bing', 'mobiro_app', 'mobiro', 'care', 'email', 'app', 'direct'] as const
/** 인입경로의 큰 묶음. 여기 없는 곳은 다른 사이트(site)다 */
export const KINDS: Record<string, string> = { zalo: 'chat', kakao: 'chat', telegram: 'chat', facebook: 'sns', instagram: 'sns', tiktok: 'sns', youtube: 'sns', google: 'search', coccoc: 'search', naver: 'search', bing: 'search', mobiro_app: 'own', mobiro: 'own', care: 'own', email: 'mail', app: 'direct', direct: 'direct' }
const KNOWN: [RegExp, (typeof SOURCES)[number]][] = [
  [/^pwa$/, 'app'], [/zalo/, 'zalo'], [/^care\.mobiro\.|^mobiro.?care$/, 'care'], [/^mobiro[-_. ]?app$|^com\.[\w.]*mobiro(\.|$)/, 'mobiro_app'], [/(^|\.)mobiro\.co$|^mobiro([-_. ]?web)?$/, 'mobiro'], [/mail|outlook\.live|outlook\.office/, 'email'], [/instagram|^ig$/, 'instagram'], [/facebook|^fb$|(^|\.)fb\.(com|me)$|messenger/, 'facebook'],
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
/** 세부 인입경로: 링크에 적은 이름, 광고, 앞 사이트, 앱 안의 브라우저. 앱과 직접 들어온 것은 더 나눌 것이 없다 */
export const VIAS = ['link', 'ad', 'site', 'inapp'] as const
export function viaOf(f: From, ua: string): (typeof VIAS)[number] | null {
  const s = sourceOf(f, ua)
  return ['app', 'direct'].includes(s) ? null : s === 'mobiro_app' ? 'inapp' : f.click ? 'ad' : f.utm?.trim() ? 'link' : f.ref?.trim() ? 'site' : 'inapp'
}
/** 화면의 큰 묶음 */
export const SECTIONS: Record<PageName, string> = {
  home: 'look', price: 'look', guide: 'look', refund: 'look', reviews: 'look', example: 'look', showroom: 'look', legal: 'look', experts: 'expert', expert: 'expert', book: 'book', bookings: 'book', booking: 'book', reports: 'book', shared: 'book', me: 'me', support: 'me', notifications: 'me',
  pro_home: 'work', pro_bookings: 'work', pro_working: 'work', pro_inspect: 'work', pro_apply: 'join', pro_payouts: 'work', pro_profile: 'me', other: 'other',
}
/** 로그인하느라 다녀온 곳. 여기서 돌아온 것은 새로 들어온 것이 아니다 */
export const LOGIN_HOSTS = ['oauth.zaloapp.com', 'id.zalo.me', 'oauth.zalo.me']
export const DEVICES = ['phone', 'tablet', 'pc'] as const
export const osOf = (ua: string) => (/iphone|ipad|ipod/i.test(ua) ? 'ios' : /android/i.test(ua) ? 'android' : /windows/i.test(ua) ? 'windows' : /mac os/i.test(ua) ? 'mac' : /linux|cros/i.test(ua) ? 'linux' : 'other')
export const deviceOf = (ua: string): (typeof DEVICES)[number] => (/ipad|tablet|android(?!.*mobile)/i.test(ua) ? 'tablet' : /mobi|iphone|android/i.test(ua) ? 'phone' : 'pc')

/** 접속 주소로 짐작한 도시의 한국어 이름. 없는 곳은 온 그대로 보여 준다 */
export const CITY_KO: Record<string, string> = {
  'Ho Chi Minh City': '호찌민', Hanoi: '하노이', 'Da Nang': '다낭', Haiphong: '하이퐁', 'Hai Phong': '하이퐁', 'Can Tho': '껀터', 'Bien Hoa': '비엔호아', 'Thu Dau Mot': '투저우못', 'Vung Tau': '붕따우', 'Nha Trang': '냐짱', Hue: '후에', 'Da Lat': '달랏', 'Bac Ninh': '박닌', 'Thai Nguyen': '타이응우옌', Vinh: '빈', 'Quy Nhon': '꾸이년', 'Ha Long': '하롱',
  Seoul: '서울', Busan: '부산', Incheon: '인천', Daegu: '대구', Daejeon: '대전', Gwangju: '광주', Ulsan: '울산', Sejong: '세종', Suwon: '수원', Goyang: '고양', Yongin: '용인', Seongnam: '성남', Hwaseong: '화성', Bucheon: '부천', Ansan: '안산', Namyangju: '남양주', Anyang: '안양', Pyeongtaek: '평택', Siheung: '시흥', Paju: '파주', Gimpo: '김포', Uijeongbu: '의정부', Hanam: '하남', Gwangmyeong: '광명', Gunpo: '군포', Cheongju: '청주', Cheonan: '천안', Jeonju: '전주', Changwon: '창원', Gimhae: '김해', Pohang: '포항', Jeju: '제주', Chuncheon: '춘천', Wonju: '원주', Gangneung: '강릉',
}
export const cityKo = (s: string) => CITY_KO[s] ?? CITY_KO[s.replace(/-(si|gun|gu)$/i, '')] ?? s

/** 페이스북, 아마존, 구글 등의 큰 서버 시설이 있고 사는 사람은 적은 도시. 링크를 검사하는 프로그램이 보통 브라우저 이름으로 들어온다 */
export const SERVER_CITIES = ['US|Prineville', 'US|Forest City', 'US|Altoona', 'US|Los Lunas', 'US|Papillion', 'US|New Albany', 'US|Ashburn', 'US|Boardman', 'US|Council Bluffs', 'US|The Dalles', 'US|Moncks Corner', 'US|Lenoir', 'SE|Luleå', 'SE|Lulea', 'IE|Clonee', 'DK|Odense']
/** 접속 주소에 붙은 이름이 서버 시설의 것인지 */
export const isServerHost = (name: string) => /(^|\.)(fbsv\.net|tfbnw\.net|facebook\.com|amazonaws\.com|googleusercontent\.com|cloudapp\.(net|azure\.com)|linode(usercontent)?\.com|digitalocean\.com|ovh\.(net|ca|us)|your-server\.de|contaboserver\.net|vultr(usercontent)?\.com)$/i.test(name)
