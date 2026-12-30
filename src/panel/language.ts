import { cookieIn } from '../http/cookies.ts'
import { canonicalOf, isLocale, type Panel } from '../options/settings.ts'
import { HEADER } from '../shared/constants.ts'
import { baseOf, DEFAULT_LANGUAGE, PANEL_MESSAGES } from './translate.ts'

export const LANGUAGE_COOKIE = 'language'
const PREFERENCE_GAP = ','
const WEIGHT = ';'

/** As browsers write it: from 0 to 1, with up to three digits after the point. */
const WEIGHT_TEXT = /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/i
const DEFAULT_WEIGHT = 1

/** What the reader can choose from: the panel's own language first, then the ones you added and the package's. */
export const languagesOf = ({ locale, messages }: Panel): string[] => {
  const own = [...(locale === undefined ? [] : [locale]), ...Object.keys(messages)]
  const covered = new Set(own.map(baseOf))

  return [...new Set([...own, ...Object.keys(PANEL_MESSAGES).filter(tag => !covered.has(tag))])]
}

/** An entry that is not written as it should be counts for nothing. */
const weightOf = (text: string | undefined): number =>
  text === undefined ? DEFAULT_WEIGHT : Number(WEIGHT_TEXT.exec(text)?.[1] ?? 0)

/** With what it usually leaves out: `zh-TW` is written in other characters than `zh`. */
const scriptOf = (tag: string): string | undefined => new Intl.Locale(tag).maximize().script

/** Exactly this one, or else the same language, best in the same script. */
const closestTo = (tag: string, languages: readonly string[]): string | undefined => {
  const related = languages.filter(language => baseOf(language) === baseOf(tag))

  return (
    related.find(language => language === tag) ??
    related.find(language => scriptOf(language) === scriptOf(tag)) ??
    related[0]
  )
}

/** The closest to what the browser asks for, which may give each language a weight. */
const preferred = (header: string, languages: readonly string[]): string | undefined => {
  const wanted = header
    .split(PREFERENCE_GAP)
    .map(entry => {
      const [tag = '', weight] = entry.split(WEIGHT).map(part => part.trim())

      return { tag, weight: weightOf(weight) }
    })
    .filter(({ tag, weight }) => isLocale(tag) && weight > 0)
    .toSorted((one, other) => other.weight - one.weight)
    .map(({ tag }) => canonicalOf(tag))

  return wanted.map(tag => closestTo(tag, languages)).find(found => found !== undefined)
}

/** What the reader chose before, then what you set, then what the browser prefers, then the English there is. */
export const languageFor = (panel: Panel, headers: Headers): string => {
  const languages = languagesOf(panel)
  const cookie = cookieIn(headers, LANGUAGE_COOKIE) ?? ''
  const remembered = isLocale(cookie) ? canonicalOf(cookie) : null
  const chosen = languages.find(language => language === remembered)

  return (
    chosen ??
    panel.locale ??
    preferred(headers.get(HEADER.ACCEPT_LANGUAGE) ?? '', languages) ??
    closestTo(DEFAULT_LANGUAGE, languages) ??
    DEFAULT_LANGUAGE
  )
}
