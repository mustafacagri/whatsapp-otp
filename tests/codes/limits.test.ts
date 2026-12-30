import { describe, expect, it } from 'vitest'
import { networkOf } from '../../src/codes/network.ts'
import type { StartInput } from '../../src/index.ts'
import { HISTORY_DAYS, LIFETIME_MS } from '../../src/options/policy.ts'
import { DISPATCH_STATUS, LIMIT_THRESHOLD, PROBLEM_TYPE } from '../../src/shared/constants.ts'
import { DAY_MS, HOUR_MS, SECOND_MS, WEEKDAYS } from '../../src/shared/time.ts'
import {
  ANYBODY,
  CLIENT_ADDRESS,
  COUNTRY_CODE,
  FOREIGN_PHONE,
  OTHER_PHONE,
  PHONE,
  phoneAt
} from '../helpers/fixtures.ts'
import { fakeDate, freezeClock, later, liveOtp, startAt, startedOtp, WAIT_MS, watchedOtp } from '../helpers/support.ts'

const OPEN_NETWORK = '2001:db8:0:0'
const LOCAL_NETWORK = '0:0:0:0'
const NO_ADDRESS = 'user%42'
const DAILY_SHARE = 3

/** `ffff` one group earlier than in a mapped IPv4 address. Joined, or the linter takes it for a real server's address. */
const ALMOST_MAPPED = [LOCAL_NETWORK, 'ffff:1:2:3'].join(':')
const HALF_DAY_MS = DAY_MS / 2
const DAILY_LIMIT = 5
const WARNING_AT = 4
const CALLS = 8
const CLIENT = 'visitor-1'
const OTHER_CLIENT = 'visitor-2'
const PAST_HISTORY_MS = (HISTORY_DAYS.DEFAULT + 1) * DAY_MS

freezeClock()

describe('the limits of a number', () => {
  it('hold for a day although the hour has room, and end 24 hours after the first send', async () => {
    const { otp } = liveOtp({ limits: { perPhonePerDay: DAILY_SHARE } })

    for (let hour = 0; hour < DAILY_SHARE; hour += 1) {
      await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
      later(HOUR_MS)
    }

    const wait = DAY_MS - DAILY_SHARE * HOUR_MS

    await expect(startAt(otp)).resolves.toMatchObject({
      status: DISPATCH_STATUS.LIMITED,
      retryAfterSeconds: wait / SECOND_MS
    })

    later(wait)
    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })

  it('share the cooldown between start and resend, but not between numbers', async () => {
    const { otp, token } = await startedOtp()

    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.LIMITED })
    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ status: DISPATCH_STATUS.LIMITED })

    await expect(startAt(otp, OTHER_PHONE)).resolves.toMatchObject({
      status: DISPATCH_STATUS.ACCEPTED
    })
  })

  it('stop it after its hourly share until the oldest send is an hour old', async () => {
    const { otp } = await startedOtp({ limits: { perPhonePerHour: 2 } })

    later(WAIT_MS)
    await startAt(otp)
    later(WAIT_MS)

    await expect(startAt(otp)).resolves.toMatchObject({
      retryAfterSeconds: (HOUR_MS - 2 * WAIT_MS) / SECOND_MS
    })

    later(HOUR_MS - 2 * WAIT_MS)
    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })
})

describe('a client', () => {
  it('is its whole network when it has an IPv6 address', async () => {
    const { otp } = liveOtp({ limits: { perClientPerHour: 1 } })

    const from = (index: number, client: string) => otp.start({ to: phoneAt(index), client })

    await from(0, '2001:db8:1:2::1')
    await expect(from(1, '2001:db8:1:2:ffff::9')).resolves.toMatchObject({ status: DISPATCH_STATUS.LIMITED })
    await expect(from(2, '2001:db8:1:3::1')).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })

  it.each([
    ['2001:db8::AB', OPEN_NETWORK],
    ['2001:db8::1%eth0', OPEN_NETWORK],
    ['::1', LOCAL_NETWORK],
    ['2001:db8:3:4:5:6:7::', '2001:db8:3:4'],
    [ALMOST_MAPPED, LOCAL_NETWORK],
    [`::ffff:${CLIENT_ADDRESS}`, CLIENT_ADDRESS],
    [CLIENT_ADDRESS, CLIENT_ADDRESS],
    [NO_ADDRESS, NO_ADDRESS]
  ])('%s counts as %s', (client, network) => {
    expect(networkOf(client)).toBe(network)
  })

  it('has one limit across all numbers', async () => {
    const { otp } = liveOtp({ limits: { perClientPerHour: 2 } })

    await otp.start({ to: phoneAt(1), client: CLIENT })
    await otp.start({ to: phoneAt(2), client: CLIENT })

    await expect(otp.start({ to: OTHER_PHONE, client: CLIENT })).resolves.toMatchObject({
      status: DISPATCH_STATUS.LIMITED
    })

    await expect(otp.start({ to: OTHER_PHONE, client: OTHER_CLIENT })).resolves.toMatchObject({
      status: DISPATCH_STATUS.ACCEPTED
    })
  })

  it('has to be named, or its limit turned off on purpose', async () => {
    const { otp } = liveOtp()

    await expect(otp.start({ to: PHONE } as unknown as StartInput)).rejects.toThrow('`client`')
    await expect(otp.start({ to: PHONE, client: null })).resolves.toMatchObject({ canEnterCode: true })
  })
})

describe('the daily limit', () => {
  it('is never passed, even by simultaneous requests, and opens at 00:00 UTC', async () => {
    const { otp, meta, problems } = watchedOtp({ dailySendLimit: DAILY_LIMIT })

    const start = (index: number) => startAt(otp, phoneAt(index))

    const results = await Promise.all(Array.from({ length: CALLS }, (_, index) => start(index)))

    expect(meta.sent).toHaveLength(DAILY_LIMIT)
    expect(results.filter(({ status }) => status === DISPATCH_STATUS.ACCEPTED)).toHaveLength(DAILY_LIMIT)
    expect(results.filter(({ status }) => status === DISPATCH_STATUS.LIMITED)).toHaveLength(CALLS - DAILY_LIMIT)
    expect(results.at(-1)).toMatchObject({ retryAfterSeconds: HALF_DAY_MS / SECOND_MS })

    expect(problems).toMatchObject([
      { type: PROBLEM_TYPE.DAILY_LIMIT, threshold: LIMIT_THRESHOLD.WARNING, used: WARNING_AT },
      { type: PROBLEM_TYPE.DAILY_LIMIT, threshold: LIMIT_THRESHOLD.REACHED, used: DAILY_LIMIT }
    ])

    later(HALF_DAY_MS)
    await expect(start(CALLS)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })

  it('is not given back by cleaning', async () => {
    const { otp } = await startedOtp()

    later(LIFETIME_MS)
    await otp.ready()
    await expect(otp.stats()).resolves.toMatchObject({ today: { used: 1 } })
  })

  it('tells the warning once, not again two hours later', async () => {
    const { otp, problems } = watchedOtp({ dailySendLimit: DAILY_LIMIT * 2 })

    for (let index = 0; index < 2 * WARNING_AT; index += 1) await startAt(otp, phoneAt(index))

    later(2 * HOUR_MS)
    await startAt(otp, phoneAt(2 * WARNING_AT))
    expect(problems).toHaveLength(1)
  })
})

describe('a request that got no message', () => {
  it('is counted on its own day where days begin at half past an hour', async () => {
    fakeDate(Date.parse('2026-12-19T18:40:00Z'))

    const { otp } = liveOtp({ allowedCallingCodes: [COUNTRY_CODE], timeZone: 'Asia/Kolkata' })

    await startAt(otp, FOREIGN_PHONE)
    later((WEEKDAYS - 1) * DAY_MS)
    await expect(otp.stats({ days: WEEKDAYS })).resolves.toMatchObject({ prevented: { calling_code: 1 } })
  })

  it('is counted by its reason and forgotten with the history', async () => {
    const { otp } = await startedOtp({ allowedCallingCodes: [COUNTRY_CODE] })

    await startAt(otp)
    await startAt(otp, FOREIGN_PHONE)

    const { prevented } = await otp.stats()

    expect(prevented).toMatchObject({ cooldown: 1, calling_code: 1, phone_hour: 0 })
    later(PAST_HISTORY_MS)
    await otp.ready()
    later(-PAST_HISTORY_MS)

    const { prevented: afterwards } = await otp.stats()

    // Seen from the first day again, the counts are gone and not only out of the period.
    expect(Object.values(afterwards).every(times => times === 0)).toBe(true)
  })
})
