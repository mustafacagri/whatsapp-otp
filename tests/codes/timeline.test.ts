import { describe, expect, it } from 'vitest'
import { DELIVERY_STATE, HTTP_STATUS, RECEIPT_STATUS, RESULT } from '../../src/shared/constants.ts'
import { DAY_MS, HOUR_MS, MINUTE_MS, UTC } from '../../src/shared/time.ts'
import { ANYBODY, messageId, PHONE } from '../helpers/fixtures.ts'
import {
  accepted,
  echoOf,
  en,
  endOfSecond,
  fakeDate,
  freezeClock,
  hook,
  itemsOf,
  journeyIn,
  later,
  liveOtp,
  MONTH,
  NOON,
  PRICE,
  recordPageOf,
  refused,
  startAt,
  startedOtp,
  startedPanel,
  statusBody,
  t,
  tellerOf,
  WAIT_MS
} from '../helpers/support.ts'

const TWO_DIGITS = '2-digit'
const SHORTLY_BEFORE_MIDNIGHT = Date.parse('2026-10-31T23:59:00Z')

freezeClock()

/** Minutes and seconds as the panel shows them. */
const minuteAt = (at: number): string =>
  new Date(at).toLocaleTimeString('en-US', { timeZone: UTC, minute: TWO_DIGITS, second: TWO_DIGITS })

/** A server error leaves open whether Meta took the message. */
const serverError = () => refused(0, HTTP_STATUS.SERVER_ERROR)

/** A code that was sent twice; `second` answers the second message. */
const sentTwice = async (second: () => Response) => {
  const { otp, meta, token } = await startedPanel({ pricePerMessage: PRICE })

  meta.answers.push(second)
  later(WAIT_MS)
  await otp.resend({ ...ANYBODY, token })

  return { otp, meta, token }
}

/** A code whose only message Meta did not answer, and the callback data a status of it brings back. */
const unanswered = async () => {
  const setup = liveOtp()

  setup.meta.answers.push(serverError)
  await startAt(setup.otp)

  return { ...setup, callback: echoOf(setup.meta) }
}

describe('a second message without an answer', () => {
  it('keeps open whether the code arrived', async () => {
    const { otp } = await sentTwice(serverError)

    await tellerOf(otp)(RECEIPT_STATUS.FAILED)

    await expect(otp.stats()).resolves.toMatchObject({
      outcomes: [{ result: RESULT.UNANSWERED, reason: DELIVERY_STATE.ACCEPTED }],
      estimatedCost: null
    })
  })
})

describe('the times of a code', () => {
  it('begin with the message that arrived first, whichever was sent first', async () => {
    const { otp } = await sentTwice(() => accepted(messageId(2)))

    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, {}, messageId(2))
    later(MINUTE_MS)
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)

    const journey = journeyIn(await recordPageOf(otp))

    expect(journey).toContain(minuteAt(NOON + WAIT_MS))
    expect(journey).not.toContain(minuteAt(NOON + WAIT_MS + MINUTE_MS))
  })

  it('do not put the acceptance after the delivery that revealed it', async () => {
    const { otp, callback } = await unanswered()
    const body = statusBody(messageId(1), RECEIPT_STATUS.DELIVERED, callback)

    later(HOUR_MS)
    await otp.handler(hook(body))

    await expect(itemsOf(otp)).resolves.toMatchObject([
      {
        dispatches: [
          { delivery: DELIVERY_STATE.DELIVERED, acceptedAt: endOfSecond(NOON), deliveredAt: endOfSecond(NOON) }
        ]
      }
    ])
  })
})

describe('news in the wrong order', () => {
  it('moves the acceptance back to the earliest of it', async () => {
    const { otp, callback } = await unanswered()
    const delivered = statusBody(messageId(1), RECEIPT_STATUS.DELIVERED, callback)

    later(MINUTE_MS)
    await tellerOf(otp)(RECEIPT_STATUS.READ, callback)
    await otp.handler(hook(delivered))

    await expect(itemsOf(otp)).resolves.toMatchObject([
      {
        dispatches: [{ acceptedAt: endOfSecond(NOON), deliveredAt: endOfSecond(NOON), readAt: NOON + MINUTE_MS }]
      }
    ])
  })
})

describe('news that overtakes the answer to the send', () => {
  it('dates the acceptance, in the report on health too', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(async () => {
      await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
      later(MINUTE_MS)

      return accepted(messageId(1))
    })

    await startAt(otp)
    await expect(itemsOf(otp)).resolves.toMatchObject([{ dispatches: [{ acceptedAt: NOON, deliveredAt: NOON }] }])
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON })
  })
})

describe('the last acceptance', () => {
  it('stays known when the person who got the message is erased', async () => {
    const { otp } = await startedOtp()

    await otp.erase({ to: PHONE })
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON })
  })

  it('is known when the first news comes days later', async () => {
    const { otp, callback } = await unanswered()

    later(2 * DAY_MS)
    await tellerOf(otp)(RECEIPT_STATUS.READ, callback)
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON + 2 * DAY_MS })
  })
})

describe('a code sent again after midnight', () => {
  it('stays as long as the day of its second message', async () => {
    fakeDate(SHORTLY_BEFORE_MIDNIGHT)

    const { otp, token } = await startedOtp({ historyDays: MONTH })

    later(WAIT_MS)
    await otp.resend({ ...ANYBODY, token })
    later(MONTH * DAY_MS - HOUR_MS)
    await otp.ready()
    await expect(otp.stats({ from: '2026-11-01' })).resolves.toMatchObject({ totals: { attempted: 1 } })
  })
})

describe('a message that is read much later', () => {
  it.each([
    [2 * HOUR_MS, '2 hr'],
    [2 * DAY_MS, '2 days']
  ])('tells so in hours or days: %i', async (delay, text) => {
    const { otp } = await startedPanel()

    later(delay)
    await tellerOf(otp)(RECEIPT_STATUS.READ)

    await expect(recordPageOf(otp)).resolves.toContain(t('chat.after', { event: en['delivery.read'], time: text }))
  })
})
