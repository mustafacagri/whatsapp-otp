import { describe, expect, it } from 'vitest'
import { MAX_BODY_BYTES, RAW_BODY_HELP } from '../../src/http/webhook.ts'
import { ACCOUNT_EVENT, BAN_LIFTED, HANDSHAKE, TEMPLATE_STATUS, WEBHOOK_FIELD } from '../../src/meta/vocabulary.ts'
import { UNMATCHED_MS } from '../../src/options/policy.ts'
import {
  CHECK_REASON,
  DELIVERY_STATE,
  DISPATCH_STATUS,
  HEADER,
  HTTP_METHOD,
  HTTP_STATUS,
  PROBLEM_TYPE,
  RECEIPT_STATUS,
  ROUTE,
  VERIFICATION_STATE
} from '../../src/shared/constants.ts'
import { HOUR_MS, MINUTE_MS, SECOND_MS } from '../../src/shared/time.ts'
import { ANY_MESSAGE, LANGUAGE, messageId, OTHER_SENDER, TEMPLATE_NAME, UNSEEN_MESSAGE } from '../helpers/fixtures.ts'
import {
  accepted,
  codeIn,
  deliveriesOf,
  echoOf,
  eventBody,
  freezeClock,
  get,
  hook,
  itemsOf,
  later,
  liveOtp,
  META_ERROR,
  NOON,
  refused,
  reportBody,
  silenced,
  SITE,
  startAt,
  startedOtp,
  statusBody,
  statusOf,
  tellerOf,
  textOf,
  timesOut,
  tokenOf,
  UNDELIVERED,
  watchedOtp,
  WEBHOOK
} from '../helpers/support.ts'

const EARLY_MESSAGE = messageId('early')
const REPORTED_MESSAGE = messageId('early-report')
const STRAY_MESSAGE = messageId('stray')
const EARLIER_MESSAGE = messageId('earlier')
const LOST_MESSAGE = messageId('lost')
const CHALLENGE = '42'

freezeClock()

const signed = () => hook(statusBody(messageId(1), RECEIPT_STATUS.SENT))

const ask = (token: string) =>
  get(
    `${ROUTE.WEBHOOK}?${HANDSHAKE.MODE}=${HANDSHAKE.SUBSCRIBE}&${HANDSHAKE.CHALLENGE}=${CHALLENGE}&${HANDSHAKE.TOKEN}=${token}`
  )

describe('the webhook door', () => {
  it('answers the handshake for the right token only', async () => {
    const { otp } = liveOtp()

    await expect(textOf(otp, ask(WEBHOOK.verifyToken))).resolves.toBe(CHALLENGE)
    await expect(statusOf(otp, ask('wrong'))).resolves.toBe(HTTP_STATUS.FORBIDDEN)
  })

  it('refuses forged, oversized and unreadable bodies', async () => {
    const { otp } = await startedOtp()
    const forged = await otp.handler(hook(statusBody(messageId(1), RECEIPT_STATUS.DELIVERED), 'other-secret'))

    const large = await otp.handler(
      new Request(`${SITE}${ROUTE.WEBHOOK}`, {
        method: HTTP_METHOD.POST,
        body: 'x'.repeat(MAX_BODY_BYTES + 1)
      })
    )

    const unreadable = await otp.handler(hook('not an object'))

    expect([forged.status, large.status, unreadable.status]).toEqual([
      HTTP_STATUS.UNAUTHORIZED,
      HTTP_STATUS.PAYLOAD_TOO_LARGE,
      HTTP_STATUS.BAD_REQUEST
    ])

    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.ACCEPTED])
  })

  it("ignores another sender's events", async () => {
    const { otp } = await startedOtp()

    await otp.handler(hook(statusBody(messageId(1), RECEIPT_STATUS.DELIVERED, {}, OTHER_SENDER)))

    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.ACCEPTED])
  })

  it('refuses a GET that does not ask to subscribe', async () => {
    const { otp } = liveOtp()
    const query = `${HANDSHAKE.TOKEN}=${WEBHOOK.verifyToken}&${HANDSHAKE.CHALLENGE}=${CHALLENGE}`

    await expect(statusOf(otp, get(`${ROUTE.WEBHOOK}?${query}`))).resolves.toBe(HTTP_STATUS.FORBIDDEN)
  })
})

describe('delivery', () => {
  it('reads repeated and reversed statuses as the furthest one', async () => {
    const { otp } = await startedOtp()

    for (const status of [
      RECEIPT_STATUS.READ,
      RECEIPT_STATUS.SENT,
      RECEIPT_STATUS.DELIVERED,
      RECEIPT_STATUS.READ,
      RECEIPT_STATUS.FAILED
    ])
      await expect(statusOf(otp, hook(statusBody(messageId(1), status)))).resolves.toBe(HTTP_STATUS.OK)

    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.READ])
  })

  it('keeps a verification verified when its delivery arrives late', async () => {
    const { otp, meta, token } = await startedOtp()

    await otp.check({ token, code: codeIn(meta) })
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)

    await expect(itemsOf(otp)).resolves.toMatchObject([
      { state: VERIFICATION_STATE.VERIFIED, dispatches: [{ delivery: DELIVERY_STATE.DELIVERED }] }
    ])
  })

  it('shows why a message failed', async () => {
    const { otp } = await startedOtp()

    await tellerOf(otp)(RECEIPT_STATUS.FAILED, UNDELIVERED)

    await expect(itemsOf(otp)).resolves.toMatchObject([
      { dispatches: [{ delivery: DELIVERY_STATE.FAILED, errorCode: String(META_ERROR.UNDELIVERABLE) }] }
    ])
  })
})

describe('a webhook and an answer out of step', () => {
  it('finds a message whose answer never arrived, by callback data', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(timesOut)
    await startAt(otp)
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, echoOf(meta), LOST_MESSAGE)

    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.DELIVERED])
  })

  it.each([true, false])('joins a webhook that overtakes the answer; with callback data: %s', async withCallback => {
    const { otp, meta } = liveOtp()

    meta.answers.push(async () => {
      const callback = withCallback ? echoOf(meta) : {}

      await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, callback, EARLY_MESSAGE)

      return accepted(EARLY_MESSAGE)
    })

    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.DELIVERED])
  })

  it('treats an explained server error as unknown, and still takes its webhook', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(() => refused(1, HTTP_STATUS.SERVER_ERROR))

    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.UNKNOWN })
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, echoOf(meta), UNSEEN_MESSAGE)
    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.DELIVERED])
  })
})

describe('"I didn\'t request a code"', () => {
  it('ends the pending code', async () => {
    const { otp, meta, token } = await startedOtp()

    await otp.handler(hook(reportBody(messageId(1))))

    await expect(otp.check({ token, code: codeIn(meta) })).resolves.toEqual({
      verified: false,
      reason: CHECK_REASON.INACTIVE
    })

    await expect(otp.stats()).resolves.toMatchObject({ totals: { reported: 1 } })
  })

  it('flags a verified one without undoing it', async () => {
    const { otp, meta, token } = await startedOtp()

    await otp.check({ token, code: codeIn(meta) })
    await otp.handler(hook(reportBody(messageId(1))))

    await expect(itemsOf(otp, { reported: true })).resolves.toMatchObject([
      { state: VERIFICATION_STATE.VERIFIED, reportedAt: NOON }
    ])

    await expect(itemsOf(otp, { reported: false })).resolves.toEqual([])
  })

  it('applies a report that overtakes the answer', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(async () => {
      await otp.handler(hook(reportBody(REPORTED_MESSAGE)))

      return accepted(REPORTED_MESSAGE)
    })

    await startAt(otp)

    await expect(itemsOf(otp)).resolves.toMatchObject([{ state: VERIFICATION_STATE.REPORTED }])
  })
})

describe('account events', () => {
  it.each([
    [WEBHOOK_FIELD.ACCOUNT, { event: ACCOUNT_EVENT.BAN_CHANGED, ban_info: { waba_ban_state: BAN_LIFTED } }, []],
    [WEBHOOK_FIELD.ACCOUNT, { event: ACCOUNT_EVENT.BAN_CHANGED }, [PROBLEM_TYPE.ACCOUNT_RESTRICTED]],
    [
      WEBHOOK_FIELD.TEMPLATE,
      { event: TEMPLATE_STATUS.PAUSED, message_template_name: TEMPLATE_NAME, message_template_language: LANGUAGE },
      [PROBLEM_TYPE.TEMPLATE_PAUSED]
    ],
    [
      WEBHOOK_FIELD.TEMPLATE,
      { event: TEMPLATE_STATUS.DELETED, message_template_name: TEMPLATE_NAME },
      [PROBLEM_TYPE.TEMPLATE_MISSING]
    ],
    [WEBHOOK_FIELD.TEMPLATE, { event: TEMPLATE_STATUS.PAUSED, message_template_name: 'other' }, []]
  ])('turns %s %j into %j', async (field, value, expected) => {
    const { otp, problems } = watchedOtp()

    await otp.handler(hook(eventBody(field, value)))

    expect(problems.map(({ type }) => type)).toEqual(expected)
    await expect(otp.health()).resolves.toMatchObject({ lastWebhookAt: NOON })
  })
})

describe('a status that names no message of ours yet', () => {
  it('is kept with the message once the answer to the send arrives', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(async () => {
      await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)

      return accepted(messageId(1))
    })

    await startAt(otp)
    later(UNMATCHED_MS + MINUTE_MS)
    await otp.ready()
    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.DELIVERED])
  })

  it.each([
    [UNMATCHED_MS, DELIVERY_STATE.DELIVERED],
    [UNMATCHED_MS + 1, DELIVERY_STATE.SENT]
  ])('is kept only so long when no answer names it: after %i ms the message is %s', async (wait, delivery) => {
    const { otp, meta } = liveOtp()

    meta.answers.push(async () => {
      await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, {}, STRAY_MESSAGE)

      return timesOut()
    })

    const token = tokenOf(await startAt(otp))

    later(wait)
    await otp.ready()
    await tellerOf(otp)(RECEIPT_STATUS.SENT, echoOf(meta), STRAY_MESSAGE)
    await expect(otp.status({ token })).resolves.toMatchObject({ delivery })
  })
})

describe('the silence of the webhook', () => {
  it('notices when Meta accepts messages but never reports on them', async () => {
    const { otp } = await startedOtp()

    later(10 * MINUTE_MS - 1)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: false })
    later(1)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: true })
    await tellerOf(otp)(RECEIPT_STATUS.SENT, {}, ANY_MESSAGE)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: false })
  })

  it('counts the silence from the acceptance, not from the request', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(async () => {
      later(SECOND_MS)
      await tellerOf(otp)(RECEIPT_STATUS.SENT, {}, EARLIER_MESSAGE)
      later(SECOND_MS)

      return accepted(messageId(1))
    })

    await startAt(otp)
    later(HOUR_MS)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: true })
  })

  it('is not taken in by news about another message in the same millisecond', async () => {
    const { otp } = await startedOtp()

    await tellerOf(otp)(RECEIPT_STATUS.SENT, {}, EARLIER_MESSAGE)
    later(HOUR_MS)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: true })
  })

  it('is broken by news that overtook the answer to the send', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(async () => {
      await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
      later(SECOND_MS)

      return accepted(messageId(1))
    })

    await startAt(otp)
    later(HOUR_MS)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: false })
  })

  it('expects no news without a webhook', async () => {
    const { otp } = await startedOtp({ webhook: undefined })

    later(HOUR_MS)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: false })
  })
})

describe('the time of the last webhook', () => {
  it('counts only our own webhooks', async () => {
    const { otp } = liveOtp()

    await otp.handler(hook({}))
    await otp.handler(hook(statusBody(ANY_MESSAGE, RECEIPT_STATUS.SENT, {}, OTHER_SENDER)))
    await expect(otp.health()).resolves.toMatchObject({ lastWebhookAt: null })
    await tellerOf(otp)(RECEIPT_STATUS.SENT, {}, ANY_MESSAGE)
    await expect(otp.health()).resolves.toMatchObject({ lastWebhookAt: NOON })
  })
})

describe('a webhook', () => {
  it('that says it is too large is refused unread', async () => {
    const { otp } = liveOtp()
    const large = new Request(signed(), { headers: { [HEADER.CONTENT_LENGTH]: String(MAX_BODY_BYTES + 1) } })

    await expect(statusOf(otp, large)).resolves.toBe(HTTP_STATUS.PAYLOAD_TOO_LARGE)
    expect(large.bodyUsed).toBe(false)
  })

  it('whose body somebody has read is explained', async () => {
    const log = silenced()
    const { otp } = liveOtp()
    const request = signed()

    await request.text()
    await expect(statusOf(otp, request)).resolves.toBe(HTTP_STATUS.SERVER_ERROR)
    expect(log).toHaveBeenCalledWith(RAW_BODY_HELP)
  })
})
