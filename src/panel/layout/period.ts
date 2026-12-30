import type { Context } from '../../options/settings.ts'
import { firstCreated } from '../../reports/list.ts'
import { hasDates, isEverything, keptPart, oldestDay, type Period } from '../../reports/period.ts'
import { localToday, utcDay, WEEKDAYS, YEAR_DAYS } from '../../shared/time.ts'
import { hiddenFields, PARAMETER, type PanelQuery, type View } from '../view.ts'
import { html, type Html } from './html.ts'
import { ICON } from './icons.ts'
import { choiceLinks, menu, type Choice } from './menu.ts'

/** What people compare most: today, and about a week, a month, a quarter and a year. */
const LAST_DAYS = Object.values({ today: 1, week: WEEKDAYS, month: 30, quarter: 90, year: YEAR_DAYS })

/** What the form asks for, and the place in the list, which other dates make meaningless. */
const ASKED = [PARAMETER.DAYS, PARAMETER.FROM, PARAMETER.TO, PARAMETER.PAGE, PARAMETER.UNTIL]
const YEAR_LENGTH = 'YYYY'.length
const JANUARY_FIRST = '-01-01'
const DECEMBER_LAST = '-12-31'
const NO_DATES = { from: '', to: '' }

const yearOf = (year: string): Period => ({ from: `${year}${JANUARY_FIRST}`, to: `${year}${DECEMBER_LAST}` })

const isSame = (one: Period, other: Period): boolean =>
  hasDates(one)
    ? hasDates(other) && one.from === other.from && one.to === other.to
    : !hasDates(other) && one.days === other.days

const lastText = ({ t }: View, days: number): string => (days === 1 ? t('period.today') : t('period.last', { days }))

const periodText = (view: View, period: Period): string => {
  if (isEverything(period)) return view.t('period.all')

  if (!hasDates(period)) return lastText(view, period.days)

  const { from, to } = period
  const year = from.slice(0, YEAR_LENGTH)

  return isSame(period, yearOf(year)) ? year : view.dates(from, to)
}

/** The years since the first code that is still kept, the latest first. */
const yearsIn = (context: Context, today: number): string[] => {
  const first = firstCreated(context)
  const latest = new Date(today).getUTCFullYear()
  const firstDay = first === null ? today : localToday(first, context.settings.timeZone)
  const earliest = new Date(Math.max(firstDay, oldestDay(context))).getUTCFullYear()

  return Array.from({ length: Math.max(latest - earliest, 0) + 1 }, (_, index) => String(latest - index))
}

/** The part of the period that the fields can hold: a year may begin before the oldest kept day or end after today. */
const datesWithin = ({ period }: PanelQuery, min: string, max: string): typeof NO_DATES => {
  if (!hasDates(period) || period.to < min || period.from > max) return NO_DATES

  const { from, to } = period

  return { from: from < min ? min : from, to: to > max ? max : to }
}

const datesForm = (context: Context, { t, today: max }: View, query: PanelQuery): Html => {
  const min = utcDay(oldestDay(context))
  const { from, to } = datesWithin(query, min, max)

  const dateField = (label: string, name: string, value: string): Html => html`
    <label class="field">
      ${label}
      <input type="date" name="${name}" min="${min}" max="${max}" value="${value}" required />
    </label>
  `

  return html`
    <form method="get">
      ${hiddenFields(query, ASKED)}
      ${dateField(t('period.from'), PARAMETER.FROM, from)}${dateField(t('period.to'), PARAMETER.TO, to)}
      <button type="submit">${t('period.show')}</button>
    </form>
  `
}

/** The last days, a year, or any dates that are still kept. */
export const periodMenu = (
  context: Context,
  view: View,
  query: PanelQuery,
  linkFor: (period: Period) => string
): Html => {
  const { settings } = context
  const today = localToday(view.now, settings.timeZone)
  const current = isEverything(query.period) ? query.period : keptPart(query.period, settings.historyDays)

  const choiceOf = (period: Period): Choice => ({
    text: periodText(view, period),
    href: linkFor(period),
    isCurrent: isSame(period, current)
  })

  const recent = LAST_DAYS.filter(days => days <= settings.historyDays).map(days => choiceOf({ days }))
  const years = yearsIn(context, today).map(year => choiceOf(yearOf(year)))

  return menu(
    ICON.CALENDAR,
    view.t('period'),
    periodText(view, current),
    html`
      <nav aria-label="${view.t('period')}">${choiceLinks(recent)}</nav>
      <nav class="years" aria-label="${view.t('period.years')}">${choiceLinks(years)}</nav>
      ${datesForm(context, view, query)}
    `
  )
}
