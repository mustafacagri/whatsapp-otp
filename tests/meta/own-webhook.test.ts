import { describe, expect, it } from 'vitest'
import { MESSAGE_TYPE, UNDELIVERABLE } from '../../src/meta/vocabulary.ts'
import { signatureOf } from '../../src/meta/webhook.ts'
import {
  createInboundRequest,
  isSamePhone,
  parseAbuseReports,
  parseInboundMessages,
  parseStatuses,
  verifySignature,
  verifySubscription
} from '../../src/send.ts'
import { RECEIPT_STATUS } from '../../src/shared/constants.ts'
import { messageId, OTHER_PHONE, OTHER_SENDER, PHONE, PHONE_NUMBER_ID } from '../helpers/fixtures.ts'
import {
  echoing,
  messagesBody,
  NOON,
  reportBody,
  secondsOf,
  statusBody,
  UNDELIVERED,
  WEBHOOK
} from '../helpers/support.ts'

/** The example of RFC 4231, so that the check does not rest on our own signature. */
const KNOWN = {
  secret: 'Jefe',
  body: 'what do ya want for nothing?',
  signature: 'sha256=5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'
}

/** Repeats of a message that make it longer than any that was asked for. */
const TOO_LONG = 100
const CHALLENGE = '1158201444'
const NOTE = 'challenge-7'
const REFUSED = 'is refused with %s'

/** The query as Meta sends it, spelled out here so that a changed name in the package shows. */
const queryOf = (token: string, mode = 'hub.mode=subscribe') =>
  Object.fromEntries(new URLSearchParams(`${mode}&hub.challenge=${CHALLENGE}&hub.verify_token=${token}`))

describe('the signature of a webhook of your own', () => {
  it('fits the bytes as they came, as text or as a buffer', () => {
    expect(verifySignature(KNOWN.body, KNOWN.signature, KNOWN.secret)).toBe(true)
    expect(verifySignature(Buffer.from(KNOWN.body), KNOWN.signature, KNOWN.secret)).toBe(true)
  })

  it.each([
    ['another body', `${KNOWN.body} `, KNOWN.signature, KNOWN.secret],
    ['another secret', KNOWN.body, KNOWN.signature, 'jefe'],
    ['no header', KNOWN.body, undefined, KNOWN.secret],
    ['a header without its prefix', KNOWN.body, KNOWN.signature.slice('sha256='.length), KNOWN.secret],
    ['an empty secret', KNOWN.body, signatureOf(KNOWN.body, ''), '']
  ])(REFUSED, (_name, body, header, secret) => {
    expect(verifySignature(body, header, secret)).toBe(false)
  })
})

describe('the handshake of a webhook of your own', () => {
  it('returns the challenge', () => {
    expect(verifySubscription(queryOf(WEBHOOK.verifyToken), WEBHOOK.verifyToken)).toBe(CHALLENGE)
  })

  it.each([
    ['another token', queryOf('guess'), WEBHOOK.verifyToken],
    ['another mode', queryOf(WEBHOOK.verifyToken, 'hub.mode=unsubscribe'), WEBHOOK.verifyToken],
    ['no token of yours', queryOf(''), '']
  ])(REFUSED, (_name, query, verifyToken) => {
    expect(verifySubscription(query, verifyToken)).toBeNull()
  })
})

describe('the news in a webhook of your own', () => {
  it('names the message, its sender, the time, the reason and what was sent along', () => {
    const news = { ...UNDELIVERED, ...echoing(NOTE), timestamp: secondsOf(NOON) }
    const body = statusBody(messageId(1), RECEIPT_STATUS.FAILED, news, OTHER_SENDER)

    expect(parseStatuses(body)).toEqual([
      {
        messageId: messageId(1),
        phoneNumberId: OTHER_SENDER,
        status: RECEIPT_STATUS.FAILED,
        timestamp: NOON,
        callbackData: NOTE,
        errorCode: UNDELIVERABLE
      }
    ])

    expect(parseAbuseReports(body)).toEqual([])
  })

  it('tells of a person who did not request the code', () => {
    const body = reportBody(messageId(1), NOON)

    expect(parseAbuseReports(body)).toEqual([
      { messageId: messageId(1), phoneNumberId: PHONE_NUMBER_ID, timestamp: NOON }
    ])

    expect(parseStatuses(body)).toEqual([])
  })

  it.each([null, true, {}, { entry: [{ changes: [null] }] }])('is none in %j', body => {
    expect(parseStatuses(body)).toEqual([])
    expect(parseAbuseReports(body)).toEqual([])
  })
})

describe('messages of visitors, for a site that keeps its requests itself', () => {
  it('come with who wrote them, and as they were asked for', () => {
    const { code, text, link } = createInboundRequest({ inboundNumber: OTHER_PHONE, text: 'Sign in  to\nAcme: {code}' })
    const from = PHONE.slice(1)

    const body = messagesBody({
      messages: [
        { type: MESSAGE_TYPE.TEXT, from, text: { body: `${text} ` } },
        { type: MESSAGE_TYPE.TEXT, text: { body: text } },
        { type: MESSAGE_TYPE.TEXT, from, text: { body: text.repeat(TOO_LONG) } },
        { type: MESSAGE_TYPE.TEXT, from },
        { type: MESSAGE_TYPE.BUTTON, from, text: { body: text } }
      ]
    })

    expect(text).toBe(`Sign in to Acme: ${code}`)
    expect(link).toContain(OTHER_PHONE.slice(1))

    expect(parseInboundMessages(body)).toEqual([
      { phoneNumberId: PHONE_NUMBER_ID, from: PHONE, text, timestamp: 0 },
      { phoneNumberId: PHONE_NUMBER_ID, from: null, text, timestamp: 0 }
    ])
  })

  it('are compared by phone, not by how the number is written', () => {
    expect(isSamePhone('+5215512345678', '+525512345678')).toBe(true)
    expect(isSamePhone(PHONE, OTHER_PHONE)).toBe(false)
  })
})
