import { DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS } from '../shared/time.ts'

/** The rules every code follows. They are not options: a weaker value would be a security bug. */
export const LIFETIME_MINUTES = 5
export const LIFETIME_MS = LIFETIME_MINUTES * MINUTE_MS
export const CODE_DIGITS = 6
export const MAX_MISSES = 5
export const REQUEST_ID_LENGTH = { MIN: 8, MAX: 200 } as const

/** A code sent again must leave its reader time to type it. */
const MIN_RESEND_LIFE_SECONDS = 30
export const MIN_RESEND_LIFE_MS = MIN_RESEND_LIFE_SECONDS * SECOND_MS

/** What stays readable of a number, and how much room an application's own name for a person has. */
export const LAST_DIGITS = 4
export const MAX_REF_LENGTH = 64

/** Meta repeats a webhook for up to seven days; after that an unmatched one never finds its message. */
const UNMATCHED_DAYS = 8
export const UNMATCHED_MS = UNMATCHED_DAYS * DAY_MS

/** Row and dispatch ids are random bytes, written as two hex digits each. */
export const ID_BYTES = 16

/** How long rows are kept. Meta repeats and corrects its news for a week, and people compare years. */
export const HISTORY_DAYS = { MIN: 30, DEFAULT: 730, MAX: 3650 } as const

/** How long a send may wait for Meta's answer; a status that names no dispatch is kept only while one is waiting. */
export const IN_FLIGHT_MS = 2 * MINUTE_MS

/** The longest wait between two messages to one number that can be set. */
export const MAX_RESEND_AFTER_SECONDS = HOUR_MS / SECOND_MS
