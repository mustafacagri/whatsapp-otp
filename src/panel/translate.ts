import { LOG_PREFIX } from '../shared/constants.ts'
import {
  hasLooseBrace,
  placeholdersIn,
  translationsOf,
  translator,
  type PartialTranslation,
  type Placeholder,
  type TranslateOf,
  type Translation
} from '../shared/i18n.ts'
import { en } from './locales/en.ts'
import { tr } from './locales/tr.ts'

/** The languages that come with the package. */
export const PANEL_MESSAGES = { en, tr } as const satisfies Record<string, Messages>
export const DEFAULT_LANGUAGE = 'en'

/** Your own texts for one language of the panel. TypeScript refuses an unknown key or `{placeholder}`. */
export const panelMessages = translationsOf<typeof en>()
const TEXTS = new Map<string, string>(Object.entries(en))
const BUILT_IN = new Map<string, Messages>(Object.entries(PANEL_MESSAGES))

export type MessageKey = keyof typeof en

/** A text without a `{placeholder}`, which needs nothing filled in. */
export type PlainKey = {
  [Key in MessageKey]: [Placeholder<(typeof en)[Key]>] extends [never] ? Key : never
}[MessageKey]

export type Messages = Translation<typeof en>

export type PanelMessages = PartialTranslation<typeof en>

export type Translate = TranslateOf<typeof en>

/** Your own texts, by language. */
type OwnTexts = Readonly<Record<string, PanelMessages>>

/**
 * Notices a wrong placeholder when the site starts, not when somebody reads the page. An unknown key is only a warning: it
 * may be a text that an older version had, and that must not stop a site.
 */
export const assertMessages = (language: string, own: PanelMessages): void => {
  const where = `\`panel.messages.${language}\``

  for (const [key, message] of Object.entries<unknown>(own)) {
    const original = TEXTS.get(key)

    if (original === undefined) {
      console.warn(LOG_PREFIX, `${where} has a text named ${key}, which the dashboard does not use`)
      continue
    }

    if (message === undefined || typeof message === 'function') continue

    if (typeof message !== 'string') throw new TypeError(`${where}: ${key} must be a text or a function`)

    const allowed = placeholdersIn(original)
    const wrong = placeholdersIn(message).find(placeholder => !allowed.includes(placeholder))

    if (wrong !== undefined) throw new TypeError(`${where}: ${key} cannot use ${wrong}`)

    if (hasLooseBrace(message)) throw new TypeError(`${where}: ${key} has a brace that belongs to no placeholder`)
  }
}

const givenIn = (own: PanelMessages | undefined): PanelMessages =>
  Object.fromEntries(Object.entries(own ?? {}).filter(([, message]) => message !== undefined))

/** The language without its country. */
export const baseOf = (tag: string): string => new Intl.Locale(tag).language

/** Your texts for a language: those of exactly this one, over those without a country. */
const ownTexts = (locale: string, own: OwnTexts): PanelMessages => ({
  ...givenIn(own[baseOf(locale)]),
  ...givenIn(own[locale])
})

/** Whether a page in this language would have any text in it. */
export const hasTexts = (locale: string, own: OwnTexts): boolean =>
  BUILT_IN.has(baseOf(locale)) || Object.keys(ownTexts(locale, own)).some(key => Object.hasOwn(en, key))

/** Your own texts first, then the package's in the same language, then English. */
export const panelTranslator = (locale: string, own: OwnTexts = {}): Translate => {
  const given = ownTexts(locale, own) as Partial<Messages>

  return translator<typeof en>(locale, { ...en, ...BUILT_IN.get(baseOf(locale)), ...given })
}
