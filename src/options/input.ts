import { assertNames, assertObjects } from '../shared/assert.ts'
import type { Json } from '../shared/guards.ts'
import type {
  CancelInput,
  CheckInput,
  EraseInput,
  Limits,
  ListOptions,
  PanelOptions,
  Price,
  ResendInput,
  StartInboundInput,
  StartInput,
  StatsOptions,
  Template,
  WebhookOptions,
  WhatsAppOtpOptions
} from '../types.ts'

const CANCEL: Fields<CancelInput> = { token: true, purpose: true }
const CHECK: Fields<CheckInput> = { ...CANCEL, code: true }
const RESEND: Fields<ResendInput> = { ...CANCEL, client: true, requestId: true }
const ERASE: Fields<EraseInput> = { to: true, ref: true }
const STATS: Fields<StatsOptions> = { days: true, from: true, to: true }

const START: Fields<StartInput> = {
  to: true,
  purpose: true,
  client: true,
  ref: true,
  language: true,
  requestId: true
}

const START_INBOUND: Fields<StartInboundInput> = { to: true, purpose: true, client: true, ref: true, text: true }

const LIST: Fields<ListOptions> = {
  to: true,
  page: true,
  limit: true,
  state: true,
  ref: true,
  purpose: true,
  language: true,
  search: true,
  reported: true,
  since: true,
  until: true,
  id: true,
  sameNumberAs: true
}

/** The options a test shares with a live instance. */
export const SHARED_OPTIONS = {
  allowedCallingCodes: true,
  basePath: true,
  dailySendLimit: true,
  database: true,
  historyDays: true,
  inboundNumber: true,
  limits: true,
  methods: true,
  onProblem: true,
  panel: true,
  secret: true,
  template: true,
  timeZone: true
} as const

const OPTIONS: Fields<WhatsAppOtpOptions> = {
  ...SHARED_OPTIONS,
  accessToken: true,
  apiVersion: true,
  fetch: true,
  phoneNumberId: true,
  pricePerMessage: true,
  timeoutMs: true,
  webhook: true
}

export const FIELDS = {
  OPTIONS,
  START,
  START_INBOUND,
  CHECK_INBOUND: CANCEL,
  RESEND,
  CHECK,
  CANCEL,
  STATUS: CANCEL,
  ERASE,
  STATS,
  LIST
} as const

const LIMITS: Fields<Limits> = {
  perPhonePerHour: true,
  perPhonePerDay: true,
  perClientPerHour: true,
  resendAfterSeconds: true
}

export const PANEL_FIELDS: Fields<PanelOptions> = {
  authorize: true,
  password: true,
  locale: true,
  editable: true,
  messages: true
}

const WEBHOOK: Fields<WebhookOptions> = { appSecret: true, verifyToken: true, wabaId: true }
const PRICE: Fields<Price> = { amount: true, currency: true }
const TEMPLATE: Fields<Template> = { name: true, language: true }

/** The options that hold others. */
const NESTED = { limits: LIMITS, panel: PANEL_FIELDS, webhook: WEBHOOK, pricePerMessage: PRICE, template: TEMPLATE }

/** Names every field of an input; the compiler refuses a list that misses one. */
type Names = Readonly<Record<string, true>>

export type Fields<Input> = Readonly<Record<keyof Input, true>>

/**
 * The input as it is now, because the caller may reuse its object for the next person. A misspelled name is refused: it
 * could delete too much, show everybody or send twice. A method belongs to the copy, so what it decides by cannot change.
 */
export const snapshotOf = <Input extends object>(
  input: Input | undefined,
  fields: Fields<Input>,
  known: Names = fields
): Input => {
  if (input !== undefined) {
    assertObjects({ input })
    assertNames(input, known)
  }

  const names = Object.keys(fields) as (keyof Input)[]

  // Nothing that something else put on `Object.prototype`: `erase({})` must not find a `ref` there.
  const own: Json = Object.fromEntries(
    names.map(name => [name, Object.hasOwn(input ?? {}, name) ? input?.[name] : undefined])
  )

  for (const [name, value] of Object.entries(own)) {
    if (typeof value !== 'function') continue

    const method: unknown = value.bind(own)

    own[name] = method
  }

  return own as Input
}

/** The options as they are now, with the names in their parts checked too. */
export const optionsOf = <Options extends object>(
  options: Options,
  fields: Fields<Options>,
  known: Names = fields
): Options => {
  assertObjects({ options })

  const own = snapshotOf(options, fields, known)
  const values = new Map<string, unknown>(Object.entries(own))

  for (const [name, names] of Object.entries(NESTED)) {
    const value = values.get(name)

    if (value === undefined || (names === PANEL_FIELDS && value === false)) continue

    assertObjects({ [name]: value })
    assertNames(value as object, names, `${name}.`)
  }

  return own
}
