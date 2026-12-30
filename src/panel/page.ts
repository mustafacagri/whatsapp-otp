import { frozenAt, type CurrentContext } from '../options/settings.ts'
import { health } from '../reports/health.ts'
import { calendarOf, keptPart, type Period } from '../reports/period.ts'
import { stats } from '../reports/stats.ts'
import { ROUTE } from '../shared/constants.ts'
import { html, type Html } from './layout/html.ts'
import { ICON } from './layout/icons.ts'
import { journey } from './layout/journey.ts'
import { stateBadge } from './layout/marks.ts'
import { periodMenu } from './layout/period.ts'
import { shell, type Frame, type Section } from './layout/shell.ts'
import type { Look } from './layout/tools.ts'
import { healthBody, healthLead } from './pages/health.ts'
import { headline, overview, overviewFlow } from './pages/overview.ts'
import { findRecord, record, recordLead } from './pages/record.ts'
import { records } from './pages/records.ts'
import { pauseButton, settingsBody, settingsLead, type Rejected } from './pages/settings.ts'
import { listLink, maskedNumber, pageLink, panelQuery, PARAMETER, SAVED_VALUE, viewOf } from './view.ts'

/** The list, and a record that leads back to it. */
const HOLDS_PAGES: ReadonlySet<string> = new Set([ROUTE.RECORDS, ROUTE.RECORD])

/** Where a page of the dashboard is served. */
type PageRoute = Section | typeof ROUTE.RECORD

/** Which page somebody opens, and how. */
export interface PageRequest extends Look {
  route: PageRoute
  language: string
  /** Settings that were sent and not stored. */
  rejected: Rejected | null
}

interface Visit extends Frame {
  context: CurrentContext
  rejected: Rejected | null
}

/** The period, and the page as it is now. */
const controls = (
  { context, view, query }: Visit,
  linkFor: (period: Period) => string,
  refreshHref: string
): Html => html`
  <div class="controls">
    ${periodMenu(context, view, query, linkFor)}
    <a class="round" href="${refreshHref}" aria-label="${view.t('refresh')}">${ICON.REFRESH}</a>
  </div>
`

/** Its numbers are by whole days, so the whole history becomes the days that are complete, in every link too. */
const overviewPage = (asked: Visit): string => {
  const { context, view } = asked
  const query = { ...asked.query, period: keptPart(asked.query.period, view.historyDays) }
  const visit = { ...asked, query }
  const report = stats(context, query.period)

  const linkFor = (period: Period): string => pageLink(view, ROUTE.PANEL, { period })

  return shell(visit, {
    section: ROUTE.PANEL,
    name: view.t('overview'),
    ...headline(view, report),
    controls: controls(visit, linkFor, linkFor(query.period)),
    opening: overviewFlow(view, report, context.settings),
    body: overview(context, view, query, { health: visit.health, report })
  })
}

const recordsPage = (visit: Visit): string => {
  const { context, view, query } = visit

  return shell(visit, {
    section: ROUTE.RECORDS,
    name: view.t('list'),
    lead: view.t('list.lead'),
    controls: controls(visit, period => listLink(view, query, { period }), listLink(view, query, { page: query.page })),
    body: records(context, view, query)
  })
}

/** `null` when there is no such verification, or not any more. */
const recordPage = (visit: Visit): string | null => {
  const { context, view, query, address } = visit
  const item = findRecord(context, address.searchParams.get(PARAMETER.ID) ?? '')

  if (item === undefined) return null

  const { page, until } = query
  const name = maskedNumber(item.last4)

  return shell(visit, {
    section: ROUTE.RECORDS,
    name,
    title: html`
      ${name} ${stateBadge(view, item.state)}
    `,
    lead: recordLead(view, item),
    parent: html`
      <a class="back" href="${listLink(view, query, { page, until })}">${ICON.BACK} ${view.t('list')}</a>
    `,
    opening: journey(view, item),
    body: record(context, view, query, item)
  })
}

const healthPage = (visit: Visit): string => {
  const { view } = visit

  return shell(visit, {
    section: ROUTE.HEALTH,
    name: view.t('health'),
    lead: healthLead(view, visit.health),
    body: healthBody(view, visit.health)
  })
}

const settingsPage = (visit: Visit): string => {
  const { context, view, address, rejected } = visit
  const { settings } = context

  return shell(visit, {
    section: ROUTE.SETTINGS,
    name: view.t('settings'),
    lead: settingsLead(view, settings),
    controls: pauseButton(context, view),
    body: settingsBody(context, view, { rejected, isSaved: address.searchParams.get(PARAMETER.SAVED) === SAVED_VALUE })
  })
}

const PAGE_OF = {
  [ROUTE.PANEL]: overviewPage,
  [ROUTE.RECORDS]: recordsPage,
  [ROUTE.RECORD]: recordPage,
  [ROUTE.HEALTH]: healthPage,
  [ROUTE.SETTINGS]: settingsPage
} as const satisfies Record<PageRoute, (visit: Visit) => string | null>

export const isPageRoute = (route: string): route is PageRoute => Object.hasOwn(PAGE_OF, route)

/** `still` holds one moment, or a page opened at midnight would mix two days. `null` when there is no such page. */
export const panelPage = (still: CurrentContext, { route, language, ...request }: PageRequest): string | null => {
  const now = still.now()
  const view = viewOf(still, language)

  // The later pages of a list keep the calendar of its first one.
  const query = panelQuery(
    request.address.searchParams,
    (period, until = now) => calendarOf(HOLDS_PAGES.has(route) ? frozenAt(still, until) : still, period).length > 0,
    now
  )

  return PAGE_OF[route]({
    ...request,
    context: still,
    view,
    query,
    health: health(still),
    isTesting: still.isTesting
  })
}
