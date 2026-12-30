import { randomInt } from 'node:crypto'
import { snapshotOf, type Fields } from '../options/input.ts'
import { CODE_DIGITS } from '../options/policy.ts'
import { templateOf } from '../options/template.ts'
import { assertBetween, assertFunctions, assertObjects, assertText, assertValid } from '../shared/assert.ts'
import { DECIMAL, DISPATCH_STATUS, HTTP_METHOD, HTTP_STATUS } from '../shared/constants.ts'
import { causeCodeOf, isRecord, records, text } from '../shared/guards.ts'
import { E164, withPlus } from '../shared/phone.ts'
import { MINUTE_MS } from '../shared/time.ts'
import type { WhatsAppOtpOptions } from '../types.ts'
import {
  BODY,
  COPY_BUTTON,
  DEFAULT_API_VERSION,
  DEFAULT_TIMEOUT_MS,
  DIGITS,
  EDGE,
  explanationIn,
  FAILURE,
  graphUrl,
  jsonHeaders,
  jsonOf,
  MESSAGE_TYPE,
  MESSAGING_PRODUCT,
  NO_REDIRECT,
  PARAMETER_TYPE,
  RECIPIENT_TYPE,
  THROTTLED,
  TIMEOUT_ERROR,
  TOKEN
} from './vocabulary.ts'

const MAX_CODE_LENGTH = 15

/** Within the time a delivery status waits for its send to be answered. */
const MAX_TIMEOUT_MS = MINUTE_MS
const GENERATED_LENGTH = { DEFAULT: CODE_DIGITS, MIN: 4, MAX: 10 } as const

/** Connection failures that happen before a request can leave this machine. */
const NEVER_LEFT: ReadonlySet<string> = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT'
])

const CONFIG_FIELDS: Fields<ClientConfig> = {
  accessToken: true,
  apiVersion: true,
  fetch: true,
  phoneNumberId: true,
  timeoutMs: true
}

const SEND_FIELDS: Fields<SendInput> = { to: true, code: true, template: true, language: true, callbackData: true }

export interface ClientConfig extends Pick<WhatsAppOtpOptions, 'apiVersion' | 'fetch' | 'phoneNumberId' | 'timeoutMs'> {
  /** A permanent system user token. Keep it on the server. */
  accessToken: string
}

/** The input of the sender. */
export interface SendInput {
  /** Recipient with country code, for example `+905321234567`. */
  to: string
  /** 1 to 15 characters. */
  code: string
  /** Name of an approved authentication template with a copy-code button. */
  template: string
  /** The template's exact language code, for example `tr` or `en_US`. */
  language: string
  /** Returned in this message's status webhooks. */
  callbackData?: string | undefined
}

/** Meta took the message; delivery arrives by webhook. */
export interface SendAccepted {
  status: typeof DISPATCH_STATUS.ACCEPTED
  messageId: string
}

/** It was certainly not sent. */
export interface SendRejected {
  status: typeof DISPATCH_STATUS.REJECTED
  code: string
  retryable: boolean
}

/** No clear answer came back, so it may have been sent. Sending again can deliver it twice. */
export interface SendUnknown {
  status: typeof DISPATCH_STATUS.UNKNOWN
  code: string
}

export type SendResult = SendAccepted | SendRejected | SendUnknown

export interface Sender {
  send: (input: SendInput) => Promise<SendResult>
}

const unanswered = (code: string): SendUnknown => ({ status: DISPATCH_STATUS.UNKNOWN, code })

const rejected = (code: string, retryable: boolean): SendRejected => ({
  status: DISPATCH_STATUS.REJECTED,
  code,
  retryable
})

const messageOf = ({ to, code, template, language, callbackData }: SendInput) => {
  const parameters = [{ type: PARAMETER_TYPE, text: code }]

  return {
    messaging_product: MESSAGING_PRODUCT,
    recipient_type: RECIPIENT_TYPE,
    // Without the plus sign Meta may put the sender's own country code in front, and the code reaches a stranger.
    to: withPlus(to),
    type: MESSAGE_TYPE.TEMPLATE,
    template: {
      name: template,
      language: { code: language },
      components: [
        { type: BODY, parameters },
        { ...COPY_BUTTON, parameters }
      ]
    },
    // JSON leaves an undefined field out.
    biz_opaque_callback_data: callbackData
  }
}

/** Only a refusal of the request itself proves that nothing went out. A redirect or a server error may come after it did. */
const refusalOf = (body: unknown, status: number): SendResult => {
  if (status < HTTP_STATUS.BAD_REQUEST) return unanswered(FAILURE.UNREADABLE)

  const { code } = explanationIn(body, status)

  if (status >= HTTP_STATUS.SERVER_ERROR) return unanswered(code)

  return rejected(code, status === HTTP_STATUS.TOO_MANY_REQUESTS || THROTTLED.has(code))
}

const resultOf = async (response: Response): Promise<SendResult> => {
  const body = await jsonOf(response)

  if (!response.ok) return refusalOf(body, response.status)

  const messageId = isRecord(body) ? text(records(body.messages)[0]?.id) : undefined

  if (messageId === undefined) return unanswered(FAILURE.UNREADABLE)

  return { status: DISPATCH_STATUS.ACCEPTED, messageId }
}

const failureOf = (error: unknown): SendResult => {
  if (!(error instanceof Error)) return unanswered(FAILURE.NETWORK)

  const cause = causeCodeOf(error)

  if (cause !== undefined && NEVER_LEFT.has(cause)) return rejected(FAILURE.NETWORK, true)

  return unanswered(error.name === TIMEOUT_ERROR ? FAILURE.TIMEOUT : FAILURE.NETWORK)
}

/**
 * Ends the wait on time, even with a `fetch` of your own that pays no attention to its signal. The timer also keeps the
 * process alive until there is an answer, which that of `AbortSignal.timeout` does not.
 */
const within = async (
  timeoutMs: number,
  exchange: (signal: AbortSignal) => Promise<SendResult>
): Promise<SendResult> => {
  const { promise: end, resolve } = Promise.withResolvers<SendResult>()
  const controller = new AbortController()

  const timer = setTimeout(() => {
    resolve(unanswered(FAILURE.TIMEOUT))
    controller.abort()
  }, timeoutMs)

  try {
    return await Promise.race([exchange(controller.signal), end])
  } finally {
    clearTimeout(timer)
  }
}

/** Refuses anything but the id Meta gives to a number. */
export const assertSenderId = (phoneNumberId: string): void => {
  assertText({ phoneNumberId })
  assertValid(DIGITS.test(phoneNumberId), '`phoneNumberId` must be the id Meta shows for the number, digits only')
}

/** The input as it is now, once it is known to be good. */
const checked = (given: SendInput): SendInput => {
  const input = snapshotOf(given, SEND_FIELDS)
  const { to, code, template, language, callbackData } = input

  assertText({ to, code })
  assertValid(E164.test(withPlus(to)), '`to` must be a full international phone number')
  assertValid(code.length <= MAX_CODE_LENGTH, `\`code\` must have 1 to ${MAX_CODE_LENGTH} characters`)
  templateOf({ name: template, language })

  if (callbackData !== undefined) assertText({ callbackData })

  return input
}

/** Sends codes your application creates, stores and checks. It keeps nothing and limits nothing. */
export const createSender = (config: ClientConfig): Sender => {
  assertObjects({ config })

  const own = snapshotOf(config, CONFIG_FIELDS)
  const { phoneNumberId, accessToken, apiVersion = DEFAULT_API_VERSION, timeoutMs = DEFAULT_TIMEOUT_MS } = own

  // The global one is looked up at each send, so that a later replacement of it, as test tools make, counts.
  const { fetch: ownFetch } = own

  assertSenderId(phoneNumberId)
  assertText({ accessToken })
  assertValid(TOKEN.test(accessToken), '`accessToken` has a space, a line break or another foreign character')
  assertFunctions({ fetch: ownFetch })
  assertBetween({ timeoutMs }, 1, MAX_TIMEOUT_MS)

  const url = graphUrl(apiVersion, `${encodeURIComponent(phoneNumberId)}/${EDGE.MESSAGES}`)

  const post = (input: SendInput, signal: AbortSignal): Promise<Response> =>
    (ownFetch ?? fetch)(url, {
      method: HTTP_METHOD.POST,
      headers: jsonHeaders(accessToken),
      body: JSON.stringify(messageOf(input)),
      redirect: NO_REDIRECT,
      signal
    })

  return {
    send: async given => {
      const input = checked(given)

      try {
        return await within(timeoutMs, async signal => resultOf(await post(input, signal)))
      } catch (error) {
        return failureOf(error)
      }
    }
  }
}

/** A numeric code from a cryptographic random source, 4 to 10 digits, leading zeros kept. */
export const generateCode = (length: number = GENERATED_LENGTH.DEFAULT): string => {
  const { MIN, MAX } = GENERATED_LENGTH

  if (!Number.isInteger(length) || length < MIN || length > MAX)
    throw new RangeError(`\`length\` must be an integer from ${MIN} to ${MAX}`)

  return Array.from({ length }, () => randomInt(DECIMAL)).join('')
}
