import { createHmac } from 'node:crypto'
import { ENCODING, HEADER, HTTP_METHOD, SHA256 } from '../shared/constants.ts'
import { codeOf, isRecord, records, sameText, text, type Json } from '../shared/guards.ts'
import { E164, withPlus } from '../shared/phone.ts'
import { SECOND_MS } from '../shared/time.ts'
import { HANDSHAKE, MESSAGE_TYPE, NOT_REQUESTED, WEBHOOK_FIELD } from './vocabulary.ts'

/** Stands for a time Meta did not give. */
export const NO_TIME = 0

/** The news about messages in one change. */
interface MessagesChange {
  phoneNumberId: string
  value: Json
}

export interface DeliveryStatus {
  messageId: string
  phoneNumberId: string
  /** `sent`, `delivered`, `read` or `failed`; Meta may add others. */
  status: string
  /** Unix milliseconds; 0 when Meta gave no time. */
  timestamp: number
  callbackData: string | undefined
  errorCode: string | undefined
}

/** A press of "I didn't request a code" under a code message. */
export interface AbuseReport {
  messageId: string
  phoneNumberId: string
  /** Unix milliseconds; 0 when Meta gave no time. */
  timestamp: number
}

/** What somebody wrote to the site's number. */
export interface TextMessage {
  phoneNumberId: string
  /** The writer's full number, or `null` when WhatsApp hides it behind a username. */
  from: string | null
  text: string
  /** Unix milliseconds; 0 when Meta gave no time. */
  timestamp: number
}

export interface AccountEvent {
  wabaId: string
  field: string
  value: Json
}

/** The value Meta puts in `X-Hub-Signature-256` for a body. */
export const signatureOf = (rawBody: Uint8Array | string, appSecret: string): string =>
  `${SHA256}=${createHmac(SHA256, appSecret).update(rawBody).digest(ENCODING.HEX)}`

/** Messages or statuses as Meta would bring them, signature included, to try a webhook without Meta. */
export const signedRequest = (url: URL | string, appSecret: string, phoneNumberId: string, news: object): Request => {
  const value = { metadata: { phone_number_id: phoneNumberId }, ...news }
  const body = JSON.stringify({ entry: [{ changes: [{ field: WEBHOOK_FIELD.MESSAGES, value }] }] })

  return new Request(url, {
    method: HTTP_METHOD.POST,
    headers: { [HEADER.SIGNATURE]: signatureOf(body, appSecret) },
    body
  })
}

/**
 * Checks `X-Hub-Signature-256` against the raw request body. Pass the bytes as received: a body that was parsed and
 * serialised again does not match.
 */
export const verifySignature = (
  rawBody: Uint8Array | string,
  header: string | null | undefined,
  appSecret: string
): boolean => {
  if (!header || appSecret === '') return false

  return sameText(signatureOf(rawBody, appSecret), header)
}

/** Meta's GET handshake: the challenge to answer with status 200, or `null` to refuse. */
export const verifySubscription = (query: Readonly<Json>, verifyToken: string): string | null => {
  const token = text(query[HANDSHAKE.TOKEN])

  if (verifyToken === '' || query[HANDSHAKE.MODE] !== HANDSHAKE.SUBSCRIBE) return null

  if (token === undefined || !sameText(token, verifyToken)) return null

  return text(query[HANDSHAKE.CHALLENGE]) ?? null
}

/** Meta's Unix seconds in milliseconds. */
const millisecondsOf = (value: unknown): number => {
  const milliseconds = Number(codeOf(value)) * SECOND_MS

  return Number.isSafeInteger(milliseconds) && milliseconds > 0 ? milliseconds : NO_TIME
}

const eventsIn = (body: unknown): AccountEvent[] => {
  if (!isRecord(body)) return []

  return records(body.entry).flatMap(entry => {
    const wabaId = text(entry.id) ?? ''

    return records(entry.changes).flatMap(({ field, value }) =>
      isRecord(value) ? [{ wabaId, field: text(field) ?? '', value }] : []
    )
  })
}

const messageEventsIn = (body: unknown): MessagesChange[] =>
  eventsIn(body).flatMap(({ field, value }) => {
    const { metadata } = value
    const phoneNumberId = isRecord(metadata) ? text(metadata.phone_number_id) : undefined

    return field === WEBHOOK_FIELD.MESSAGES && phoneNumberId !== undefined ? [{ phoneNumberId, value }] : []
  })

/** The delivery statuses in a parsed webhook body. Meta repeats and reorders them. */
export const parseStatuses = (body: unknown): DeliveryStatus[] =>
  messageEventsIn(body).flatMap(({ phoneNumberId, value }) =>
    records(value.statuses).flatMap(entry => {
      const messageId = text(entry.id)
      const status = text(entry.status)

      if (messageId === undefined || status === undefined) return []

      return [
        {
          messageId,
          phoneNumberId,
          status,
          timestamp: millisecondsOf(entry.timestamp),
          callbackData: text(entry.biz_opaque_callback_data),
          errorCode: codeOf(records(entry.errors)[0]?.code)
        }
      ]
    })
  )

const isNotRequested = ({ type, button }: Json): boolean =>
  type === MESSAGE_TYPE.BUTTON && isRecord(button) && button.payload === NOT_REQUESTED

/** The presses of "I didn't request a code" in a parsed webhook body. End the code that such a message carried. */
export const parseAbuseReports = (body: unknown): AbuseReport[] =>
  messageEventsIn(body).flatMap(({ phoneNumberId, value }) =>
    records(value.messages)
      .filter(isNotRequested)
      .flatMap(({ context, timestamp }) => {
        const messageId = isRecord(context) ? text(context.id) : undefined

        return messageId === undefined ? [] : [{ messageId, phoneNumberId, timestamp: millisecondsOf(timestamp) }]
      })
  )

const senderIn = ({ from }: Json): string | null => {
  const phone = withPlus(text(from) ?? '')

  return E164.test(phone) ? phone : null
}

export const parseTexts = (body: unknown): TextMessage[] =>
  messageEventsIn(body).flatMap(({ phoneNumberId, value }) =>
    records(value.messages)
      .filter(({ type }) => type === MESSAGE_TYPE.TEXT)
      .flatMap(message => {
        const written = isRecord(message.text) ? text(message.text.body) : undefined

        return written === undefined
          ? []
          : [{ phoneNumberId, from: senderIn(message), text: written, timestamp: millisecondsOf(message.timestamp) }]
      })
  )

export const parseAccountEvents = (body: unknown): AccountEvent[] =>
  eventsIn(body).filter(({ field }) => field !== WEBHOOK_FIELD.MESSAGES)
