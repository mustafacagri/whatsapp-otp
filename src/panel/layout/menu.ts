import { flag, html, type Html } from './html.ts'
import { ICON } from './icons.ts'

export const CURRENT = 'aria-current="true"'

/** Read aloud between the name and what is chosen. */
const ANSWER_FOLLOWS = ':'

export interface Choice {
  text: string
  href: string
  isCurrent: boolean
  /** The language of the text, when it is not the page's. */
  language?: string
}

const languageFlag = (language: string | undefined): Html | null =>
  language === undefined
    ? null
    : html`
        lang="${language}"
      `

export const choiceLinks = (choices: readonly Choice[]): Html[] =>
  choices.map(
    ({ text, href, isCurrent, language }) => html`
      <a href="${href}" ${languageFlag(language)} ${flag(CURRENT, isCurrent)}>${text}</a>
    `
  )

/** Opens without a script. `name` says what is chosen, `chosen` what it is now. */
export const menu = (icon: Html, name: string, chosen: string, body: Html): Html => html`
  <details class="menu">
    <summary>
      ${icon}
      <span class="hidden">${name}${ANSWER_FOLLOWS}</span>
      ${chosen} ${ICON.OPEN}
    </summary>
    <div class="sheet">${body}</div>
  </details>
`
