import { cached } from './cache.ts'
import type { ValueOf } from './constants.ts'

export const UTC = 'UTC'
export const SECOND_MS = 1000
export const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60
export const HOURS_PER_DAY = 24
export const WEEKDAYS = 7
export const YEAR_DAYS = 365
export const MINUTE_MS = SECONDS_PER_MINUTE * SECOND_MS
export const HOUR_MS = MINUTES_PER_HOUR * MINUTE_MS
export const DAY_MS = HOURS_PER_DAY * HOUR_MS
export const YEAR_SECONDS = (YEAR_DAYS * DAY_MS) / SECOND_MS
const ISO_DAY_LENGTH = 'YYYY-MM-DD'.length

const PART = {
  YEAR: 'year',
  MONTH: 'month',
  DAY: 'day',
  HOUR: 'hour',
  MINUTE: 'minute',
  SECOND: 'second'
} as const

const WALL_CLOCK: Intl.DateTimeFormatOptions = {
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric'
}

const PARSED_LOCALE = 'en-US'
const formatters = new Map<string, Intl.DateTimeFormat>()

export interface Range {
  from: number
  to: number
}

export interface Day extends Range {
  day: string
}

export const utcDay = (at: number): string => new Date(at).toISOString().slice(0, ISO_DAY_LENGTH)

/** The beginning of the minute, day or other `unit` that a time lies in. */
export const floorTo = (at: number, unit: number): number => Math.floor(at / unit) * unit

export const startOfUtcDay = (at: number): number => floorTo(at, DAY_MS)

export const nextUtcDay = (at: number): number => startOfUtcDay(at) + DAY_MS

const formatterOf = (timeZone: string): Intl.DateTimeFormat =>
  cached(formatters, timeZone, () => new Intl.DateTimeFormat(PARSED_LOCALE, { ...WALL_CLOCK, timeZone }))

/** The zone's wall clock at `at`, written as if it were UTC. */
const wallClock = (at: number, timeZone: string): number => {
  const parts = formatterOf(timeZone).formatToParts(at)

  const read = (type: ValueOf<typeof PART>): number => Number(parts.find(part => part.type === type)?.value)

  return Date.UTC(
    read(PART.YEAR),
    read(PART.MONTH) - 1,
    read(PART.DAY),
    read(PART.HOUR),
    read(PART.MINUTE),
    read(PART.SECOND)
  )
}

/** The hour the zone's clocks show, from 0 to 23. */
export const hourAt = (at: number, timeZone: string): number => new Date(wallClock(at, timeZone)).getUTCHours()

/** The first instant whose local date has reached the day, for zones that skip midnight or have it twice. */
const searchBoundary = (midnight: number, timeZone: string): number => {
  let before = midnight - DAY_MS
  let after = midnight + DAY_MS

  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2)

    if (wallClock(middle, timeZone) >= midnight) after = middle
    else before = middle
  }

  return after
}

/** How far the zone's wall clock is ahead of UTC. */
const offsetAt = (at: number, timeZone: string): number => wallClock(at, timeZone) - at

/** When a local day begins. The second correction settles days on which the clock changed. */
export const startOfDay = (midnight: number, timeZone: string): number => {
  const guess = midnight - offsetAt(midnight, timeZone)
  const start = midnight - offsetAt(guess, timeZone)
  const isFirst = wallClock(start, timeZone) === midnight && wallClock(start - 1, timeZone) < midnight

  return isFirst ? start : searchBoundary(midnight, timeZone)
}

/** The zone's date at `now`, as the midnight it would be in UTC. */
export const localToday = (now: number, timeZone: string): number => startOfUtcDay(wallClock(now, timeZone))

/** The calendar days of the zone from one midnight to another, both included. Each ends where the next begins. */
export const daysBetween = (first: number, last: number, timeZone: string): Day[] => {
  const count = Math.max((last - first) / DAY_MS + 1, 0)
  const starts = Array.from({ length: count + 1 }, (_, index) => startOfDay(first + index * DAY_MS, timeZone))

  return starts.slice(1).map((to, index) => ({ day: utcDay(first + index * DAY_MS), from: starts[index] ?? to, to }))
}
