import { describe, expect, it, vi } from 'vitest'
import { FAILURE } from '../../src/meta/vocabulary.ts'
import {
  DELIVERY_STATE,
  DISPATCH_STATUS,
  HTTP_STATUS,
  PROBLEM_TYPE,
  RECEIPT_STATUS
} from '../../src/shared/constants.ts'
import { DAY_MS, SECOND_MS } from '../../src/shared/time.ts'
import { Database } from '../../src/storage/database.ts'
import { messageId, OTHER_PHONE, phoneAt } from '../helpers/fixtures.ts'
import {
  codeIn,
  deliveriesOf,
  echoOf,
  en,
  endOfSecond,
  freezeClock,
  healthPageOf,
  heldSend,
  later,
  META_ERROR,
  MONTH,
  NOON,
  OPEN_PANEL,
  PAYMENT_FAILED,
  refused,
  rowsOf,
  secondsOf,
  startAt,
  statusBody,
  temporaryDatabases,
  timesOut,
  together,
  tokenOf,
  unreachable,
  watchedPanel
} from '../helpers/support.ts'

freezeClock()

const temporaryDatabase = temporaryDatabases()

const reopenedOn = async (database: string) => {
  const setup = watchedPanel({ database, historyDays: MONTH })

  await setup.otp.ready()

  return setup
}

describe('a failure that is corrected by a later webhook', () => {
  it('is no problem any more', async () => {
    const { otp, send, tell, problems } = watchedPanel()

    await send()
    later(SECOND_MS)
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
    later(SECOND_MS)
    await tell(RECEIPT_STATUS.READ)

    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.READ])
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [] })
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.works'])
    expect(problems).toHaveLength(1)
  })

  it('leaves the same problem of another message', async () => {
    const { otp, send, tell } = watchedPanel()

    await send()
    await send(OTHER_PHONE)
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED, messageId(2))
    later(SECOND_MS)
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    await tell(RECEIPT_STATUS.DELIVERED)
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ at: NOON }] })
  })
})

describe('a failure', () => {
  it('is looked at once, however often its webhook names the message', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(timesOut)
    await send()

    const callback = echoOf(meta)
    const read = vi.spyOn(Database.prototype, 'get')

    await otp.handler(
      together(
        statusBody(messageId(1), RECEIPT_STATUS.SENT, callback),
        statusBody(messageId(1), RECEIPT_STATUS.FAILED, { ...callback, ...PAYMENT_FAILED })
      )
    )

    const looks = read.mock.calls.filter(([sql]) => sql.includes('SELECT r.error'))

    expect(looks).toHaveLength(1)
  })

  it('is forgotten with the history, once a code was accepted', async () => {
    const database = temporaryDatabase()
    const { otp, send, tell } = watchedPanel({ database, historyDays: MONTH })

    await send()
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    await otp.close()
    later(2 * MONTH * DAY_MS)

    const { otp: reopened } = await reopenedOn(database)

    await startAt(reopened)
    await reopened.close()

    const { otp: last } = await reopenedOn(database)

    await last.close()
    expect(rowsOf(database, 'SELECT 1 FROM sighting UNION ALL SELECT 1 FROM problem')).toEqual([])
  })
})

describe('a code that did not go out', () => {
  it('is what the health page says while Meta cannot be reached, and until a code goes out again', async () => {
    const { otp, meta, send } = watchedPanel()

    await send()
    later(SECOND_MS)
    meta.answers.push(unreachable)
    await send(OTHER_PHONE)

    await expect(otp.health()).resolves.toMatchObject({
      lastFailure: { at: NOON + SECOND_MS, errorCode: FAILURE.NETWORK }
    })

    const during = await healthPageOf(otp)

    expect(during).toContain(en['check.sending.failed'])
    expect(during).toContain(en['reason.network'])
    expect(during).not.toContain(en['health.fine'])
    expect(during).not.toContain(en['problems.none'])

    later(DAY_MS)
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failed'])
    await send()

    const after = await healthPageOf(otp)

    expect(after).toContain(en['check.sending.works'])
    expect(after).not.toContain(en['check.sending.failed'])
  })

  it('counts when Meta gave no answer, unless a webhook tells that it has the message', async () => {
    const { otp, meta, send, tell } = watchedPanel()

    meta.answers.push(timesOut)
    await send()
    await expect(healthPageOf(otp)).resolves.toContain(en['result.unanswered'])
    await tell(RECEIPT_STATUS.SENT, echoOf(meta))
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: null })
  })
})

describe('the last code that did not go out', () => {
  it('says nothing about sending when the number is not on WhatsApp', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(() => refused(META_ERROR.UNDELIVERABLE))
    await send()
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: null })
  })

  it('is still the last one when an unanswered send turns out to have arrived', async () => {
    const setup = watchedPanel()
    const { otp, meta, send, tell } = setup
    const { sending, answer } = await heldSend(setup)
    const callback = echoOf(meta)

    later(SECOND_MS)
    meta.answers.push(unreachable)
    await send(OTHER_PHONE)
    later(SECOND_MS)
    answer(new Response(null, { status: HTTP_STATUS.SERVER_ERROR }))
    await sending
    await tell(RECEIPT_STATUS.DELIVERED, { ...callback, timestamp: secondsOf(NOON) })

    await expect(otp.health()).resolves.toMatchObject({
      lastAcceptedAt: endOfSecond(NOON),
      lastFailure: { at: NOON + SECOND_MS, status: DISPATCH_STATUS.REJECTED, errorCode: FAILURE.NETWORK }
    })
  })

  it('is not said of one that nobody confirmed, nor of one whose code was typed in', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(timesOut)

    const token = tokenOf(await send())
    const before = await healthPageOf(otp)

    expect(before).toContain(en['check.sending.unconfirmed'])
    expect(before).not.toContain(en['check.sending.failed'])
    await otp.check({ token, code: codeIn(meta) })
    await expect(otp.health()).resolves.toMatchObject({ lastFailure: null })
  })

  it('is listed beside an older problem of another kind', async () => {
    const { otp, meta, send, tell } = watchedPanel()

    await send()
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    later(SECOND_MS)
    meta.answers.push(unreachable)
    await send(OTHER_PHONE)

    const page = await healthPageOf(otp)

    expect(page).toContain(en['problem.payment_required'])
    expect(page).toContain(en['reason.network'])
  })
})

describe('an open problem', () => {
  it.each([MONTH / 2, 2 * MONTH])(
    'stays when a webhook told of it and nothing was accepted since, %s days later too',
    async days => {
      const database = temporaryDatabase()
      const { otp, send, tell } = watchedPanel({ database, historyDays: MONTH })

      await send()
      later(SECOND_MS)
      await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
      await otp.close()
      later(days * DAY_MS)

      const { otp: reopened } = await reopenedOn(database)

      await expect(healthPageOf(reopened)).resolves.toContain(en['check.sending.failing'])
    }
  )

  it('stays without a webhook too, for as long as nothing was accepted since', async () => {
    const { otp, meta, send } = watchedPanel({ webhook: undefined })

    await send()
    later(SECOND_MS)
    meta.answers.push(() => refused(META_ERROR.TOKEN))
    await send(OTHER_PHONE)
    later(DAY_MS + 1)

    const page = await healthPageOf(otp)

    expect(page).toContain(en['check.sending.failing'])
    expect(page).toContain(en['problems.now'])
    expect(page).not.toContain(en['check.sending.failed'])
  })
})

describe('a refusal in the same moment as an acceptance', () => {
  it('is not called working', async () => {
    const { otp, meta, send } = watchedPanel()

    await send()
    meta.answers.push(() => refused(META_ERROR.TOKEN))
    await send(OTHER_PHONE)

    const page = await healthPageOf(otp)

    expect(page).toContain(en['check.sending.failing'])
    expect(page).not.toContain(en['check.sending.works'])
  })
})

describe('the health page', () => {
  it('stops calling sending broken once Meta accepts a code again', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(() => refused(META_ERROR.TOKEN))
    await send()
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.failing'])
    later(1)
    await send(phoneAt(1))
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.works'])
  })

  it('says that a problem holds only while nothing has been accepted since', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(() => refused(META_ERROR.TOKEN))
    await send()
    await expect(healthPageOf(otp)).resolves.toContain(en['problems.now'])
    later(SECOND_MS)
    await send(OTHER_PHONE)

    const page = await healthPageOf(otp)

    expect(page).toContain(en['problems.recent'])
    expect(page).not.toContain(en['problems.now'])
  })

  it('keeps the advice of two problems that a translation calls the same', async () => {
    const SAME = 'Sending fails'

    const messages = {
      en: { [`problem.${PROBLEM_TYPE.TOKEN_EXPIRED}`]: SAME, [`problem.${PROBLEM_TYPE.PAYMENT_REQUIRED}`]: SAME }
    }

    const { otp, meta, send } = watchedPanel({ panel: { ...OPEN_PANEL, messages } })

    meta.answers.push(
      () => refused(META_ERROR.TOKEN),
      () => refused(META_ERROR.PAYMENT)
    )

    await send()
    await send(OTHER_PHONE)

    const page = await healthPageOf(otp)
    const rows = page.matchAll(new RegExp(`<strong>${SAME}</strong>`, 'g'))

    expect([...rows]).toHaveLength(Object.keys(messages.en).length)
    expect(page).toContain(en['advice.token_expired'])
    expect(page).toContain(en['advice.payment_required'])
  })
})
