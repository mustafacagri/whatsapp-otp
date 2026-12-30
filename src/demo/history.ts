import { MAX_MISSES } from '../options/policy.ts'
import { sumOf } from '../shared/numbers.ts'
import { DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS, startOfUtcDay, WEEKDAYS } from '../shared/time.ts'
import type { StartInput, WhatsAppOtp } from '../types.ts'
import { MOOD, WITHOUT_WHATSAPP, wrongCode, type DemoMeta, type Mood } from './meta.ts'

/** Long enough for a whole year to compare with. */
const DAYS = 500

/** The shop opens with a few visitors a day and grows, slowly at first. */
const GROWTH = { FIRST: 1, LAST: 24, CURVE: 2.2 } as const

/** What each weekday adds once the shop is known. */
const WEEKDAY_EXTRA = Object.values({
  sunday: 0,
  monday: 9,
  tuesday: 7,
  wednesday: 8,
  thursday: 6,
  friday: 5,
  saturday: 2
})

/** One day busy enough to come near the daily limit. */
const BUSY_DAY = DAYS - WEEKDAYS + 1
const BUSY_EXTRA = 22

/** How busy each hour of a day is, a digit for each from midnight UTC: quiet at night, busiest in the evening. */
const HOURLY = Array.from('211113456656765678987643', Number)

/** Two hours, some days ago, in which Meta had paused the template. */
const PAUSE = { DAYS_AGO: 4, FROM_HOUR: 11, TO_HOUR: 13 } as const
const TURKEY = '+90'

/** The first eight digits of a number; the last two tell whether it is on WhatsApp. */
const FIRST_PHONE = 53_200_000
const PHONE_STEP = 7919
const PHONE_RANGE = 100_000
const LAST_TWO = { MIN: 11, RANGE: 88 } as const

/** A satellite number, which the demo does not allow. */
const ABROAD = '+88212345678'
const PURPOSE = { LOGIN: 'login', SIGNUP: 'signup', CHANGE: 'change-number' } as const

/** Most people only sign in. */
const PURPOSES = [PURPOSE.LOGIN, PURPOSE.LOGIN, PURPOSE.LOGIN, PURPOSE.SIGNUP, PURPOSE.CHANGE] as const
const LANGUAGES = ['tr', 'tr', 'en_US'] as const

/** Most people are quick and a few take a while. */
const TYPING_SECONDS = { MIN: 6, SPREAD: 75, SKEW: 3 } as const

/** Which share of the visitors never types the code. People who sign up are the least patient. */
const GIVES_UP = {
  [PURPOSE.LOGIN]: 0.09,
  [PURPOSE.SIGNUP]: 0.27,
  [PURPOSE.CHANGE]: 0.05
} as const satisfies Record<Purpose, number>

/** How much that share grows on the worst day. */
const BAD_DAY_SHARE = 0.16
const NOISE = { FACTOR: 617, PRIME: 997 } as const

/** Every how many visitors something happens. Primes, so that the stories mix. */
const EVERY = {
  REFUSED: 23,
  SILENT: 41,
  NO_WHATSAPP: 29,
  CANCELLED: 37,
  GUESSING: 43,
  COMPLAINS: 97,
  RESENT: 13,
  MISTYPED: 7,
  IMPATIENT: 17,
  ABROAD: 31
} as const

const WHOLE_DAY = sumOf(HOURLY)

/** How much of a day's business is done by the end of each hour, from 0 to 1. */
const DONE_BY = HOURLY.map((_, hour) => sumOf(HOURLY.slice(0, hour + 1)) / WHOLE_DAY)

type Purpose = (typeof PURPOSES)[number]

interface Clock {
  set: (at: number) => void
  pass: (milliseconds: number) => void
}

interface Scene {
  otp: WhatsAppOtp
  meta: DemoMeta
  clock: Clock
}

/** Between 0 and 1: looks random, and is the same in every demo. */
const noise = (seed: number): number => ((seed * NOISE.FACTOR) % NOISE.PRIME) / NOISE.PRIME

const is = (visitor: number, every: number): boolean => visitor % every === every - 1

const pick = <Item>(items: readonly Item[], index: number): Item | undefined => items[index % items.length]

const phoneOf = (visitor: number): string => {
  const phone = FIRST_PHONE + ((visitor * PHONE_STEP) % PHONE_RANGE)
  const lastTwo = is(visitor, EVERY.NO_WHATSAPP) ? WITHOUT_WHATSAPP : LAST_TWO.MIN + (visitor % LAST_TWO.RANGE)

  return `${TURKEY}${phone}${lastTwo}`
}

/** When the template was paused, by the hour. */
const isPaused = (at: number, today: number): boolean => {
  const day = today - PAUSE.DAYS_AGO * DAY_MS

  return at >= day + PAUSE.FROM_HOUR * HOUR_MS && at < day + PAUSE.TO_HOUR * HOUR_MS
}

const moodFor = (visitor: number, isTemplatePaused: boolean): Mood | null => {
  if (isTemplatePaused) return MOOD.PAUSED

  if (is(visitor, EVERY.REFUSED)) return MOOD.REFUSING

  return is(visitor, EVERY.SILENT) ? MOOD.SILENT : null
}

const purposeFor = (visitor: number): Purpose => pick(PURPOSES, visitor) ?? PURPOSES[0]

const givesUp = (visitor: number, at: number): boolean => {
  const badDay = noise(startOfUtcDay(at) / DAY_MS) * BAD_DAY_SHARE

  return noise(visitor) < GIVES_UP[purposeFor(visitor)] + badDay
}

const typingTime = (visitor: number): number =>
  Math.round(TYPING_SECONDS.MIN + noise(visitor + 1) ** TYPING_SECONDS.SKEW * TYPING_SECONDS.SPREAD) * SECOND_MS

const requestOf = (visitor: number): StartInput => ({
  to: is(visitor, EVERY.ABROAD) ? ABROAD : phoneOf(visitor),
  client: `visitor-${visitor}`,
  ref: `user-${visitor}`,
  purpose: purposeFor(visitor),
  language: pick(LANGUAGES, visitor)
})

const guess = async (
  { otp, meta }: Scene,
  token: string,
  purpose: string | undefined,
  times: number
): Promise<void> => {
  const code = wrongCode(meta.lastMessage?.code ?? '')

  for (let attempt = 0; attempt < times; attempt += 1) await otp.check({ token, purpose, code })
}

/** What the visitor does with the message. */
const answer = async (scene: Scene, visitor: number, at: number, token: string): Promise<void> => {
  const { otp, meta, clock } = scene
  const { client, purpose } = requestOf(visitor)

  if (is(visitor, EVERY.IMPATIENT)) await otp.resend({ token, purpose, client })

  if (is(visitor, EVERY.RESENT)) {
    clock.pass(MINUTE_MS)
    await otp.resend({ token, purpose, client })
  }

  if (is(visitor, EVERY.CANCELLED)) await otp.cancel({ token, purpose })

  if (is(visitor, EVERY.COMPLAINS)) await meta.complain()

  if (is(visitor, EVERY.GUESSING)) await guess(scene, token, purpose, MAX_MISSES)

  if (givesUp(visitor, at) || meta.lastMessage === null) return

  clock.pass(typingTime(visitor))
  await meta.read()

  if (is(visitor, EVERY.MISTYPED)) await guess(scene, token, purpose, 1)

  await otp.check({ token, purpose, code: meta.lastMessage.code })
}

const visit = async (scene: Scene, visitor: number, at: number, today: number): Promise<void> => {
  const { otp, meta, clock } = scene

  clock.set(at)
  meta.lastMessage = null
  meta.mood = moodFor(visitor, isPaused(at, today))

  const started = await otp.start(requestOf(visitor))

  if (started.canEnterCode) await answer(scene, visitor, at, started.token)

  meta.mood = null
}

const visitorsOn = (day: number, weekday: number): number => {
  const known = (day / DAYS) ** GROWTH.CURVE
  const usual = GROWTH.FIRST + known * (GROWTH.LAST + (WEEKDAY_EXTRA[weekday] ?? 0))

  return Math.round(usual) + (day === BUSY_DAY ? BUSY_EXTRA : 0)
}

/** When a visitor comes, given which share of the day's visitors came before. */
const arrivalAt = (share: number): number => {
  const hour = DONE_BY.findIndex(done => share < done)
  const before = DONE_BY[hour - 1] ?? 0
  const within = (share - before) / ((DONE_BY[hour] ?? 1) - before)

  return Math.round((hour + within) * HOUR_MS)
}

const arrivalsOn = (day: number, today: number): number[] => {
  const midnight = today - (DAYS - day) * DAY_MS
  const visitors = visitorsOn(day, new Date(midnight).getUTCDay())

  return Array.from({ length: visitors }, (_, index) => midnight + arrivalAt((index + noise(index + day)) / visitors))
}

/** More than a year at a small shop, played through the package itself: every number in the dashboard really happened there. */
export const playHistory = async (scene: Scene, now: number): Promise<void> => {
  const today = startOfUtcDay(now)

  // Whoever came within the last hour could still be typing.
  const arrivals = Array.from({ length: DAYS }, (_, index) => arrivalsOn(index + 1, today))
    .flat()
    .filter(at => at < now - HOUR_MS)

  for (const [visitor, at] of arrivals.entries()) await visit(scene, visitor, at, today)
}
