import { describe, expect, it } from 'vitest'
import { ACTION } from '../../src/panel/pages/settings.ts'
import {
  BLOCK_REASON,
  DELIVERY_STATE,
  DISPATCH_STATUS,
  RECEIPT_STATUS,
  VERIFICATION_STATE
} from '../../src/shared/constants.ts'
import { HOUR_MS, SECOND_MS } from '../../src/shared/time.ts'
import { ANYBODY, messageId, OTHER_PHONE, REQUEST } from '../helpers/fixtures.ts'
import {
  accepted,
  changeSettings,
  deliveriesOf,
  echoOf,
  freezeClock,
  heldSend,
  hook,
  itemsOf,
  later,
  liveOtp,
  META_ERROR,
  NOON,
  openPanel,
  PAYMENT_FAILED,
  refused,
  reportBody,
  secondsOf,
  startAt,
  statusBody,
  tellerOf,
  timesOut,
  together,
  tokenOf,
  WAIT_MS,
  watchedOtp
} from '../helpers/support.ts'

freezeClock()

describe('a refusal of a message that a webhook has already spoken of', () => {
  it('is no problem', async () => {
    const setup = watchedOtp()
    const { problems, tell } = setup
    const { sending, answer } = await heldSend(setup)

    await tell(RECEIPT_STATUS.DELIVERED, echoOf(setup.meta))
    answer(refused(META_ERROR.TOKEN))
    await expect(sending).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
    await expect(setup.otp.health()).resolves.toMatchObject({ recentProblems: [] })
    expect(problems).toEqual([])
  })
})

describe('a failure reported after the message was read', () => {
  it('changes nothing', async () => {
    const { otp, send, tell, problems } = watchedOtp()

    await send()
    await tell(RECEIPT_STATUS.READ)
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.READ])
    expect(problems).toEqual([])
  })
})

describe('a report by the owner of the number', () => {
  it('keeps the webhook from looking silent, even before Meta answers the send', async () => {
    const setup = liveOtp()
    const { sending, answer } = await heldSend(setup)

    later(SECOND_MS)
    await setup.otp.handler(hook(reportBody(messageId(1))))
    later(SECOND_MS)
    answer(accepted(messageId(1)))
    await sending
    later(HOUR_MS)
    await expect(setup.otp.health()).resolves.toMatchObject({ webhookSilent: false })
  })
})

describe('news from a clock that is behind', () => {
  it('does not come before the message', async () => {
    const { otp } = liveOtp()
    const before = NOON - SECOND_MS

    await startAt(otp)
    later(SECOND_MS)
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, { timestamp: secondsOf(before) })
    await otp.handler(hook(reportBody(messageId(1), before)))

    const [item] = await itemsOf(otp)

    expect(item).toMatchObject({ state: VERIFICATION_STATE.REPORTED, reportedAt: NOON })
    expect(item?.dispatches[0]?.deliveredAt).toBe(NOON)
  })
})

describe('a repeated request while sending is stopped', () => {
  it('answers a start and a resend alike, with what became of the first', async () => {
    const { otp, meta } = openPanel()

    meta.answers.push(timesOut)

    const sent = await otp.start(REQUEST)

    later(WAIT_MS)

    const again = { ...ANYBODY, token: tokenOf(sent), requestId: 'second-request' }
    const resent = await otp.resend(again)

    expect(resent.status).toBe(DISPATCH_STATUS.ACCEPTED)
    await changeSettings(otp, ACTION.PAUSE)
    await expect(startAt(otp, OTHER_PHONE)).resolves.toMatchObject({ reason: BLOCK_REASON.PAUSED })
    await expect(otp.start(REQUEST)).resolves.toMatchObject({ token: tokenOf(sent), status: DISPATCH_STATUS.UNKNOWN })
    await expect(otp.resend(again)).resolves.toMatchObject({ canEnterCode: true, status: DISPATCH_STATUS.ACCEPTED })
    expect(meta.sent).toHaveLength(2)
  })
})

describe('reports about two messages of one code', () => {
  it('do not leave the webhook looking silent', async () => {
    const setup = liveOtp()
    const { otp } = setup
    const token = tokenOf(await startAt(otp))

    later(WAIT_MS)

    const { sending, answer } = await heldSend(setup, () => otp.resend({ ...ANYBODY, token }))

    later(SECOND_MS)
    await otp.handler(together(reportBody(messageId(1)), reportBody(messageId(2))))
    answer(accepted(messageId(2)))
    await sending
    later(HOUR_MS)
    await expect(otp.health()).resolves.toMatchObject({ webhookSilent: false })
  })
})

describe('a failure that the same news contradicts', () => {
  it('is no problem in one webhook', async () => {
    const { otp, send, problems } = watchedOtp()
    const failure = statusBody(messageId(1), RECEIPT_STATUS.FAILED, PAYMENT_FAILED)

    await send()
    await otp.handler(together(failure, statusBody(messageId(1), RECEIPT_STATUS.READ)))
    expect(problems).toEqual([])
  })

  it('is no problem when the message is known only by the later news', async () => {
    const { otp, meta, send, tell, problems } = watchedOtp()

    meta.answers.push(timesOut)
    await send()
    await tell(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)
    await tell(RECEIPT_STATUS.READ, echoOf(meta))
    expect(problems).toEqual([])
    await expect(otp.stats()).resolves.toMatchObject({ totals: { delivered: 1, failed: 0 } })
  })
})
