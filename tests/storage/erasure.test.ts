import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { ACCOUNT_EVENT, WEBHOOK_FIELD } from '../../src/meta/vocabulary.ts'
import { IN_FLIGHT_MS } from '../../src/options/policy.ts'
import { CHECK_REASON, PROBLEM_TYPE, RECEIPT_STATUS } from '../../src/shared/constants.ts'
import { MINUTE_MS, SECOND_MS } from '../../src/shared/time.ts'
import { ANYBODY, CODE, CUSTOMER, messageId, OTHER_CUSTOMER, OTHER_PHONE, PHONE } from '../helpers/fixtures.ts'
import {
  accepted,
  codeIn,
  echoOf,
  en,
  eventBody,
  freezeClock,
  healthPageOf,
  heldSend,
  hook,
  itemsOf,
  later,
  liveOtp,
  META_ERROR,
  NOON,
  panelPageOf,
  PAYMENT_FAILED,
  PRICE,
  refused,
  reportBody,
  rowsOf,
  startedOtp,
  statusBody,
  tellerOf,
  temporaryDatabases,
  timesOut,
  tokenOf,
  UNDELIVERED,
  watchedPanel
} from '../helpers/support.ts'

freezeClock()

const temporaryDatabase = temporaryDatabases()

/** Two sends without an answer, a typed code, and news of one of the two just before or just after the erasure. */
const healthAfter = async (isErasedFirst: boolean, status: string, about: number) => {
  vi.setSystemTime(NOON)

  const { otp, meta, send, tell } = watchedPanel()

  meta.answers.push(timesOut, timesOut)

  const token = tokenOf(await send())

  later(MINUTE_MS)
  await otp.resend({ ...ANYBODY, token })
  later(SECOND_MS)
  await expect(otp.check({ token, code: codeIn(meta) })).resolves.toMatchObject({ verified: true })

  const news = () => tell(status, { ...UNDELIVERED, ...echoOf(meta, about) }, messageId(about))

  if (!isErasedFirst) await news()

  await otp.erase({ to: PHONE })

  if (isErasedFirst) await news()

  return otp.health()
}

describe('erasing a person', () => {
  it('leaves nothing of a message that was answered', async () => {
    const database = temporaryDatabase()
    const { otp, send, tell } = watchedPanel({ database })

    await send()
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    await otp.erase({ to: PHONE })
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ type: PROBLEM_TYPE.PAYMENT_REQUIRED }] })
    await otp.close()
    expect(rowsOf(database, 'SELECT id FROM dispatch')).toEqual([])
    expect(rowsOf(database, 'SELECT DISTINCT source FROM sighting')).toEqual([{ source: '' }])
  })

  it('leaves the problems of others, whatever became of its own messages', async () => {
    const { otp, meta, send, tell } = watchedPanel()

    await send(OTHER_PHONE)
    later(SECOND_MS)
    await otp.handler(hook(eventBody(WEBHOOK_FIELD.ACCOUNT, { event: ACCOUNT_EVENT.RESTRICTED })))
    meta.answers.push(() => refused(META_ERROR.UNDELIVERABLE))
    await send()
    await otp.erase({ to: PHONE })
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ type: PROBLEM_TYPE.ACCOUNT_RESTRICTED }] })
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
    await tell(RECEIPT_STATUS.DELIVERED)
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ type: PROBLEM_TYPE.ACCOUNT_RESTRICTED }] })
  })

  it('keeps that its message was refused, and not which', async () => {
    const database = temporaryDatabase()
    const { otp, meta, send } = watchedPanel({ database })

    meta.answers.push(() => refused(META_ERROR.TOKEN))
    await send()

    const id = meta.sent[0]?.callback ?? ''

    await otp.erase({ to: PHONE })

    await expect(otp.health()).resolves.toMatchObject({
      lastFailure: { at: NOON, errorCode: String(META_ERROR.TOKEN) }
    })

    await otp.close()
    expect(readFileSync(database).includes(id)).toBe(false)
  })
})

describe('an erasure', () => {
  it.each([
    [RECEIPT_STATUS.FAILED, 0],
    [RECEIPT_STATUS.DELIVERED, 0],
    [RECEIPT_STATUS.DELIVERED, 1]
  ])('changes nothing about sending, before or after a message is %s (%s)', async (status, about) => {
    const [newsFirst, erasedFirst] = [await healthAfter(false, status, about), await healthAfter(true, status, about)]

    expect(erasedFirst).toEqual(newsFirst)
    // The typed code proves the message that the news names.
    expect(newsFirst.lastWorkedAt).toBe(NOON + about * MINUTE_MS)
    expect(newsFirst.lastAcceptedAt).toBe(NOON + MINUTE_MS + SECOND_MS)
  })

  it('forgets one person and does not refund the day', async () => {
    const { otp } = liveOtp()
    const token = tokenOf(await otp.start({ ...ANYBODY, to: PHONE, ref: CUSTOMER }))

    await otp.start({ ...ANYBODY, to: OTHER_PHONE, ref: OTHER_CUSTOMER })

    await expect(otp.erase({ to: PHONE })).resolves.toEqual({
      verifications: 1,
      dispatches: 1,
      receipts: 0
    })

    await expect(otp.check({ token, code: CODE })).resolves.toMatchObject({ reason: CHECK_REASON.INACTIVE })
    await expect(itemsOf(otp)).resolves.toMatchObject([{ ref: OTHER_CUSTOMER }])
    await expect(otp.stats()).resolves.toMatchObject({ today: { used: 2 } })
    await expect(otp.erase({ ref: OTHER_CUSTOMER })).resolves.toMatchObject({ verifications: 1 })
    await expect(otp.erase({ to: 'x' })).rejects.toThrow(TypeError)
  })

  it('takes delivery data along', async () => {
    const { otp } = await startedOtp()

    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
    await expect(otp.erase({ to: PHONE })).resolves.toEqual({ verifications: 1, dispatches: 1, receipts: 1 })
  })
})

describe('a message of an erased person', () => {
  it('is in no report, whatever is told of it later', async () => {
    const { otp, meta, send, tell } = watchedPanel({ pricePerMessage: PRICE })

    meta.answers.push(timesOut)
    await send()
    await otp.erase({ to: PHONE })
    await tell(RECEIPT_STATUS.DELIVERED, echoOf(meta))

    const page = await panelPageOf(otp)
    const { totals } = await otp.stats()

    expect(Object.values(totals).every(count => count === 0)).toBe(true)
    expect(page).not.toContain('$1.00')
  })
})

/** Lets Meta refuse the next send to somebody else, and only then accept the held one. */
const answerAfterRefusal = async (
  { meta, send }: ReturnType<typeof watchedPanel>,
  { sending, answer }: Awaited<ReturnType<typeof heldSend>>
): Promise<void> => {
  later(SECOND_MS)
  meta.answers.push(() => refused(META_ERROR.TOKEN))
  await send(OTHER_PHONE)
  later(SECOND_MS)
  answer(accepted(messageId(1)))
  await sending
}

describe('news about a message that names no send, before its answer', () => {
  it.each([
    ['a receipt', statusBody(messageId(1), RECEIPT_STATUS.DELIVERED)],
    ['a report', reportBody(messageId(1))]
  ])('dates the acceptance although the person was erased meanwhile: %s', async (_name, body) => {
    const database = temporaryDatabase()
    const setup = watchedPanel({ database })
    const { otp } = setup
    const held = await heldSend(setup)

    await otp.handler(hook(body))
    await otp.erase({ to: PHONE })
    await answerAfterRefusal(setup, held)

    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON })
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
    await otp.close()

    expect(rowsOf(database, 'SELECT 1 FROM receipt UNION ALL SELECT 1 FROM abuse_report')).toEqual([])
  })
})

/** Holds the answer to a send and erases its person. */
const erasedWhileSending = async () => {
  const setup = watchedPanel()
  const held = await heldSend(setup)
  const callback = echoOf(setup.meta)

  await setup.otp.erase({ to: PHONE })
  later(SECOND_MS)

  return { ...setup, ...held, callback }
}

describe('news about a message whose person was erased meanwhile', () => {
  it.each([true, false])('dates its acceptance; names the send: %s', async isNamed => {
    const setup = await erasedWhileSending()
    const { otp, tell, callback } = setup

    await tell(RECEIPT_STATUS.DELIVERED, isNamed ? callback : {})
    await answerAfterRefusal(setup, setup)
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON + SECOND_MS })
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
  })

  it.each([true, false])('tells of a payment that failed; names the send: %s', async isNamed => {
    const { otp, tell, sending, answer, callback, problems } = await erasedWhileSending()

    await tell(RECEIPT_STATUS.FAILED, { ...PAYMENT_FAILED, ...(isNamed ? callback : {}) })
    answer(accepted(messageId(1)))
    await sending
    expect(problems).toMatchObject([{ type: PROBLEM_TYPE.PAYMENT_REQUIRED }])
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ type: PROBLEM_TYPE.PAYMENT_REQUIRED }] })
  })

  it('counts more than a refusal that follows', async () => {
    const { otp, tell, sending, answer, callback, problems } = await erasedWhileSending()

    await tell(RECEIPT_STATUS.READ, callback)
    answer(refused(META_ERROR.TOKEN))
    await sending
    expect(problems).toEqual([])
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: null })
  })
})

describe('a message without an answer whose person was erased', () => {
  it('is confirmed by a webhook that comes soon after', async () => {
    const { otp, meta, send, tell } = watchedPanel()

    meta.answers.push(timesOut)
    await send()
    await otp.erase({ to: PHONE })
    await tell(RECEIPT_STATUS.DELIVERED, echoOf(meta))
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON, lastFailure: null })
  })
})

describe('an answer to an erased send', () => {
  it('tells nothing when it comes later than anybody waits', async () => {
    const setup = watchedPanel()
    const { otp, problems } = setup
    const { sending, answer } = await heldSend(setup)

    await otp.erase({ to: PHONE })
    later(IN_FLIGHT_MS + 1)

    await otp.ready()
    answer(refused(META_ERROR.TOKEN))
    await sending
    expect(problems).toEqual([])
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [], lastFailure: null })
  })
})

describe('an answer of Meta that comes after the verification was erased', () => {
  it('still counts as an acceptance', async () => {
    const { otp, sending, answer } = await erasedWhileSending()

    answer(accepted(messageId(1)))
    await sending
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON + SECOND_MS })
    await expect(itemsOf(otp)).resolves.toEqual([])
  })
})

/** A message that arrived and was erased before Meta answered its send. */
const erasedInFlight = async () => {
  const setup = watchedPanel()
  const held = await heldSend(setup)

  await setup.tell(RECEIPT_STATUS.DELIVERED, echoOf(setup.meta))
  await setup.otp.erase({ to: PHONE })

  return { ...setup, ...held }
}

describe('the answer to a message that arrived and was erased', () => {
  it('is not taken for a newer acceptance', async () => {
    const { otp, sending, answer } = await erasedInFlight()

    later(SECOND_MS)
    answer(accepted(messageId(1)))
    await sending
    await expect(otp.health()).resolves.toMatchObject({ lastAcceptedAt: NOON })
  })

  it('is no problem when it refuses', async () => {
    const { otp, sending, answer, problems } = await erasedInFlight()

    answer(refused(META_ERROR.TOKEN))
    await sending
    expect(problems).toEqual([])
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [] })
  })
})
