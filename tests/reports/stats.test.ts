import { describe, expect, it } from 'vitest'
import { HISTORY_DAYS, LIFETIME_MS } from '../../src/options/policy.ts'
import { DEFAULT_PURPOSE } from '../../src/options/settings.ts'
import { DISPATCH_STATUS, RECEIPT_STATUS, RESULT, VERIFICATION_STATE } from '../../src/shared/constants.ts'
import { sumOf } from '../../src/shared/numbers.ts'
import { DAY_MS, HOUR_MS, SECOND_MS, WEEKDAYS, YEAR_DAYS } from '../../src/shared/time.ts'
import { ANYBODY, BERLIN, LAST_YEAR, messageId, phoneAt, SIGNUP } from '../helpers/fixtures.ts'
import {
  codeIn,
  fakeDate,
  freezeClock,
  later,
  liveOtp,
  META_ERROR,
  PRICE,
  refused,
  startAt,
  startedOtp,
  tellerOf,
  tokenOf,
  UNDELIVERED
} from '../helpers/support.ts'

const FIRST_DAY = '2025-06-15'
const PEOPLE = 3
const QUICK = SECOND_MS
const USUAL = 2 * QUICK
const SLOW = 2 * USUAL
const CHATHAM = 'Pacific/Chatham'
const EVENING = 18

freezeClock()

describe('the report', () => {
  it('compares a week with the one before, unless some of that is deleted already', async () => {
    const { otp } = await startedOtp({ historyDays: HISTORY_DAYS.MIN })

    later(WEEKDAYS * DAY_MS)

    await expect(otp.stats({ days: WEEKDAYS })).resolves.toMatchObject({
      totals: { started: 0 },
      previous: { started: 1 }
    })

    await expect(otp.stats()).resolves.toMatchObject({ totals: { started: 1 }, previous: null })
  })

  it('tells how long people take, and how each purpose does', async () => {
    const { otp, meta } = liveOtp()

    for (const [person, time] of [SLOW, QUICK, USUAL].entries()) {
      const token = tokenOf(await otp.start({ ...ANYBODY, to: phoneAt(person), purpose: SIGNUP }))

      later(time)
      await otp.check({ token, purpose: SIGNUP, code: codeIn(meta, person) })
    }

    await startAt(otp)

    const { timeToVerify, purposes } = await otp.stats()

    expect(timeToVerify).toEqual({ median: USUAL, nineInTen: SLOW })

    expect(purposes).toEqual([
      { name: SIGNUP, started: PEOPLE, verified: PEOPLE },
      { name: DEFAULT_PURPOSE, started: 1, verified: 0 }
    ])
  })

  it('counts why messages did not arrive', async () => {
    const { otp, meta } = await startedOtp()

    await startAt(otp, phoneAt(1))
    meta.answers.push(() => refused(META_ERROR.TEMPLATE_PAUSED))
    await startAt(otp, phoneAt(2))

    await tellerOf(otp)(RECEIPT_STATUS.FAILED, UNDELIVERED)
    await tellerOf(otp)(RECEIPT_STATUS.FAILED, UNDELIVERED, messageId(2))

    await expect(otp.stats()).resolves.toHaveProperty('outcomes', [
      { result: RESULT.UNDELIVERED, reason: String(META_ERROR.UNDELIVERABLE), times: 2 },
      { result: RESULT.REFUSED, reason: String(META_ERROR.TEMPLATE_PAUSED), times: 1 }
    ])

    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
    later(LIFETIME_MS)

    const { outcomes } = await otp.stats()

    expect(outcomes).toContainEqual({ result: RESULT.UNUSED, reason: VERIFICATION_STATE.EXPIRED, times: 1 })
    expect(sumOf(outcomes.map(({ times }) => times))).toBe(PEOPLE)
  })
})

describe('the totals of a report', () => {
  it('adds up, and prices delivered messages', async () => {
    const { otp, meta, token } = await startedOtp({ pricePerMessage: PRICE })

    await startAt(otp, phoneAt(1))
    await otp.check({ token, code: codeIn(meta) })
    await tellerOf(otp)(RECEIPT_STATUS.READ)

    const stats = await otp.stats({ days: WEEKDAYS })

    expect(stats.days).toHaveLength(WEEKDAYS)

    expect(stats.totals).toMatchObject({
      started: 2,
      verified: 1,
      attempted: 2,
      accepted: 2,
      delivered: 1,
      failed: 0
    })

    expect(stats.estimatedCost).toEqual(PRICE)
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, {}, messageId(2))
    await expect(otp.stats()).resolves.toMatchObject({ estimatedCost: { amount: 2 * PRICE.amount } })
  })
})

describe('the estimated cost', () => {
  it('is nothing before the first message, and missing without a price or the webhook', async () => {
    await expect(liveOtp({ pricePerMessage: PRICE }).otp.stats()).resolves.toMatchObject({
      estimatedCost: { amount: 0 }
    })

    for (const missing of [{}, { pricePerMessage: PRICE, webhook: undefined }])
      await expect(liveOtp(missing).otp.stats()).resolves.not.toHaveProperty('estimatedCost')
  })
})

describe('the results of a report', () => {
  it('tells a code that still has time from one nobody reported on', async () => {
    const { otp } = await startedOtp()

    await expect(otp.stats()).resolves.toMatchObject({
      outcomes: [{ result: RESULT.WAITING, reason: DISPATCH_STATUS.ACCEPTED }]
    })

    later(LIFETIME_MS)
    await expect(otp.stats()).resolves.toMatchObject({ outcomes: [{ result: RESULT.SILENT, reason: null }] })
  })

  it('counts the hours people ask in, by the local clock and from Monday', async () => {
    fakeDate(Date.parse('2026-12-20T21:30:00Z'))

    const { otp } = await startedOtp({ timeZone: 'Europe/Istanbul' })

    later(DAY_MS - HOUR_MS)
    await startAt(otp, phoneAt(1))

    const { byHour } = await otp.stats()
    const [monday = []] = byHour

    expect(byHour).toHaveLength(WEEKDAYS)
    expect(sumOf(byHour.flat())).toBe(2)
    expect([monday[0], monday.at(-1)]).toEqual([1, 1])
  })
})

describe('the history', () => {
  it.each([
    { timeZone: BERLIN, at: '2026-03-29T16:30:00Z', hour: EVENING },
    { timeZone: BERLIN, at: '2026-10-25T17:30:00Z', hour: EVENING },
    { timeZone: 'Australia/Lord_Howe', at: '2026-10-04T07:15:00Z', hour: EVENING },
    // Its clock changes at a quarter to the hour.
    { timeZone: CHATHAM, at: '2026-09-26T14:05:00Z', hour: 3 },
    { timeZone: CHATHAM, at: '2026-04-04T14:05:00Z', hour: 2 }
  ])('reads the hour off the clock on a day it changes: $timeZone, $at', async ({ timeZone, at, hour }) => {
    fakeDate(Date.parse(at))

    const { otp } = await startedOtp({ timeZone })
    const { byHour } = await otp.stats({ days: 1 })

    expect(byHour.at(-1)?.indexOf(1)).toBe(hour)
  })

  it('goes back to an earlier year, by its dates', async () => {
    fakeDate(Date.parse(`${FIRST_DAY}T12:00:00Z`))

    const { otp } = await startedOtp()

    later(YEAR_DAYS * DAY_MS)
    await startAt(otp, phoneAt(1))

    const lastYear = await otp.stats(LAST_YEAR)

    expect(lastYear.totals.started).toBe(1)
    expect(lastYear.days.at(-1)?.day).toBe(LAST_YEAR.to)
    await expect(otp.stats({ from: FIRST_DAY })).resolves.toMatchObject({ totals: { started: 2 } })
  })
})
