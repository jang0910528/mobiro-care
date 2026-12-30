// 화면 언어. 영어는 MOBIRO CHECK의 고객·전문가 화면에만 있고, 관리자와 Care는 베트남어와 한국어다
import names from './i18n/names.en.json' with { type: 'json' }

export const LANGS = ['vi', 'en', 'ko'] as const
export type Lang = (typeof LANGS)[number]
export const LANG_NAME: Record<Lang, string> = { vi: 'Tiếng Việt', en: 'English', ko: '한국어' }
export const LOCALE: Record<Lang, string> = { vi: 'vi-VN', en: 'en-GB', ko: 'ko-KR' }
/** 항목·지역·차급의 영어 이름은 베트남어 이름으로 찾는다. 관리자가 이름을 고치면 틀린 영어 대신 고친 베트남어가 나온다 */
export const inEnglish = (vi: string): string | undefined => (names as Record<string, string>)[vi]
export const say = (p: { ko: string; vi: string }, lang: Lang): string => (lang === 'en' ? inEnglish(p.vi) ?? p.vi : p[lang])
export const nameIn = (x: { name_ko: string; name_vi: string }, lang: Lang): string => say({ ko: x.name_ko, vi: x.name_vi }, lang)
