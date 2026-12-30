import type { Context } from '../options/settings.ts'
import { DAY_MS, daysBetween, localToday, startOfDay, utcDay, type Day, type Range } from '../shared/time.ts'

const FROM = 'from'

/** All that is not deleted yet, which is more than the days that are complete. */
export const WHOLE_HISTORY = { days: Infinity } as const satisfies Period
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/** The days from one to another, written as `2026-12-27`. */
export interface Dates {
  from: string
  to: string
}

/** The last so many days, today included, or dates. */
export type Period = Dates | { days: number }

/** Every time zone's part of the calendar is written as if it were UTC, so days are whole multiples of `DAY_MS`. */
const midnightOf = (day: string): number | undefined => {
  if (!ISO_DAY.test(day)) return undefined

  const at = Date.parse(day)

  // February 30 is not a day, although some would read it as March 2.
  return Number.isNaN(at) || utcDay(at) !== day ? undefined : at
}

/** The oldest day whose verifications are all still there. */
export const oldestDay = ({ settings, now }: Context): number =>
  localToday(now(), settings.timeZone) - (settings.historyDays - 1) * DAY_MS

/** What began before it is deleted: `historyDays` times 24 hours, or more where a day was longer, so no day is halved. */
export const historyStart = (context: Context): number => {
  const { historyDays, timeZone } = context.settings

  return Math.min(context.now() - historyDays * DAY_MS, startOfDay(oldestDay(context), timeZone))
}

/** Whether a period is given by its dates. */
export const hasDates = (period: Period): period is Dates => FROM in period

/** Whether a period is the whole history, and not merely as many days. */
export const isEverything = (period: Period): boolean => !hasDates(period) && period.days === WHOLE_HISTORY.days

/** The same period, counting no more days than are kept. Dates stay as they were asked for. */
export const keptPart = (period: Period, historyDays: number): Period =>
  hasDates(period) ? period : { days: Math.min(period.days, historyDays) }

const boundsOf = (period: Period, today: number): [number, number] | undefined => {
  if (!hasDates(period)) return [today - (period.days - 1) * DAY_MS, today]

  const [first, last] = [midnightOf(period.from), midnightOf(period.to)]

  return first === undefined || last === undefined || last < first ? undefined : [first, last]
}

/** The days of a period that have come and are not deleted yet, oldest first; none when the period is not valid. */
export const calendarOf = (context: Context, period: Period): Day[] => {
  const { timeZone } = context.settings
  const today = localToday(context.now(), timeZone)
  const bounds = boundsOf(period, today)

  if (bounds === undefined) return []

  const [first, last] = bounds

  return daysBetween(Math.max(first, oldestDay(context)), Math.min(last, today), timeZone)
}

/** As many days, just before these; `null` when some of them are deleted already. */
export const calendarBefore = (context: Context, days: readonly Day[]): Day[] | null => {
  const [first] = days

  if (first === undefined) return null

  const end = Date.parse(first.day)
  const start = end - days.length * DAY_MS

  return start < oldestDay(context) ? null : daysBetween(start, end - DAY_MS, context.settings.timeZone)
}

export const wholeRange = (days: readonly Day[], now: number): Range => ({
  from: days[0]?.from ?? now,
  to: days.at(-1)?.to ?? now
})
