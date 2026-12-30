import type { Context } from '../../options/settings.ts'
import { ROUTE } from '../../shared/constants.ts'
import { flag, html, INVALID } from '../layout/html.ts'
import { LOGO } from '../layout/logo.ts'
import { withCode } from '../layout/parts.ts'
import { panelDocument } from '../layout/shell.ts'
import { languageMenu, themeSwitch, type Look } from '../layout/tools.ts'
import { viewOf } from '../view.ts'

export const SIGN_IN_FIELD = { SECRET: 'given', WANTED: 'wanted' } as const
const WRONG_ID = 'wrong'
const WRONG = `${INVALID} aria-describedby="${WRONG_ID}"`

interface SignIn extends Look {
  language: string
  /** The page to open afterwards. */
  wanted: string
  isWrong: boolean
}

/** Shown in place of any page until the reader has signed in. Reads nothing from the database. */
export const signInPage = (context: Context, { language, wanted, isWrong, ...look }: SignIn): string => {
  const view = viewOf(context, language)
  const { t, pathTo } = view

  const wrong = html`
    <p class="wrong" id="${WRONG_ID}" role="alert">${t('signIn.wrong')}</p>
  `

  const body = html`
    <div class="door">
      <div class="tools">${languageMenu(view, look)}${themeSwitch(view, look)}</div>
      <main class="card">
        <p class="brand">
          ${LOGO}
          <span>${t('title')}</span>
        </p>
        <h1>${t('signIn')}</h1>
        <form method="post" action="${pathTo(ROUTE.SIGN_IN)}">
          <input type="hidden" name="${SIGN_IN_FIELD.WANTED}" value="${wanted}" />
          <label class="field">
            ${t('signIn.field')}
            <input
              type="password"
              name="${SIGN_IN_FIELD.SECRET}"
              autocomplete="current-password"
              required
              autofocus
              ${flag(WRONG, isWrong)} />
          </label>
          ${isWrong ? wrong : null}
          <button type="submit" class="primary">${t('signIn.button')}</button>
        </form>
        <p class="small">${withCode(t('signIn.hint'))}</p>
      </main>
    </div>
  `

  return panelDocument({ view, theme: look.theme }, t('signIn'), body)
}
