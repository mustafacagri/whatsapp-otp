import type { Panel } from '../../options/settings.ts'
import { ROUTE } from '../../shared/constants.ts'
import { languagesOf } from '../language.ts'
import { THEME, THEMES, type Theme } from '../theme.ts'
import { baseOf } from '../translate.ts'
import { languageNamer, PARAMETER, type View } from '../view.ts'
import { html, type Html } from './html.ts'
import { ICON } from './icons.ts'
import { choiceLinks, menu } from './menu.ts'

const THEME_ICON = { [THEME.LIGHT]: ICON.SUN, [THEME.DARK]: ICON.MOON } as const satisfies Record<Theme, Html>

/** How one reader sees the panel, and the page they are on. */
export interface Look {
  panel: Panel
  /** `null` while it follows the device. */
  theme: Theme | null
  /** Where the page is, or the one it stands in for. */
  address: URL
}

/** The same page, with one parameter set. */
export const withParameter = ({ pathname, searchParams }: URL, name: string, value: string): string => {
  const next = new URLSearchParams(searchParams)

  next.set(name, value)

  return `${pathname}?${next.toString()}`
}

/** Room is short where the menus stand. */
const shortName = (locale: string): string => baseOf(locale).toUpperCase()

const ownName = (language: string): string => languageNamer(language)(language)

/** Each language is written in itself, for whoever does not read the current one. */
export const languageMenu = ({ t, locale }: View, { panel, address }: Look): Html => {
  const choices = languagesOf(panel).map(language => ({
    text: ownName(language),
    href: withParameter(address, PARAMETER.LOCALE, language),
    isCurrent: language === locale,
    language
  }))

  return menu(
    ICON.LANGUAGE,
    t('language'),
    shortName(locale),
    html`
      <nav aria-label="${t('language')}">${choiceLinks(choices)}</nav>
    `
  )
}

/** Leads to the other theme. Only the reader's device knows which one it shows, so the page has both and hides one. */
const themeLink = ({ t }: View, { address }: Look, theme: Theme): Html => {
  const name = t(`theme.${theme}`)

  return html`
    <a
      class="round to-${theme}"
      href="${withParameter(address, PARAMETER.THEME, theme)}"
      aria-label="${name}"
      title="${name}">
      ${THEME_ICON[theme]}
    </a>
  `
}

export const themeSwitch = (view: View, look: Look): Html[] => THEMES.map(theme => themeLink(view, look, theme))

/** Only where the panel has its own sign-in. */
export const signOutButton = ({ t, pathTo }: View, { panel }: Look): Html | null => {
  if (panel.password === undefined) return null

  return html`
    <form method="post" action="${pathTo(ROUTE.SIGN_OUT)}">
      <button type="submit" class="round" aria-label="${t('signOut')}" title="${t('signOut')}">${ICON.LEAVE}</button>
    </form>
  `
}
