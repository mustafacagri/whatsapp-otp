import { describe, expect, it } from 'vitest'
import { FAILURE } from '../../src/meta/vocabulary.ts'
import { DISPATCH_STATUS, HTTP_STATUS, PROBLEM_TYPE, RECEIPT_STATUS, ROUTE } from '../../src/shared/constants.ts'
import { HOUR_MS, SECOND_MS } from '../../src/shared/time.ts'
import { ANYBODY, messageId, OTHER_PHONE, PHONE, phoneAt } from '../helpers/fixtures.ts'
import {
  accepted,
  codeIn,
  echoOf,
  en,
  freezeClock,
  get,
  healthPageOf,
  heldSend,
  later,
  META_ERROR,
  NOON,
  PAYMENT_FAILED,
  refused,
  secondsOf,
  statusOf,
  timesOut,
  tokenOf,
  UNDELIVERED,
  WAIT_MS,
  watchedPanel
} from '../helpers/support.ts'

const UNCONFIRMED = { lastFailure: { at: NOON, status: DISPATCH_STATUS.UNKNOWN, errorCode: FAILURE.TIMEOUT } }

freezeClock()

describe('a typed code', () => {
  it('proves that its only message arrived, also once its person is erased', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(() => {
      later(SECOND_MS)

      return timesOut()
    })

    const token = tokenOf(await send())

    await expect(otp.health()).resolves.toMatchObject(UNCONFIRMED)
    await otp.check({ token, code: codeIn(meta) })
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: null })
    await otp.erase({ to: PHONE })
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: null })
  })

  it.each([true, false])('proves nothing about a message when another one brought it; erased: %s', async isErased => {
    const { otp, meta, send, tell } = watchedPanel()
    const token = tokenOf(await send())

    await tell(RECEIPT_STATUS.DELIVERED)
    later(WAIT_MS)
    meta.answers.push(timesOut)
    await otp.resend({ ...ANYBODY, token })
    await otp.check({ token, code: codeIn(meta) })

    if (isErased) await otp.erase({ to: PHONE })

    await expect(otp.health()).resolves.toMatchObject({
      lastFailure: { ...UNCONFIRMED.lastFailure, at: NOON + WAIT_MS }
    })
  })

  it('proves that a message arrived when every other one failed', async () => {
    const { otp, meta, send, tell } = watchedPanel()
    const token = tokenOf(await send())

    await tell(RECEIPT_STATUS.FAILED, UNDELIVERED)
    later(WAIT_MS)
    meta.answers.push(timesOut)
    await otp.resend({ ...ANYBODY, token })
    await otp.check({ token, code: codeIn(meta) })
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: null })
  })
})

describe('a code that was typed in although Meta gave no answer', () => {
  it.each([true, false])('shows that sending works again; the failure before was a refusal: %s', async isRefused => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(isRefused ? () => refused(META_ERROR.TOKEN) : timesOut, timesOut)
    await send(OTHER_PHONE)
    later(WAIT_MS)

    const token = tokenOf(await send())
    const before = await healthPageOf(otp)

    await otp.check({ token, code: codeIn(meta, 1) })

    const after = await healthPageOf(otp)

    expect(before).not.toContain(en['check.sending.works'])
    expect(after).toContain(en['check.sending.works'])
    await otp.erase({ to: PHONE })
    await expect(healthPageOf(otp)).resolves.toBe(after)
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: null, lastWorkedAt: NOON + WAIT_MS })
  })

  it('does not hide a refusal that came after its message', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(timesOut, () => refused(META_ERROR.TOKEN))

    const token = tokenOf(await send())

    later(SECOND_MS)
    await send(OTHER_PHONE)
    await otp.check({ token, code: codeIn(meta) })
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
  })
})

describe('a failure that is found out late', () => {
  it.each([true, false])('is as old as its news; the news names the send: %s', async isNamed => {
    const setup = watchedPanel()
    const { otp, meta, send, tell, problems } = setup
    const { sending, answer } = await heldSend(setup)
    const callback = isNamed ? echoOf(meta) : {}

    later(SECOND_MS)
    await tell(RECEIPT_STATUS.FAILED, { ...PAYMENT_FAILED, ...callback })
    later(SECOND_MS)
    await send(OTHER_PHONE)
    later(SECOND_MS)
    answer(accepted(messageId(1)))
    await sending

    expect(problems).toMatchObject([{ type: PROBLEM_TYPE.PAYMENT_REQUIRED, at: NOON + SECOND_MS }])
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON + 2 * SECOND_MS })
  })

  it('does not make anybody hear of the same problem twice within the hour', async () => {
    const { meta, send, tell, problems } = watchedPanel()
    const old = { ...PAYMENT_FAILED, timestamp: secondsOf(NOON) }

    await send()
    await send(OTHER_PHONE)
    await send(phoneAt(1))
    later(2 * WAIT_MS)
    await tell(RECEIPT_STATUS.FAILED, old)
    later(WAIT_MS)
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED, messageId(2))
    expect(problems).toHaveLength(1)
    later(HOUR_MS)
    // News of an old failure is news all the same.
    await tell(RECEIPT_STATUS.FAILED, old, messageId(meta.sent.length))
    expect(problems).toHaveLength(2)
  })

  it('is not older than a message that was accepted earlier in the same second', async () => {
    const { otp, send, tell } = watchedPanel()

    await send()
    later(SECOND_MS / 2)
    await send(OTHER_PHONE)
    later(SECOND_MS / 2 - 1)
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
  })
})

describe('an answer that names a message we have already', () => {
  it('is an unreadable one', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(
      () => accepted(messageId(1)),
      () => accepted(messageId(1))
    )

    await send()
    later(SECOND_MS)
    await send(OTHER_PHONE)
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: { errorCode: FAILURE.UNREADABLE } })
    await otp.erase({ to: OTHER_PHONE })
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: { errorCode: FAILURE.UNREADABLE } })
    await expect(statusOf(otp, get(ROUTE.HEALTH))).resolves.toBe(HTTP_STATUS.OK)
  })
})

describe('late news of a message whose answer was lost', () => {
  it.each([true, false])('does not hide a refusal that came after it was sent; erased: %s', async isErased => {
    const { otp, meta, send, tell } = watchedPanel()

    meta.answers.push(timesOut, () => refused(META_ERROR.TOKEN))
    await send()
    later(SECOND_MS)
    await send(OTHER_PHONE)
    later(WAIT_MS)
    await tell(RECEIPT_STATUS.READ, echoOf(meta))

    if (isErased) await otp.erase({ to: PHONE })

    await expect(otp.health()).resolves.toMatchObject({ lastWorkedAt: NOON, lastFailure: { at: NOON + SECOND_MS } })
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
  })
})

describe('two messages of the same millisecond', () => {
  it.each([true, false])('do not prove each other; erased: %s', async isErased => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(timesOut, timesOut)

    const token = tokenOf(await send())

    await send(OTHER_PHONE)
    await otp.check({ token, code: codeIn(meta) })

    if (isErased) await otp.erase({ to: PHONE })

    await expect(otp.health()).resolves.toMatchObject(UNCONFIRMED)
  })
})
