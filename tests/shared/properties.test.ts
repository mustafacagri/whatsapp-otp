import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseInboundMessages } from '../../src/codes/inbound-message.ts'
import { MESSAGE_TYPE } from '../../src/meta/vocabulary.ts'
import { NO_TIME, parseAbuseReports, parseAccountEvents, parseStatuses } from '../../src/meta/webhook.ts'
import { LAST_DIGITS } from '../../src/options/policy.ts'
import { html } from '../../src/panel/layout/html.ts'
import { HTTP_STATUS, METHOD, RECEIPT_STATUS } from '../../src/shared/constants.ts'
import { isRecord } from '../../src/shared/guards.ts'
import { sumOf } from '../../src/shared/numbers.ts'
import { E164, parsePhone } from '../../src/shared/phone.ts'
import { DAY_MS, daysBetween, localToday } from '../../src/shared/time.ts'
import { ANY_MESSAGE, COUNTRY_CODE, LANGUAGE, PHONE } from '../helpers/fixtures.ts'
import { hook, liveOtp, messagesBody, reportBody, statusBody, statusOf, templateEvent } from '../helpers/support.ts'

const INTERNATIONAL_PREFIX = '00'
const FIRST_YEAR = 2020
const LAST_YEAR = 2035
const LONGEST_DAYS = 40
const STATUS = statusBody(ANY_MESSAGE, RECEIPT_STATUS.DELIVERED)

const WRITTEN = messagesBody({
  messages: [{ type: MESSAGE_TYPE.TEXT, from: PHONE.slice(1), text: { body: ANY_MESSAGE } }]
})

const REPORT = reportBody(ANY_MESSAGE, 0)
const EVENT = templateEvent(LANGUAGE)
const ZONES = Intl.supportedValuesOf('timeZone')
const subscriber = fc.stringMatching(/^[1-9]\d{8}$/)

const midnight = fc
  .integer({ min: Date.UTC(FIRST_YEAR, 0) / DAY_MS, max: Date.UTC(LAST_YEAR, 0) / DAY_MS })
  .map(day => day * DAY_MS)

const countPlaces = (value: unknown): number =>
  typeof value === 'object' && value !== null ? 1 + sumOf(Object.values(value).map(countPlaces)) : 1

/** A message of Meta with something else in one place, however deep. */
const damaged = fc
  .tuple(fc.constantFrom(STATUS, WRITTEN, REPORT, EVENT), fc.nat(), fc.jsonValue())
  .map(([whole, place, instead]) => {
    let left = place % countPlaces(whole)

    return JSON.parse(JSON.stringify(whole), (_key, value: unknown) => {
      left -= 1

      return left === -1 ? instead : value
    }) as unknown
  })

describe('any text a visitor can type', () => {
  it('is a full number or none', async () => {
    await fc.assert(
      fc.property(fc.string(), text => {
        const phone = parsePhone(text)

        expect(phone === null || E164.test(phone)).toBe(true)
      })
    )
  })

  it('is one and the same number however it is written, also when it is read again', async () => {
    const countryCode = fc.constantFrom('1', '39', '49', '90', '380')
    const plus = fc.constantFrom('+', INTERNATIONAL_PREFIX, ' + ')
    const gap = fc.constantFrom('', ' ', '-', ' (', ') ')

    await fc.assert(
      fc.property(countryCode, subscriber, plus, gap, (country, rest, start, between) => {
        const written = [start, country, between, rest.slice(0, LAST_DIGITS), between, rest.slice(LAST_DIGITS)].join('')
        const phone = `+${country}${rest}`

        expect(parsePhone(written)).toBe(phone)
        expect(parsePhone(phone)).toBe(phone)
      })
    )
  })

  it('keeps its meaning with zeros after the country code', async () => {
    const zeros = fc.constantFrom('0', '(0)', INTERNATIONAL_PREFIX, '(0) 0', '000')

    await fc.assert(
      fc.property(zeros, subscriber, (home, rest) => {
        const phone = parsePhone(`${COUNTRY_CODE} ${home}${rest}`)

        expect(phone).not.toBeNull()
        expect(parsePhone(phone ?? '')).toBe(phone)
      })
    )
  })

  it('cannot leave its place in a page', async () => {
    await fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom('<', '>', '"', "'", '&', 'a') }), text => {
        expect(html`
          ${text}
        `.value).not.toMatch(/[<>"']|&(?!(?:amp|lt|gt|quot|#39);)/)
      })
    )
  })
})

describe('the days of any time zone', () => {
  it('follow each other without a gap, and each begins with the first moment of its date', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...ZONES),
        midnight,
        fc.integer({ min: 1, max: LONGEST_DAYS }),
        (zone, first, count) => {
          const days = daysBetween(first, first + (count - 1) * DAY_MS, zone)

          expect(days).toHaveLength(count)

          for (const [index, { day, from, to }] of days.entries()) {
            const expected = first + index * DAY_MS

            expect(Date.parse(day)).toBe(expected)
            expect(localToday(from, zone)).toBe(expected)
            expect(localToday(to - 1, zone)).toBe(expected)
            expect(localToday(from - 1, zone)).toBeLessThan(expected)
            expect(localToday(to, zone)).toBeGreaterThan(expected)
          }
        }
      )
    )
  })
})

describe('any webhook that is signed', () => {
  it('is read without an error, whatever it holds', async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.jsonValue(), damaged), body => {
        for (const read of [parseStatuses, parseAbuseReports, parseAccountEvents, parseInboundMessages])
          expect(Array.isArray(read(body))).toBe(true)
      })
    )
  })

  it('may have an object where a time belongs', () => {
    // Such an object cannot even be asked for its number.
    const body = statusBody(ANY_MESSAGE, RECEIPT_STATUS.READ, { timestamp: { toString: 0, valueOf: 0 } })

    expect(parseStatuses(body)).toMatchObject([{ timestamp: NO_TIME }])
  })

  it('is taken or refused, and never breaks the handler', async () => {
    const { otp } = liveOtp({ methods: [METHOD.OUTBOUND, METHOD.INBOUND], inboundNumber: PHONE })

    await fc.assert(
      fc.property(damaged, async body => {
        await expect(statusOf(otp, hook(body))).resolves.toBe(isRecord(body) ? HTTP_STATUS.OK : HTTP_STATUS.BAD_REQUEST)
      })
    )
  })
})
