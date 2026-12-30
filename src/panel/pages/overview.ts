import type { CurrentContext, Settings } from '../../options/settings.ts'
import { list } from '../../reports/list.ts'
import { calendarOf, wholeRange } from '../../reports/period.ts'
import { ROUTE } from '../../shared/constants.ts'
import { sumOf, wholePercent } from '../../shared/numbers.ts'
import type { Health, InboundCounts, Stats } from '../../types.ts'
import { chartCard } from '../charts/chart.ts'
import { flow } from '../charts/flow.ts'
import { rhythmCard } from '../charts/rhythm.ts'
import { sharesCard } from '../charts/shares.ts'
import { badge, html, MARK, type Html } from '../layout/html.ts'
import { card, factList } from '../layout/parts.ts'
import { noneYet, recordTable } from '../layout/table.ts'
import { currentProblems, failureTitle, problemMark, problemText, unexplainedFailure } from '../problems.ts'
import { listLink, NO_FILTERS, pageLink, type PanelQuery, type View } from '../view.ts'
import { figures } from './figures.ts'

const RECENT_ROWS = 6
const BETTER = 'better'
const WORSE = 'worse'

/** A smaller change gets no colour. */
const NOTABLE_POINTS = 2

/** How the share verified moved against as many days before. */
const changeNote = ({ t, signed }: View, { totals, previous, days }: Stats): Html | null => {
  if (previous === null || previous.started === 0) return null

  // Rounded once, at the end: two rounded shares can differ by a point where the shares themselves hardly do.
  const points = wholePercent(
    totals.verified * previous.started - previous.verified * totals.started,
    totals.started * previous.started
  )

  const isOneDay = days.length === 1

  if (points === 0)
    return html`
      <span>${isOneDay ? t('change.same.one') : t('change.same', { days: days.length })}</span>
    `

  const text = isOneDay
    ? t('change.points.one', { points: signed(points) })
    : t('change.points', { points: signed(points), days: days.length })

  if (Math.abs(points) < NOTABLE_POINTS)
    return html`
      <span>${text}</span>
    `

  return html`
    <span class="${points > 0 ? BETTER : WORSE}">${text}</span>
  `
}

/** The one number this is all about, whichever way people proved theirs. */
export const headline = (view: View, report: Stats): { title: Html | string; lead: Html | string } => {
  const { t, percent } = view
  const ways = [view.sendsCodes ? report.totals : null, report.inbound].filter(way => way !== null)
  const started = sumOf(ways.map(way => way.started))
  const verified = sumOf(ways.map(way => way.verified))

  if (started === 0) return { title: t('chart.empty'), lead: view.sendsCodes ? t('list.hint') : t('inbound.empty') }

  return {
    title: html`
      <span class="share">${percent(verified, started)}</span>
      ${t('headline')}
    `,
    lead: html`
      ${t('headline.note', { verified, started })} ${report.inbound === null ? changeNote(view, report) : null}
    `
  }
}

export const overviewFlow = (view: View, report: Stats, settings: Settings): Html | null =>
  report.totals.started === 0 || !view.sendsCodes ? null : flow(view, report, settings.webhook !== undefined)

/** What somebody has to look at now, before any number. */
const alerts = (view: View, query: PanelQuery, health: Health): Html | null => {
  const { t } = view

  // One for each kind: every language of a template can have the same problem.
  const kinds = Map.groupBy(currentProblems(view, health), ({ type }) => type)

  const problems = [...kinds.values()].flatMap(([problem]) =>
    problem === undefined ? [] : [badge(problemMark(view, health, problem), problemText(view, problem))]
  )

  const failure = unexplainedFailure(view, health)

  const items = [
    health.webhookSilent && badge(MARK.BAD, t('check.webhook.silent')),
    ...problems,
    failure !== null && badge(MARK.WARNING, failureTitle(view, failure))
  ].filter(item => item !== false)

  if (items.length === 0) return null

  return html`
    <section class="card alerts" aria-label="${t('status.attention')}">
      ${items}
      <a href="${pageLink(view, ROUTE.HEALTH, query)}">${t('alerts.more')}</a>
    </section>
  `
}

const recentCard = (context: CurrentContext, view: View, query: PanelQuery): Html => {
  const { t } = view
  const { from, to } = wholeRange(calendarOf(context, query.period), view.now)
  const unfiltered = { ...NO_FILTERS, period: query.period }
  const { items } = list(context, { limit: RECENT_ROWS, since: from, until: to - 1 })

  if (items.length === 0) return card(t('recent'), noneYet(view))

  const note = html`
    <a href="${listLink(view, unfiltered, {})}">${t('recent.all')}</a>
  `

  return card(t('recent'), recordTable(view, unfiltered, items), { note })
}

/** How many numbers were proven by a message of the visitor, and what kept the others. */
const inboundCard = ({ t, number }: View, { started, verified, otherNumber, hiddenNumber }: InboundCounts): Html =>
  card(
    t('inbound'),
    factList([
      { name: t('inbound.started'), value: number(started) },
      { name: t('inbound.verified'), value: number(verified) },
      { name: t('inbound.otherNumber'), value: number(otherNumber) },
      { name: t('inbound.hiddenNumber'), value: number(hiddenNumber) }
    ])
  )

const codeCards = (context: CurrentContext, view: View, query: PanelQuery, report: Stats): Html => html`
  ${figures(view, report)}
  <div class="grid">${chartCard(view, report)}${rhythmCard(view, report)}</div>
  ${sharesCard(view, query, report)} ${recentCard(context, view, query)}
`

export const overview = (
  context: CurrentContext,
  view: View,
  query: PanelQuery,
  { health, report }: { health: Health; report: Stats }
): Html => html`
  ${alerts(view, query, health)} ${report.inbound === null ? null : inboundCard(view, report.inbound)}
  ${view.sendsCodes ? codeCards(context, view, query, report) : null}
`
