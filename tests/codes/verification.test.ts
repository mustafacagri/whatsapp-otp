import { describe, expect, it } from 'vitest'
import { createSender } from '../../src/meta/sender.ts'
import { FAILURE } from '../../src/meta/vocabulary.ts'
import {
  CODE_DIGITS,
  LIFETIME_MS,
  MAX_MISSES,
  MIN_RESEND_LIFE_MS,
  REQUEST_ID_LENGTH
} from '../../src/options/policy.ts'
import { DEFAULT_PURPOSE } from '../../src/options/settings.ts'
import {
  BLOCK_REASON,
  CHECK_REASON,
  DELIVERY_STATE,
  DISPATCH_STATUS,
  HTTP_STATUS,
  LIMIT_REASON,
  VERIFICATION_STATE
} from '../../src/shared/constants.ts'
import { HOUR_MS, MINUTE_MS, nextUtcDay, SECOND_MS, SECONDS_PER_MINUTE } from '../../src/shared/time.ts'
import {
  ANYBODY,
  CLIENT_ADDRESS,
  COUNTRY_CODE,
  CUSTOMER,
  FOREIGN_PHONE,
  LANGUAGE,
  MESSAGE,
  messageId,
  OTHER_CUSTOMER,
  OTHER_LANGUAGE,
  OTHER_PHONE,
  PHONE,
  REQUEST,
  REQUEST_ID,
  SENDER_OPTIONS,
  SIGNUP
} from '../helpers/fixtures.ts'
import {
  accepted,
  codeIn,
  deliveriesOf,
  digits,
  freezeClock,
  itemsOf,
  later,
  liveOtp,
  META_ERROR,
  NOON,
  ORIGIN,
  refused,
  REUSED,
  startAt,
  startedOtp,
  timesOut,
  tokenOf,
  WAIT_MS,
  wrongCode
} from '../helpers/support.ts'

const INACTIVE_ANSWER = { verified: false, reason: CHECK_REASON.INACTIVE } as const
const EXHAUSTED_ANSWER = { verified: false, reason: CHECK_REASON.EXHAUSTED } as const

freezeClock()

describe('start and check', () => {
  it('sends a six-digit code and returns the proven number once', async () => {
    const { otp, meta } = liveOtp()
    const started = await otp.start({ ...ANYBODY, to: '+90 (532) 123 45-67', ref: CUSTOMER })

    expect(started).toMatchObject({
      canEnterCode: true,
      status: DISPATCH_STATUS.ACCEPTED,
      expiresAt: NOON + LIFETIME_MS
    })

    expect(meta.sent).toMatchObject([{ to: PHONE, language: LANGUAGE }])
    expect(codeIn(meta)).toMatch(digits(CODE_DIGITS))

    const answer = { token: tokenOf(started), code: ` ${codeIn(meta).replace(/^.../, '$& ')}` }

    await expect(otp.check(answer)).resolves.toEqual({
      verified: true,
      to: PHONE,
      purpose: DEFAULT_PURPOSE,
      ref: CUSTOMER
    })

    await expect(otp.check(answer)).resolves.toEqual(INACTIVE_ANSWER)
  })

  it('lets only one of many simultaneous correct checks win', async () => {
    const { otp, meta, token } = await startedOtp()
    const code = codeIn(meta)
    const results = await Promise.all(Array.from({ length: 20 }, () => otp.check({ token, code })))

    expect(results.filter(({ verified }) => verified)).toHaveLength(1)
  })

  it('counts wrong codes, spares half-typed ones, and refuses the right code after five', async () => {
    const { otp, meta, token } = await startedOtp()
    const code = codeIn(meta)
    const wrong = { token, code: wrongCode(code) }

    await expect(otp.check({ token, code: '12' })).resolves.toMatchObject({ attemptsLeft: MAX_MISSES })

    for (let attemptsLeft = MAX_MISSES - 1; attemptsLeft > 0; attemptsLeft -= 1)
      await expect(otp.check(wrong)).resolves.toMatchObject({ attemptsLeft })

    await expect(otp.check(wrong)).resolves.toEqual(EXHAUSTED_ANSWER)
    await expect(otp.check({ token, code })).resolves.toEqual(EXHAUSTED_ANSWER)
  })
})

describe('refusing a code', () => {
  it('refuses a code at its expiry, for another purpose, and under an unknown id', async () => {
    const { otp, meta } = liveOtp()
    const token = tokenOf(await otp.start({ ...ANYBODY, to: PHONE, purpose: SIGNUP }))
    const code = codeIn(meta)

    await expect(otp.check({ token, code, purpose: 'reset' })).resolves.toMatchObject({
      reason: CHECK_REASON.INACTIVE
    })

    await expect(otp.check({ token: 'nope', code, purpose: SIGNUP })).resolves.toMatchObject({
      reason: CHECK_REASON.INACTIVE
    })

    later(LIFETIME_MS)

    await expect(otp.check({ token, code, purpose: SIGNUP })).resolves.toMatchObject({
      reason: CHECK_REASON.EXPIRED
    })
  })

  it('cancels a pending code', async () => {
    const { otp, meta, token } = await startedOtp()

    await expect(otp.cancel({ token })).resolves.toEqual({ cancelled: true })
    await expect(otp.cancel({ token })).resolves.toEqual({ cancelled: false })

    await expect(otp.check({ token, code: codeIn(meta) })).resolves.toEqual(INACTIVE_ANSWER)
  })

  it('does not accept a code whose every send Meta refused', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(() => refused(META_ERROR.UNDELIVERABLE))

    const token = tokenOf(await startAt(otp))
    const code = codeIn(meta)
    const answers = [await otp.check({ token, code: wrongCode(code) }), await otp.check({ token, code })]

    // Both the same, so nobody learns which guess was right.
    expect(answers).toEqual([INACTIVE_ANSWER, INACTIVE_ANSWER])
  })
})

describe('a number that gets no code', () => {
  it.each([
    ['0532 123 45 67', BLOCK_REASON.INVALID_NUMBER],
    [FOREIGN_PHONE, BLOCK_REASON.CALLING_CODE]
  ])('blocks %s as %s without sending', async (to, reason) => {
    const { otp, meta } = liveOtp({ allowedCallingCodes: [COUNTRY_CODE] })

    await expect(otp.start({ ...ANYBODY, to })).resolves.toEqual({
      canEnterCode: false,
      status: DISPATCH_STATUS.BLOCKED,
      reason
    })

    expect(meta.sent).toEqual([])
  })
})

describe('sending a code again', () => {
  it('repeats the same code, language and deadline', async () => {
    const { otp, meta } = liveOtp()
    const started = await otp.start({ ...ANYBODY, to: PHONE, language: OTHER_LANGUAGE })
    const token = tokenOf(started)

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toEqual({
      canEnterCode: true,
      status: DISPATCH_STATUS.LIMITED,
      retryAfterSeconds: SECONDS_PER_MINUTE,
      reason: LIMIT_REASON.COOLDOWN
    })

    later(MINUTE_MS)
    await expect(otp.resend({ ...ANYBODY, token })).resolves.toEqual({ ...started, status: DISPATCH_STATUS.ACCEPTED })
    expect(meta.sent).toHaveLength(2)
    expect(meta.sent[1]).toMatchObject({ code: codeIn(meta), language: OTHER_LANGUAGE })
  })

  it('refuses when little time is left', async () => {
    const { otp, token } = await startedOtp()

    later(LIFETIME_MS - MIN_RESEND_LIFE_MS + 1)

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toEqual({
      canEnterCode: true,
      status: DISPATCH_STATUS.TOO_LATE
    })

    later(MIN_RESEND_LIFE_MS)

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toEqual({
      canEnterCode: false,
      status: DISPATCH_STATUS.INACTIVE
    })
  })

  it('keeps the code field closed when no message can have arrived', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(() => refused(META_ERROR.UNDELIVERABLE))

    const first = await startAt(otp)
    const token = tokenOf(first)

    expect(first).toMatchObject({ canEnterCode: false, retryAfterSeconds: SECONDS_PER_MINUTE })

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({
      canEnterCode: false,
      status: DISPATCH_STATUS.LIMITED
    })
  })
})

describe('a code that was sent again', () => {
  it('keeps the attempts already used', async () => {
    const { otp, meta, token } = await startedOtp()
    const wrong = wrongCode(codeIn(meta))

    await otp.check({ token, code: wrong })
    later(MINUTE_MS)
    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })

    await expect(otp.check({ token, code: wrong })).resolves.toMatchObject({ attemptsLeft: MAX_MISSES - 2 })
  })

  it('gives no attempts back when Meta refuses it', async () => {
    const { otp, meta, token } = await startedOtp()
    const code = codeIn(meta)

    await otp.check({ token, code: wrongCode(code) })
    later(MINUTE_MS)
    meta.answers.push(() => refused(META_ERROR.UNDELIVERABLE))

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({
      canEnterCode: true,
      status: DISPATCH_STATUS.REJECTED
    })

    await expect(otp.check({ token, code: wrongCode(code) })).resolves.toMatchObject({ attemptsLeft: MAX_MISSES - 2 })
    await expect(otp.check({ token, code })).resolves.toMatchObject({ verified: true })
  })
})

describe("how Meta's answer is read", () => {
  it('reports unknown, sends once, and still accepts the code', async () => {
    const { otp, meta } = liveOtp()

    meta.answers.push(timesOut)

    const started = await startAt(otp)

    expect(started).toMatchObject({ canEnterCode: true, status: DISPATCH_STATUS.UNKNOWN })
    expect(meta.sent).toHaveLength(1)

    await expect(otp.check({ token: tokenOf(started), code: codeIn(meta) })).resolves.toMatchObject({
      verified: true
    })
  })

  it.each([
    ['a gateway error', DISPATCH_STATUS.UNKNOWN, () => new Response('oops', { status: 502 })],
    ['an empty answer', DISPATCH_STATUS.UNKNOWN, () => new Response('{}', { status: HTTP_STATUS.OK })],
    ['a refusal', DISPATCH_STATUS.REJECTED, () => refused(META_ERROR.UNDELIVERABLE)]
  ])('reads %s as %s', async (_name, status, answer) => {
    const { otp, meta } = liveOtp()

    meta.answers.push(answer)

    await expect(startAt(otp)).resolves.toMatchObject({ status })
  })
})

describe('the next message', () => {
  it('waits for a limit that somebody else used up during the send', async () => {
    const { otp, meta } = liveOtp({ dailySendLimit: 2 })

    meta.answers.push(async () => {
      await startAt(otp, OTHER_PHONE)

      return accepted(messageId('slow'))
    })

    const first = await startAt(otp)
    const again = await otp.resend({ ...ANYBODY, token: tokenOf(first) })
    const untilTomorrow = (nextUtcDay(NOON) - NOON) / SECOND_MS

    expect(again).toMatchObject({ reason: LIMIT_REASON.DAILY_LIMIT, retryAfterSeconds: untilTomorrow })
    expect(first).toMatchObject({ retryAfterSeconds: untilTomorrow })
  })

  it('says how long the hourly limit of the number lasts once it is used up', async () => {
    const { otp, token } = await startedOtp({ limits: { perPhonePerHour: 2 } })

    later(MINUTE_MS)

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({
      retryAfterSeconds: (HOUR_MS - MINUTE_MS) / SECOND_MS
    })

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ reason: LIMIT_REASON.PHONE_HOUR })
  })
})

describe('a request id', () => {
  it('returns the first result instead of sending again', async () => {
    const { otp, meta } = liveOtp()
    const first = await otp.start(REQUEST)

    later(WAIT_MS)

    await expect(otp.start(REQUEST)).resolves.toEqual({
      ...first,
      retryAfterSeconds: 0
    })

    expect(meta.sent).toHaveLength(1)
    await expect(otp.start({ ...REQUEST, to: OTHER_PHONE })).rejects.toThrow(REUSED)
    await expect(otp.start({ ...REQUEST, ref: OTHER_CUSTOMER })).rejects.toThrow(REUSED)
  })

  it('is refused for another client, because the answer holds a credential', async () => {
    const { otp } = liveOtp()

    await otp.start({ to: PHONE, requestId: REQUEST_ID, client: CLIENT_ADDRESS })
    await expect(otp.start({ to: PHONE, requestId: REQUEST_ID, client: `${CLIENT_ADDRESS}0` })).rejects.toThrow(REUSED)
  })

  it('is refused for a neighbour in the same IPv6 network, though both share its limit', async () => {
    const { otp } = liveOtp()

    await otp.start({ ...REQUEST, client: '2001:db8::1' })
    await expect(otp.start({ ...REQUEST, client: '2001:db8::2' })).rejects.toThrow(REUSED)
  })

  it('offers no code that has ended', async () => {
    const { otp, meta } = liveOtp()
    const token = tokenOf(await otp.start(REQUEST))

    await otp.check({ token, code: codeIn(meta) })

    await expect(otp.start(REQUEST)).resolves.toEqual({
      canEnterCode: false,
      status: DISPATCH_STATUS.INACTIVE
    })
  })

  it.each([REQUEST_ID_LENGTH.MIN - 1, REQUEST_ID_LENGTH.MAX + 1].map(length => 'x'.repeat(length)))(
    'of the wrong length is refused %#',
    async requestId => {
      await expect(liveOtp().otp.start({ ...ANYBODY, to: PHONE, requestId })).rejects.toThrow(
        `${REQUEST_ID_LENGTH.MIN} to ${REQUEST_ID_LENGTH.MAX}`
      )
    }
  )
})

describe('a clock that is set back', () => {
  it('does not open a code again that has ended', async () => {
    const { otp, meta, token } = await startedOtp()

    later(LIFETIME_MS)
    await otp.ready()
    later(-LIFETIME_MS)

    await expect(otp.check({ token, code: codeIn(meta) })).resolves.toEqual({
      verified: false,
      reason: CHECK_REASON.EXPIRED
    })

    await expect(otp.cancel({ token })).resolves.toEqual({ cancelled: false })
    await expect(itemsOf(otp)).resolves.toMatchObject([{ state: VERIFICATION_STATE.EXPIRED }])
  })
})

describe('a code ended just before its send', () => {
  it('does not send a code that was erased just before', async () => {
    const { otp, meta } = liveOtp()

    await otp.ready()

    const [started] = await Promise.all([startAt(otp), otp.erase({ to: PHONE })])

    // The erase lands between the reservation and the send, which is then withdrawn.
    expect(started).toEqual({ canEnterCode: false, status: DISPATCH_STATUS.INACTIVE })
    expect(meta.sent).toEqual([])
    await expect(itemsOf(otp)).resolves.toEqual([])
  })

  it('gives a repeated request the same answer after it was withdrawn', async () => {
    const { otp, meta, token } = await startedOtp()
    const inputs = { ...ANYBODY, token, requestId: REQUEST_ID }

    later(MINUTE_MS)

    const [withdrawn] = await Promise.all([otp.resend(inputs), otp.cancel({ token })])

    await expect(otp.resend(inputs)).resolves.toEqual(withdrawn)
    expect(withdrawn).toMatchObject({ status: DISPATCH_STATUS.INACTIVE })
    expect(meta.sent).toHaveLength(1)
    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.ACCEPTED, DELIVERY_STATE.WITHHELD])
  })

  it('does not send a code that was cancelled just before', async () => {
    const { otp, meta, token } = await startedOtp()

    later(MINUTE_MS)

    const [resent, { cancelled }] = await Promise.all([otp.resend({ ...ANYBODY, token }), otp.cancel({ token })])

    expect(cancelled).toBe(true)
    expect(resent).toMatchObject({ status: DISPATCH_STATUS.INACTIVE })
    expect(meta.sent).toHaveLength(1)
  })
})

describe('an answer that proves nothing', () => {
  it.each([Response.redirect(`${ORIGIN}/`, HTTP_STATUS.SEE_OTHER), Response.error()])(
    'leaves the send unknown: %s',
    async response => {
      const { otp, meta } = liveOtp()

      meta.answers.push(() => response)
      await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.UNKNOWN })
      await expect(otp.health()).resolves.toMatchObject({ recentProblems: [] })
    }
  )

  it('names an unreadable answer with a code of our own', async () => {
    const sender = createSender({ ...SENDER_OPTIONS, fetch: () => Promise.resolve(Response.error()) })

    await expect(sender.send(MESSAGE)).resolves.toEqual({ status: DISPATCH_STATUS.UNKNOWN, code: FAILURE.UNREADABLE })
  })
})
