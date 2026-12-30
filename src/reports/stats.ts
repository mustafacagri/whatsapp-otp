import { inboundIn } from '../codes/inbound.ts'
import { preventedIn } from '../codes/prevented.ts'
import { todayIn } from '../codes/quota.ts'
import { DELIVERED, DELIVERY_FAILED } from '../codes/received.ts'
import type { Context, CurrentContext, Settings } from '../options/settings.ts'
import { assertPositive, assertValid } from '../shared/assert.ts'
import { METHOD, WITHHELD } from '../shared/constants.ts'
import { sumOf } from '../shared/numbers.ts'
import {
  DAY_MS,
  HOUR_MS,
  hourAt,
  HOURS_PER_DAY,
  localToday,
  MINUTE_MS,
  utcDay,
  WEEKDAYS,
  type Day,
  type Range
} from '../shared/time.ts'
import { numberIn, textIn, totalIn } from '../storage/database.ts'
import { COLUMN, sqlList } from '../storage/schema.ts'
import type { Counts, Price, Share, Stats, StatsOptions, TimeToVerify } from '../types.ts'
import { outcomesIn } from './outcomes.ts'
import { calendarBefore, calendarOf, wholeRange, type Period } from './period.ts'
import { STARTED_IN_RANGE } from './state.ts'

/** How many of the most frequent names or reasons a report lists. */
const MOST_FREQUENT = 10
const MEDIAN = 0.5
const NINE_IN_TEN = 0.9
const DEFAULT_DAYS = 30
const SENT_IN_RANGE = 'd.reserved >= $from AND d.reserved < $to'

const COUNT_VERIFICATIONS = `
  SELECT count(*) AS started, count(verified_at) AS verified, count(reported_at) AS reported,
    count(cancelled_at) AS cancelled
  FROM verification v WHERE ${STARTED_IN_RANGE}`

const WITHHELD_LIST = sqlList(Object.values(WITHHELD))

/** What was verified, from the quickest; one row tells how long the share before it took at most. */
const SELECT_NTH_QUICKEST = `
  SELECT v.verified_at - v.created AS took FROM verification v
  WHERE ${STARTED_IN_RANGE} AND v.verified_at IS NOT NULL
  ORDER BY took LIMIT 1 OFFSET $skip`

/** How many asked in each hour since a day began. */
const COUNT_HOURS = `
  SELECT CAST((v.created - $from) / $step AS INTEGER) AS hour, count(*) AS times
  FROM verification v WHERE ${STARTED_IN_RANGE}
  GROUP BY 1`

/** Clocks change at a quarter of an hour: in Chatham at a quarter to three. */
const QUARTER_MINUTES = 15
const QUARTER_HOUR_MS = QUARTER_MINUTES * MINUTE_MS

const countWhere = (condition: string): string => `coalesce(sum(${condition}), 0)`

const COUNT_DISPATCHES = `
  SELECT count(*) AS attempted, count(wamid_mac) AS accepted,
    ${countWhere(`refusal NOT IN (${WITHHELD_LIST})`)} AS rejected,
    ${countWhere('wamid_mac IS NULL AND refusal IS NULL')} AS unknown,
    ${countWhere(`refusal IN (${WITHHELD_LIST})`)} AS withheld,
    ${countWhere(DELIVERED)} AS delivered,
    ${countWhere(DELIVERY_FAILED)} AS failed
  FROM dispatch d WHERE d.vid IS NOT NULL AND ${SENT_IN_RANGE}`

const countBy = (column: string): string => `
  SELECT v.${column} AS name, count(*) AS started, count(v.verified_at) AS verified
  FROM verification v WHERE ${STARTED_IN_RANGE}
  GROUP BY v.${column} ORDER BY started DESC, name LIMIT ${MOST_FREQUENT}`

const COUNT_BY = { PURPOSE: countBy(COLUMN.PURPOSE), LANGUAGE: countBy(COLUMN.LANGUAGE) } as const

/** Names every count once; whatever builds or adds counts goes through here. */
const countsOf = (read: (name: keyof Counts) => number): Counts => ({
  started: read(COLUMN.STARTED),
  verified: read(COLUMN.VERIFIED),
  reported: read(COLUMN.REPORTED),
  cancelled: read(COLUMN.CANCELLED),
  attempted: read(COLUMN.ATTEMPTED),
  accepted: read(COLUMN.ACCEPTED),
  rejected: read(COLUMN.REJECTED),
  unknown: read(COLUMN.UNKNOWN),
  withheld: read(COLUMN.WITHHELD),
  delivered: read(COLUMN.DELIVERED),
  failed: read(COLUMN.FAILED)
})

const countsIn = ({ db }: Context, { from, to }: Range): Counts => {
  const row = { ...db.get(COUNT_VERIFICATIONS, { from, to }), ...db.get(COUNT_DISPATCHES, { from, to }) }

  return countsOf(name => totalIn(row, name))
}

/** While messages are out and none is known to have arrived, nobody knows. That is not the same as none. */
const isDeliveryKnown = ({ accepted, delivered, failed, unknown }: Counts): boolean =>
  delivered > 0 || (unknown === 0 && accepted === failed)

const estimateOf = ({ webhook, pricePerMessage }: Settings, totals: Counts): Price | null | undefined => {
  if (webhook === undefined || pricePerMessage === undefined) return undefined

  const { amount, currency } = pricePerMessage

  return isDeliveryKnown(totals) ? { amount: totals.delivered * amount, currency } : null
}

/** All counts of the days together. */
export const addCounts = (days: readonly Counts[]): Counts => countsOf(name => sumOf(days.map(day => day[name])))

const nthQuickest = ({ db }: Context, range: Range, verified: number, share: number): number =>
  totalIn(db.get(SELECT_NTH_QUICKEST, { ...range, skip: Math.ceil(verified * share) - 1 }), COLUMN.TOOK)

const timeToVerifyIn = (context: Context, range: Range, verified: number): TimeToVerify | null => {
  if (verified === 0) return null

  return {
    median: nthQuickest(context, range, verified, MEDIAN),
    nineInTen: nthQuickest(context, range, verified, NINE_IN_TEN)
  }
}

const sharesIn = ({ db }: Context, sql: string, { from, to }: Range): Share[] =>
  db.all(sql, { from, to }).map(row => ({
    name: textIn(row, COLUMN.NAME),
    started: numberIn(row, COLUMN.STARTED),
    verified: numberIn(row, COLUMN.VERIFIED)
  }))

/** Monday is the first row, whatever the day a period begins with. */
const weekdayOf = ({ day }: Day): number => (new Date(day).getUTCDay() + WEEKDAYS - 1) % WEEKDAYS

/** The requests of a day by the hour on the wall clock, which on the day it changes is not the time since midnight. */
const hoursIn = ({ db, settings }: Context, { from, to }: Range): { hour: number; times: number }[] => {
  const isUsual = to - from === DAY_MS
  const step = isUsual ? HOUR_MS : QUARTER_HOUR_MS

  return db.all(COUNT_HOURS, { from, to, step }).map(row => {
    const steps = numberIn(row, COLUMN.HOUR)

    return {
      hour: isUsual ? steps : hourAt(from + steps * step, settings.timeZone),
      times: numberIn(row, COLUMN.TIMES)
    }
  })
}

const byHourIn = (context: Context, days: readonly Day[]): number[][] => {
  const week = Array.from({ length: WEEKDAYS }, () => new Map<number, number>())

  for (const day of days) {
    const hours = week[weekdayOf(day)]

    for (const { hour, times } of hoursIn(context, day)) hours?.set(hour, (hours.get(hour) ?? 0) + times)
  }

  return week.map(hours => Array.from({ length: HOURS_PER_DAY }, (_, hour) => hours.get(hour) ?? 0))
}

const periodOf = (context: Context, options: StatsOptions): Period => {
  const { now, settings } = context
  const { days = DEFAULT_DAYS, from, to = utcDay(localToday(now(), settings.timeZone)) } = options
  const isOneKind = from === undefined ? options.to === undefined : options.days === undefined

  assertValid(isOneKind, 'Give either `days`, or `from` and, if it is not today, `to`')

  if (from !== undefined) return { from, to }

  assertPositive({ days })

  return { days }
}

export const stats = (context: CurrentContext, options: StatsOptions = {}): Stats => {
  const { db, settings } = context
  const now = context.now()
  const calendar = calendarOf(context, periodOf(context, options))

  assertValid(
    calendar.length > 0,
    '`from` and `to` must be days such as 2026-12-27, in order, and not all to come or deleted'
  )

  const before = calendarBefore(context, calendar)

  return db.read(() => {
    const days = calendar.map(({ day, ...range }) => ({ day, ...countsIn(context, range) }))
    const range = wholeRange(calendar, now)
    const totals = addCounts(days)
    const estimatedCost = estimateOf(settings, totals)

    return {
      timeZone: settings.timeZone,
      totals,
      previous: before && countsIn(context, wholeRange(before, now)),
      days,
      byHour: byHourIn(context, calendar),
      outcomes: outcomesIn(context, range, now),
      today: todayIn(context, now),
      timeToVerify: timeToVerifyIn(context, range, totals.verified),
      purposes: sharesIn(context, COUNT_BY.PURPOSE, range),
      languages: sharesIn(context, COUNT_BY.LANGUAGE, range),
      prevented: preventedIn(context, range),
      inbound: settings.methods.includes(METHOD.INBOUND) ? inboundIn(context, range) : null,
      ...(estimatedCost !== undefined && { estimatedCost })
    }
  })
}
