import { inspect } from 'node:util'
import { CODE_DIGITS } from '../options/policy.ts'
import { html, MARK, type Html } from '../panel/layout/html.ts'
import { LOGO } from '../panel/layout/logo.ts'
import { page } from '../panel/layout/shell.ts'
import type { ValueOf } from '../shared/constants.ts'
import { EXAMPLE_PHONE } from '../shared/phone.ts'
import { ACTION, FIELD, SCREEN, type DemoSession } from './session.ts'
import type { DemoLanguage, TranslateDemo } from './texts.ts'

interface DemoView {
  language: DemoLanguage
  t: TranslateDemo
  session: DemoSession
  /** The code on the visitor's phone, if a message arrived. */
  received: string | null
  panelPath: string
  stylePath: string
}

const noteOf = ({ note }: DemoSession): Html | null =>
  note &&
  html`
    <p class="alert ${note.tone}" role="status">${note.text}</p>
  `

const action = (name: string): Html => html`
  <input type="hidden" name="${FIELD.ACTION}" value="${name}" />
`

const button = (name: string, text: string): Html => html`
  <form method="post">
    ${action(name)}
    <button type="submit">${text}</button>
  </form>
`

const phoneScreen = ({ t, session }: DemoView): Html => html`
  <h1>${t('phone.title')}</h1>
  ${noteOf(session)}
  <form method="post">
    ${action(ACTION.START)}
    <label>
      ${t('phone.label')}
      <input name="${FIELD.PHONE}" type="tel" autocomplete="off" value="${session.phone || EXAMPLE_PHONE}" required />
    </label>
    <button type="submit">${t('phone.button')}</button>
  </form>
  <p class="small">${t('phone.hint')}</p>
`

const codeScreen = ({ t, session }: DemoView): Html => html`
  <h1>${t('code.title')}</h1>
  <p class="muted">
    ${t('code.sentTo')}
    <strong>${session.phone}</strong>
  </p>
  ${noteOf(session)}
  <form method="post">
    ${action(ACTION.CHECK)}
    <label>
      ${t('code.label', { digits: CODE_DIGITS })}
      <input name="${FIELD.CODE}" inputmode="numeric" autocomplete="one-time-code" required autofocus />
    </label>
    <button type="submit">${t('code.button')}</button>
  </form>
  <div class="others">${button(ACTION.RESEND, t('code.resend'))}${button(ACTION.CHANGE, t('code.change'))}</div>
`

const doneScreen = ({ t, session, panelPath }: DemoView): Html => html`
  <h1>
    <span aria-hidden="true">${MARK.GOOD.sign}</span>
    ${t('done.title')}
  </h1>
  <p class="muted">${t('done.text')}</p>
  <p class="proven">${session.phone}</p>
  <p><a href="${panelPath}">${t('done.next')}</a></p>
  <div class="others">${button(ACTION.RESET, t('done.again'))}</div>
`

const SCREENS = {
  [SCREEN.PHONE]: phoneScreen,
  [SCREEN.CODE]: codeScreen,
  [SCREEN.DONE]: doneScreen
} as const satisfies Record<ValueOf<typeof SCREEN>, (view: DemoView) => Html>

const device = ({ t, received }: DemoView): Html => {
  const message = html`
    <div class="message">
      <p>
        <strong>${received}</strong>
        ${t('device.message')}
      </p>
      <div class="copy" aria-hidden="true">${t('device.copy')}</div>
    </div>
  `

  const waiting = html`
    <p class="empty">${t('device.waiting')}</p>
  `

  return html`
    <aside class="device">
      <div class="display">
        <div class="sender">${LOGO} ${t('shop')}</div>
        ${received === null ? waiting : message}
      </div>
    </aside>
  `
}

const callCard = ({ t, session }: DemoView): Html | null =>
  session.call &&
  html`
    <section class="card call">
      <h2>${t('call')}</h2>
      <pre>${session.call.code}</pre>
      <pre>${inspect(session.call.answer)}</pre>
    </section>
  `

export const demoPage = (view: DemoView): string => {
  const { language, t, session, panelPath, stylePath } = view

  return page(
    { locale: language, title: t('phone.title'), stylePath },
    html`
      <div class="top">
        <p class="notice">${t('demo')}</p>
        <a class="open-panel" href="${panelPath}">${t('dashboard')} →</a>
      </div>
      <main>
        <div class="site">
          <section class="card browser">
            <div class="bar">${LOGO} ${t('shop')}</div>
            <div class="screen">${SCREENS[session.screen](view)}</div>
          </section>
          ${callCard(view)}
        </div>
        ${device(view)}
      </main>
    `
  )
}
