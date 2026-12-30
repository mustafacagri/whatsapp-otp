import type { Dates } from '../../reports/period.ts'
import { addCounts } from '../../reports/stats.ts'
import type { ValueOf } from '../../shared/constants.ts'
import { WEEKDAYS } from '../../shared/time.ts'
import type { Counts, DayCounts } from '../../types.ts'
import type { View } from '../view.ts'

/** Up to how many days a chart has one bar for each, and up to how many one for each week. */
const MAX_DAYS = 31
const MAX_DAYS_IN_WEEKS = 183
const MONTH_LENGTH = 'YYYY-MM'.length
const UNIT = { DAY: 'day', WEEK: 'week', MONTH: 'month' } as const

/** One bar: a day, a week or a month. */
export interface Bucket {
  period: Dates
  counts: Counts
  text: string
  isDay: boolean
  /** Set on the last bar while its day is not over. */
  isUnfinished: boolean
}

type Unit = ValueOf<typeof UNIT>

export const unitFor = (count: number): Unit => {
  if (count <= MAX_DAYS) return UNIT.DAY

  return count <= MAX_DAYS_IN_WEEKS ? UNIT.WEEK : UNIT.MONTH
}

/** Weeks are counted back from the last day, so that the latest is a whole one. */
const keyOf = (unit: Unit, day: string, index: number, count: number): string => {
  if (unit === UNIT.DAY) return day

  if (unit === UNIT.MONTH) return day.slice(0, MONTH_LENGTH)

  return String(Math.floor((count - 1 - index) / WEEKDAYS))
}

export const bucketsOf = (view: View, days: readonly DayCounts[]): Bucket[] => {
  const unit = unitFor(days.length)
  const groups = Map.groupBy(days, (item, index) => keyOf(unit, item.day, index, days.length))

  const buckets = Array.from(groups.values(), group => {
    const [from = '', to = ''] = [group[0]?.day, group.at(-1)?.day]

    return {
      period: { from, to },
      counts: addCounts(group),
      text: unit === UNIT.MONTH ? view.month(from) : view.day(from),
      isDay: unit === UNIT.DAY,
      isUnfinished: to === view.today
    }
  })

  if (unit !== UNIT.MONTH) return buckets

  // A year would open with bare months before the first code, new or sent again; days and weeks keep their place.
  const first = buckets.findIndex(({ counts }) => counts.started > 0 || counts.attempted > 0)

  return first === -1 ? [] : buckets.slice(first)
}
