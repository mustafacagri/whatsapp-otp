import { LIFETIME_MS } from '../options/policy.ts'
import type { CurrentContext } from '../options/settings.ts'
import { LIMIT_REASON, LIMIT_THRESHOLD, PERCENT, PROBLEM_TYPE, TABLE } from '../shared/constants.ts'
import { DAY_MS, HOUR_MS, nextUtcDay, SECOND_MS, utcDay } from '../shared/time.ts'
import { numberIn, totalIn, type Row } from '../storage/database.ts'
import { COLUMN } from '../storage/schema.ts'
import type { Allowance, DailyLimitProblem, LimitReason, LimitThreshold, Problem } from '../types.ts'
import { problemsToTell } from './problems.ts'

const SELECT_USED = 'SELECT reserved FROM daily_usage WHERE utc_day = $day'

const SPEND_ONE = `
  INSERT INTO daily_usage (utc_day, reserved) VALUES ($day, 1)
  ON CONFLICT (utc_day) DO UPDATE SET reserved = reserved + 1`

/** The bound on `created` only lets the index work: no send happens later than a code's life. */
const SENDS_TO_PHONE = `
  SELECT d.reserved FROM verification v JOIN dispatch d ON d.vid = v.row_id
  WHERE v.phone_mac = $phone AND v.created > $createdAfter AND d.reserved > $since
  ORDER BY d.reserved`

/** The end of a hold there is not: long past. */
const NOT_HELD = 0

export interface QuotaRequest {
  phoneMac: Uint8Array
  network: Uint8Array | null
  now: number
}

interface Hold {
  until: number
  reason: LimitReason
}

const fromNetwork = (table: string, time: string): string => `
  SELECT ${time} AS reserved FROM ${table}
  WHERE network_mac = $network AND ${time} > $since
  ORDER BY ${time}`

const SENDS_FROM_NETWORK = fromNetwork(TABLE.DISPATCH, COLUMN.RESERVED)
const INBOUND_FROM_NETWORK = fromNetwork(TABLE.INBOUND, COLUMN.CREATED)

const usedToday = ({ db }: CurrentContext, now: number): number =>
  totalIn(db.get(SELECT_USED, { day: utcDay(now) }), COLUMN.RESERVED)

/** When the oldest of the last `limit` sends leaves the window, or `NOT_HELD` when there is room. */
const freeAt = (times: readonly number[], limit: number, windowMs: number): number => {
  const oldest = times.at(-limit)

  return oldest === undefined ? NOT_HELD : oldest + windowMs
}

const reservedTimes = (rows: readonly Row[]): number[] => rows.map(row => numberIn(row, COLUMN.RESERVED))

const sendsToPhone = ({ db }: CurrentContext, phoneMac: Uint8Array, now: number): number[] => {
  const since = now - DAY_MS

  return reservedTimes(db.all(SENDS_TO_PHONE, { phone: phoneMac, since, createdAfter: since - LIFETIME_MS }))
}

/** When one visitor may ask again, counted over the requests that `sql` finds. */
const networkFreeAt = (
  { db, settings }: CurrentContext,
  sql: string,
  network: Uint8Array | null,
  now: number
): number => {
  if (network === null) return NOT_HELD

  const times = reservedTimes(db.all(sql, { network, since: now - HOUR_MS }))

  return freeAt(times, settings.limits.perClientPerHour, HOUR_MS)
}

/** These cost nothing, so only the visitor who asks for them is limited, and apart from the messages we pay for. */
export const inboundFreeAt = (context: CurrentContext, network: Uint8Array | null, now: number): number =>
  networkFreeAt(context, INBOUND_FROM_NETWORK, network, now)

export const leftOf = (used: number, limit: number): number => Math.max(limit - used, 0)

/** The limit that holds a number longest, and when it ends: in the past when a message may go now. */
export const holdOn = (context: CurrentContext, { phoneMac, network, now }: QuotaRequest): Hold => {
  const { limits, dailySendLimit } = context.settings
  const toPhone = sendsToPhone(context, phoneMac, now)
  const cooldown = { until: freeAt(toPhone, 1, limits.resendAfterSeconds * SECOND_MS), reason: LIMIT_REASON.COOLDOWN }

  const holds: Hold[] = [
    cooldown,
    { until: freeAt(toPhone, limits.perPhonePerHour, HOUR_MS), reason: LIMIT_REASON.PHONE_HOUR },
    { until: freeAt(toPhone, limits.perPhonePerDay, DAY_MS), reason: LIMIT_REASON.PHONE_DAY },
    { until: networkFreeAt(context, SENDS_FROM_NETWORK, network, now), reason: LIMIT_REASON.CLIENT_HOUR },
    { until: usedToday(context, now) >= dailySendLimit ? nextUtcDay(now) : NOT_HELD, reason: LIMIT_REASON.DAILY_LIMIT }
  ]

  // Sorting keeps the order of equals, so the cooldown is named first.
  return holds.toSorted((one, other) => other.until - one.until)[0] ?? cooldown
}

/** Whole seconds until `at`, and 0 when it has passed. */
export const secondsUntil = (at: number, now: number): number => Math.max(0, Math.ceil((at - now) / SECOND_MS))

export const todayIn = (context: CurrentContext, now: number): Allowance => ({
  used: usedToday(context, now),
  limit: context.settings.dailySendLimit,
  resetsAt: nextUtcDay(now)
})

export const thresholdOf = ({ used, limit }: Allowance): LimitThreshold | null => {
  // A site that sends no codes has no limit to reach.
  if (limit === 0) return null

  const percent = (used * PERCENT) / limit

  if (percent >= LIMIT_THRESHOLD.REACHED) return LIMIT_THRESHOLD.REACHED

  return percent >= LIMIT_THRESHOLD.WARNING ? LIMIT_THRESHOLD.WARNING : null
}

/** What there is to say about the limit after this many sends, if anything. */
export const dailyLimitProblem = (today: Allowance, at: number): DailyLimitProblem | null => {
  const threshold = thresholdOf(today)

  return threshold === null ? null : { type: PROBLEM_TYPE.DAILY_LIMIT, at, threshold, ...today }
}

/** Counts one send against the day, which erasing a person never gives back, and returns the alert it causes. */
export const spendDaily = (context: CurrentContext, now: number): Problem[] => {
  context.db.run(SPEND_ONE, { day: utcDay(now) })

  return problemsToTell(context, dailyLimitProblem(todayIn(context, now), now))
}
