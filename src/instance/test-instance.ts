import type { SendOutcome } from '../codes/deliveries.ts'
import type { SendResult } from '../meta/sender.ts'
import { MESSAGE_TYPE } from '../meta/vocabulary.ts'
import { signedRequest } from '../meta/webhook.ts'
import { FIELDS, optionsOf, SHARED_OPTIONS, snapshotOf, type Fields } from '../options/input.ts'
import { methodsOf, type Delivery } from '../options/settings.ts'
import { assertFunctions, assertObjects, assertText, assertValid } from '../shared/assert.ts'
import { DISPATCH_STATUS, HTTP_STATUS, LOG_PREFIX, METHOD, ROUTE, WITHHELD_REASONS } from '../shared/constants.ts'
import { methodOffError } from '../shared/errors.ts'
import { text } from '../shared/guards.ts'
import { fullPhoneOf } from '../shared/phone.ts'
import { IN_MEMORY } from '../storage/database.ts'
import { newSecret, randomHex } from '../storage/keys.ts'
import type { DispatchKind, WhatsAppOtp, WhatsAppOtpOptions } from '../types.ts'
import { createInstance } from './instance.ts'

const ENVIRONMENT_NAMES = ['development', 'test']
const ENVIRONMENTS: ReadonlySet<string | undefined> = new Set(ENVIRONMENT_NAMES)
const DEFAULT_DAILY_LIMIT = 1000
const DEFAULT_TEMPLATE = { name: 'test_template', language: 'en_US' }
const DEFAULT_INBOUND_NUMBER = '+15550100000'
const SENDER = 'test_sender'
const TEST_ORIGIN = 'http://localhost'
const WRITER = 'from'
const HOOK_SECRET_BYTES = 16
const FIELDS_OF_MESSAGE: Fields<TestVisitorMessage> = { from: true, text: true }
const ANSWER_CODE = { SIMULATED: 'simulated', CALLBACK_FAILED: 'on_code_failed' } as const
const ACCEPTED: SimulatedResult = { status: DISPATCH_STATUS.ACCEPTED }
const TEST_FIELDS: Fields<TestOptions> = { ...SHARED_OPTIONS, now: true, onCode: true, simulate: true }

const ANSWERS: ReadonlySet<unknown> = new Set([
  DISPATCH_STATUS.ACCEPTED,
  DISPATCH_STATUS.UNKNOWN,
  DISPATCH_STATUS.REJECTED
])

export interface TestMessage {
  token: string
  to: string
  code: string
  language: string
}

export interface TestDispatch {
  kind: DispatchKind
  to: string
  language: string
}

/** What a visitor writes to the site. */
export interface TestVisitorMessage {
  /** The writer's full number; leave it out for somebody whose number WhatsApp hides. */
  from?: string | undefined
  /** The `text` that `startInbound` returned. */
  text: string
}

export interface TestWhatsAppOtp extends WhatsAppOtp {
  /** Stands in for a visitor who sends a WhatsApp message, for the method `inbound`. */
  receive: (message: TestVisitorMessage) => Promise<void>
}

export type SimulatedResult = SendOutcome

/** Everything may be left out, or be `undefined`. */
type Loose<Shape> = { [Key in keyof Shape]?: Shape[Key] | undefined }

interface CommonTestOptions extends Loose<Pick<WhatsAppOtpOptions, keyof typeof SHARED_OPTIONS>> {
  /** Decides how Meta answers; every message is accepted without it. */
  simulate?: ((dispatch: TestDispatch) => Promise<SimulatedResult> | SimulatedResult) | undefined
  /** The clock, for testing expiry and cooldown without waiting. */
  now?: (() => number) | undefined
}

interface TakesCodes {
  /** Receives the code WhatsApp would have carried. */
  onCode: (message: TestMessage) => Promise<void> | void
}

/** Where no code is sent there is none to take. */
interface TakesNone {
  methods: readonly (typeof METHOD.INBOUND)[]
  onCode?: undefined
}

export type TestOptions = CommonTestOptions & (TakesCodes | TakesNone)

/** Plain JavaScript can answer with anything, and a test that then passes proves nothing. Read once, into a copy. */
const answerIn = (result: SimulatedResult): SimulatedResult => {
  assertObjects({ 'the answer of `simulate`': result })

  const { status, errorCode }: { status: SimulatedResult['status']; errorCode?: unknown } = result

  assertValid(ANSWERS.has(status), '`simulate` must answer with one of the three `status` words')

  if (status !== DISPATCH_STATUS.REJECTED) return { status }

  const code = text(errorCode)

  if (code === undefined) throw new TypeError('`errorCode` is required')

  assertValid(
    !WITHHELD_REASONS.has(code),
    `\`simulate\` cannot answer with \`${code}\`: the package uses that word itself`
  )

  return { status, errorCode: code }
}

const delivererOf =
  ({ onCode, simulate }: TestOptions) =>
  async ({ token, kind, to, code, language, callbackData }: Delivery): Promise<SendResult> => {
    const result = simulate === undefined ? ACCEPTED : answerIn(await simulate({ kind, to, language }))

    if (result.status === DISPATCH_STATUS.REJECTED)
      return { status: result.status, code: result.errorCode, retryable: false }

    try {
      await onCode?.({ token, to, code, language })
    } catch (error) {
      console.warn(LOG_PREFIX, '`onCode` failed:', error)

      return { status: DISPATCH_STATUS.UNKNOWN, code: ANSWER_CODE.CALLBACK_FAILED }
    }

    if (result.status === DISPATCH_STATUS.UNKNOWN) return { status: result.status, code: ANSWER_CODE.SIMULATED }

    return { status: DISPATCH_STATUS.ACCEPTED, messageId: `${SENDER}.${callbackData}` }
  }

/** The message as Meta would bring it, signature included, so that a test goes the whole way. */
const receiverOf =
  (otp: WhatsAppOtp, appSecret: string): TestWhatsAppOtp['receive'] =>
  async message => {
    if (!otp.methods.includes(METHOD.INBOUND)) throw methodOffError(METHOD.INBOUND)

    const { from: writer, text: body } = snapshotOf(message, FIELDS_OF_MESSAGE)

    assertText({ text: body })

    const from = writer === undefined ? undefined : fullPhoneOf(writer, WRITER)
    const url = `${TEST_ORIGIN}${otp.basePath}${ROUTE.WEBHOOK}`
    const messages = [{ type: MESSAGE_TYPE.TEXT, from, text: { body } }]
    const { status } = await otp.handler(signedRequest(url, appSecret, SENDER, { messages }))

    assertValid(status === HTTP_STATUS.OK, `The message was answered with ${status}`)
  }

/** Plain JavaScript can leave them out or misspell them, and then every send would seem to fail. */
const assertCallable = ({ onCode, simulate, now }: TestOptions, sendsCodes: boolean): void => {
  assertValid(!sendsCodes || typeof onCode === 'function', '`onCode` must be a function')

  assertFunctions({ onCode, simulate, now })
}

/**
 * The same package without WhatsApp: real limits, expiry and checks, with the code handed to `onCode`. Works only while
 * `NODE_ENV` is `development` or `test`, and keeps its rows in memory unless `database` names a file.
 */
export const createTestWhatsAppOtp = (options: TestOptions): TestWhatsAppOtp => {
  if (!ENVIRONMENTS.has(process.env.NODE_ENV))
    throw new Error(`createTestWhatsAppOtp needs NODE_ENV to be ${ENVIRONMENT_NAMES.join(' or ')}`)

  const own = optionsOf(options, TEST_FIELDS, { ...FIELDS.OPTIONS, ...TEST_FIELDS })
  const { template = DEFAULT_TEMPLATE, dailySendLimit = DEFAULT_DAILY_LIMIT, database = IN_MEMORY } = own
  const { inboundNumber = DEFAULT_INBOUND_NUMBER, secret = newSecret() } = own
  const methods = methodsOf(own.methods)

  assertCallable(own, methods.includes(METHOD.OUTBOUND))

  assertValid(
    database === IN_MEMORY || text(own.secret) !== undefined,
    'A test `database` file needs a fixed `secret`, or it could not be opened again'
  )

  const appSecret = randomHex(HOOK_SECRET_BYTES)

  // Only for the messages, because no other news ever comes.
  const webhook = methods.includes(METHOD.INBOUND) ? { appSecret, verifyToken: appSecret } : undefined

  const otp = createInstance(
    {
      ...own,
      methods,
      inboundNumber,
      webhook,
      template,
      dailySendLimit,
      database,
      secret,
      phoneNumberId: SENDER
    },
    { now: own.now ?? Date.now, deliver: delivererOf(own), isTesting: true }
  )

  return { ...otp, receive: receiverOf(otp, appSecret) }
}
