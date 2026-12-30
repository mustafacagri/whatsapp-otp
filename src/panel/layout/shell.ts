import { ROUTE } from '../../shared/constants.ts'
import type { Health } from '../../types.ts'
import { overallMark } from '../problems.ts'
import type { Theme } from '../theme.ts'
import type { MessageKey } from '../translate.ts'
import { pageLink, type PanelQuery, type View } from '../view.ts'
import { badge, flag, html, MARK, type Html, type Mark } from './html.ts'
import { ICON } from './icons.ts'
import { LOGO } from './logo.ts'
import { languageMenu, signOutButton, themeSwitch, type Look } from './tools.ts'

const CURRENT_PAGE = 'aria-current="page"'

const SECTIONS = [
  { route: ROUTE.PANEL, icon: ICON.OVERVIEW, name: 'overview' },
  { route: ROUTE.RECORDS, icon: ICON.RECORDS, name: 'list' },
  { route: ROUTE.HEALTH, icon: ICON.HEALTH, name: 'health' },
  { route: ROUTE.SETTINGS, icon: ICON.SETTINGS, name: 'settings' }
] as const satisfies readonly { route: string; icon: Html; name: MessageKey }[]

/** Where the link leads that spares a keyboard the whole menu. */
const CONTENT = 'content'

export type Section = (typeof SECTIONS)[number]['route']

interface Page {
  section: Section
  /** For the browser's tab. */
  name: string
  title?: Html | string
  /** What stands under the title. */
  lead: Html | string
  /** The page this one belongs to. */
  parent?: Html
  /** What stands opposite the title. */
  controls?: Html | null
  /** What the page opens with, in the same colours as the title. */
  opening?: Html | null
  body: Html
}

/** What every page has around it. */
interface Head {
  locale: string
  title: string
  stylePath: string
  theme?: Theme | null
}

export interface Frame extends Look {
  view: View
  query: PanelQuery
  health: Health
  isTesting: boolean
}

const statusText = ({ t }: View, { sendingPaused }: Health, mark: Mark): string => {
  if (sendingPaused) return t('status.paused')

  return mark === MARK.GOOD ? t('status.fine') : t('status.attention')
}

/** How sending and the webhook are doing, in one glance, leading to the details. */
const statusLink = (view: View, query: PanelQuery, health: Health): Html => {
  const mark = overallMark(view, health)

  return html`
    <a class="status" href="${pageLink(view, ROUTE.HEALTH, query)}">${badge(mark, statusText(view, health, mark))}</a>
  `
}

const topBar = (frame: Frame, section: Section): Html => {
  const { view, query, health } = frame
  const { t } = view

  const links = SECTIONS.filter(({ route }) => view.sendsCodes || route !== ROUTE.RECORDS).map(
    ({ route, icon, name }) => html`
      <a href="${pageLink(view, route, query)}" ${flag(CURRENT_PAGE, route === section)}>${icon} ${t(name)}</a>
    `
  )

  return html`
    <div class="top">
      <a class="brand" href="${pageLink(view, ROUTE.PANEL, query)}">
        ${LOGO}
        <span>${t('title')}</span>
      </a>
      <nav class="sections" aria-label="${t('sections')}">${links}</nav>
      <div class="tools">
        ${statusLink(view, query, health)}${languageMenu(view, frame)}${themeSwitch(view, frame)}${signOutButton(view, frame)}
      </div>
    </div>
  `
}

/** A whole document around `body`. */
export const page = ({ locale, title, stylePath, theme = null }: Head, body: Html): string => {
  const { value } = html`
    <!doctype html>
    <html lang="${locale}" data-theme="${theme}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>${title}</title>
        <link rel="stylesheet" href="${stylePath}" />
      </head>
      <body>
        ${body}
      </body>
    </html>
  `

  return value.trim()
}

/** A document of the dashboard, `name` before its title. */
export const panelDocument = (
  { view: { t, locale, pathTo }, theme }: Pick<Frame, 'theme' | 'view'>,
  name: string,
  body: Html
): string => page({ locale, title: `${name} · ${t('title')}`, stylePath: pathTo(ROUTE.STYLE), theme }, body)

export const shell = (frame: Frame, { section, name, title, lead, parent, controls, opening, body }: Page): string => {
  const { view, isTesting } = frame
  const { t, timeZone } = view

  const notice = html`
    <p class="notice">${t('testMode')}</p>
  `

  return panelDocument(
    frame,
    name,
    html`
      <a class="skip" href="#${CONTENT}">${t('skip')}</a>
      <div class="mast">
        ${isTesting ? notice : null}${topBar(frame, section)}
        <header id="${CONTENT}" tabindex="-1">
          <div>
            ${parent}
            <h1>${title ?? name}</h1>
            <p>${lead}</p>
          </div>
          ${controls}
        </header>
        ${opening}
      </div>
      <main>${body}</main>
      <footer>${t('timeZone', { zone: timeZone })}</footer>
    `
  )
}
