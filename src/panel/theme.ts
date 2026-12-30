import { cookieIn } from '../http/cookies.ts'
import type { ValueOf } from '../shared/constants.ts'

export const THEME = { LIGHT: 'light', DARK: 'dark' } as const
export const THEMES = Object.values(THEME)
export const THEME_COOKIE = 'theme'

export type Theme = ValueOf<typeof THEME>

/** What the reader chose, or `null` to follow their device. */
export const themeFor = (headers: Headers): Theme | null => {
  const chosen = cookieIn(headers, THEME_COOKIE)

  return THEMES.find(theme => theme === chosen) ?? null
}
