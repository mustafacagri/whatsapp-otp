import type { SendInput, SendResult } from '../meta/sender.ts'
import { DIGITS } from '../meta/vocabulary.ts'
import { assertMessages, hasTexts } from '../panel/translate.ts'
import {
  assertBetween,
  assertDistinct,
  assertFunctions,
  assertObjects,
  assertPositive,
  assertText,
  assertValid
} from '../shared/assert.ts'
import { METHOD, PACKAGE_NAME } from '../shared/constants.ts'
import { methodOffError } from '../shared/errors.ts'
import { fullPhoneOf } from '../shared/phone.ts'
import { UTC } from '../shared/time.ts'
import type { Database } from '../storage/database.ts'
import type { Keys } from '../storage/keys.ts'
import type {
  Authorize,
  DispatchKind,
  Limits,
  Method,
  PanelOptions,
  Price,
  Template,
  WebhookOptions,
  WhatsAppOtpOptions
} from '../types.ts'
import { PANEL_FIELDS, snapshotOf } from './input.ts'
import { HISTORY_DAYS, MAX_REF_LENGTH, MAX_RESEND_AFTER_SECONDS } from './policy.ts'
import { templateOf } from './template.ts'

const DEFAULT_BASE_PATH = `/${PACKAGE_NAME}`

/** The name of the option, for a mistake in it. */
export const INBOUND_NUMBER = 'inboundNumber'
export const DEFAULT_PURPOSE = 'default'

const DEFAULT_LIMITS: EffectiveLimits = {
  perPhonePerHour: 5,
  perPhonePerDay: 10,
  perClientPerHour: 20,
  resendAfterSeconds: 60
}

const MAX_PURPOSE_LENGTH = 64
const MIN_PASSWORD_LENGTH = 16

/** The sign-in form has to have room for it. */
const MAX_PASSWORD_LENGTH = 1024

/** What a password field cannot hold. */
const CONTROL = /\p{Cc}/u

/** More than there are countries and area codes; the settings page has to have room for them. */
const MAX_CALLING_CODES = 1000
const PURPOSE = new RegExp(String.raw`^[\w.:-]{1,${MAX_PURPOSE_LENGTH}}$`)
const CALLING_CODE = /^\+[1-9]\d{0,6}$/

/** No segment may be `.` or `..`: a URL drops those, so the route would never match. */
const BASE_PATH = /^(?:\/(?!\.{1,2}(?:\/|$))[\w.~-]+)+$/
const CURRENCY = /^[A-Z]{3}$/
const MESSAGES = 'panel.messages'
const DEFAULT_METHODS: readonly Method[] = [METHOD.OUTBOUND]
const METHODS: ReadonlySet<unknown> = new Set(Object.values(METHOD))

/** Who may open the panel, how it looks and what can be done there. Either `password` or `authorize` is set. */
export interface Panel {
  authorize: Authorize | undefined
  password: string | undefined
  locale: string | undefined
  messages: NonNullable<PanelOptions['messages']>
  isEditable: boolean
}

/** Validated options with every default filled in. */
export interface Settings {
  phoneNumberId: string
  methods: readonly Method[]
  /** Where visitors write to; empty unless they may. */
  inboundNumber: string
  /** `null` when no codes are sent. */
  template: Template | null
  /** 0 when no codes are sent. */
  dailySendLimit: number
  basePath: string
  limits: EffectiveLimits
  timeZone: string
  allowedCallingCodes: readonly string[] | undefined
  webhook: WebhookOptions | undefined
  panel: Panel | undefined
  pricePerMessage: Price | undefined
  historyDays: number
  onProblem: WhatsAppOtpOptions['onProblem']
  /** Set in the panel only. */
  isPaused: boolean
}

export interface Delivery extends SendInput {
  callbackData: string
  token: string
  kind: DispatchKind
}

/** What each part works with. */
export interface Context {
  /** The ones your code gives, until `withOverrides` puts in what was changed in the panel. */
  settings: Settings
  /** The ones your code gives. */
  configured: Settings
  db: Database
  keys: Keys
  now: () => number
  deliver: (message: Delivery) => Promise<SendResult>
  isTesting: boolean
}

/** With the settings in force. Limits, countries, the template and the stop button are only read from one of these. */
export interface CurrentContext extends Context {
  readonly isCurrent: true
}

type EffectiveLimits = Record<keyof Limits, number>

/** The same context with the clock stopped. */
export const frozenAt = <Any extends Context>(context: Any, at: number): Any => ({ ...context, now: () => at })

/** Refuses a call of a method that is off. */
export const assertMethod = ({ settings }: Context, method: Method): void => {
  if (!settings.methods.includes(method)) throw methodOffError(method)
}

export const purposeOf = (purpose = DEFAULT_PURPOSE): string => {
  assertText({ purpose })
  assertValid(PURPOSE.test(purpose), `\`purpose\` takes 1 to ${MAX_PURPOSE_LENGTH} letters, digits, _ . : or -`)

  return purpose
}

export const refOf = (ref: string | undefined): string | null => {
  if (ref === undefined) return null

  assertText({ ref })
  assertDistinct({ ref })
  assertValid(ref.length <= MAX_REF_LENGTH, `\`ref\` takes 1 to ${MAX_REF_LENGTH} characters`)

  return ref
}

export const methodsOf = (methods: readonly Method[] | undefined = DEFAULT_METHODS): readonly Method[] => {
  assertValid(Array.isArray(methods) && methods.length > 0, '`methods` must be a list that names at least one')

  const own = [...new Set(methods)]

  assertValid(
    own.every(method => METHODS.has(method)),
    `\`methods\` takes ${[...METHODS].join(' and ')}`
  )

  // `otp.methods` hands out this very list.
  return Object.freeze(own)
}

const timeZoneOf = (timeZone = UTC): string => {
  assertText({ timeZone })

  try {
    return new Intl.DateTimeFormat(undefined, { timeZone }).resolvedOptions().timeZone
  } catch {
    throw new TypeError('`timeZone` must be an IANA zone such as Europe/Istanbul')
  }
}

export const limitsOf = (limits: Limits = {}): EffectiveLimits => {
  assertObjects({ limits })

  const {
    perPhonePerHour = DEFAULT_LIMITS.perPhonePerHour,
    perPhonePerDay = DEFAULT_LIMITS.perPhonePerDay,
    perClientPerHour = DEFAULT_LIMITS.perClientPerHour,
    resendAfterSeconds = DEFAULT_LIMITS.resendAfterSeconds
  } = limits

  const all = { perPhonePerHour, perPhonePerDay, perClientPerHour, resendAfterSeconds }

  assertPositive(all)

  assertValid(
    all.resendAfterSeconds <= MAX_RESEND_AFTER_SECONDS,
    `\`limits.resendAfterSeconds\` is at most ${MAX_RESEND_AFTER_SECONDS}`
  )

  return all
}

export const callingCodesOf = (codes: readonly string[] | undefined): readonly string[] | undefined => {
  if (codes === undefined) return undefined

  assertValid(Array.isArray(codes), '`allowedCallingCodes` must be a list')
  assertValid(codes.length > 0, '`allowedCallingCodes` is empty, which would refuse every number')
  assertValid(codes.length <= MAX_CALLING_CODES, `\`allowedCallingCodes\` takes at most ${MAX_CALLING_CODES}`)

  // Copied first, which also turns the holes of a sparse list into values that can be refused.
  const own = [...new Set(codes)]

  assertValid(
    own.every(code => typeof code === 'string' && CALLING_CODE.test(code)),
    '`allowedCallingCodes` must look like +90'
  )

  return own
}

const webhookOf = (webhook: WebhookOptions | undefined): WebhookOptions | undefined => {
  if (webhook === undefined) return undefined

  assertObjects({ webhook })

  const { appSecret, verifyToken, wabaId } = webhook

  assertText({ appSecret, verifyToken })

  if (wabaId !== undefined) {
    assertText({ wabaId })
    assertValid(DIGITS.test(wabaId), '`wabaId` must be the account ID that Meta shows, digits only')
  }

  return { appSecret, verifyToken, wabaId }
}

const historyDaysOf = (days: number = HISTORY_DAYS.DEFAULT): number => {
  assertBetween({ historyDays: days }, HISTORY_DAYS.MIN, HISTORY_DAYS.MAX)

  return days
}

/** One spelling for each language tag: `en-us` and `en-US` are the same. */
export const canonicalOf = (locale: string): string => Intl.getCanonicalLocales(locale)[0] ?? locale

/** Whether it is a language tag of the web, such as `tr` or `en-US`. */
export const isLocale = (locale: unknown): boolean => {
  if (typeof locale !== 'string') return false

  try {
    return Intl.getCanonicalLocales(locale).length === 1
  } catch {
    return false
  }
}

const isUsablePassword = (password: unknown): boolean =>
  typeof password === 'string' &&
  password.length >= MIN_PASSWORD_LENGTH &&
  password.length <= MAX_PASSWORD_LENGTH &&
  password.trim() !== '' &&
  !CONTROL.test(password)

/** Checked by hand, because plain JavaScript can leave out both or give both. */
const accessOf = (panel: PanelOptions): Pick<Panel, 'authorize' | 'password'> => {
  const { authorize, password } = panel

  assertValid(
    (authorize === undefined) !== (password === undefined),
    '`panel` needs either a `password` or your own `authorize`: it is never public'
  )

  assertFunctions({ authorize })

  assertValid(
    password === undefined || isUsablePassword(password),
    `\`panel.password\` must have ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters in one line`
  )

  return { authorize, password }
}

const panelOf = (panel: WhatsAppOtpOptions['panel']): Panel | undefined => {
  if (panel === undefined || panel === false) return undefined

  assertObjects({ panel })

  const own = snapshotOf(panel, PANEL_FIELDS)
  const { locale, editable = true, messages: texts = {} } = own

  // Said there too, so that an `authorize` which looks at it sees what is in force.
  own.editable = editable

  assertValid(typeof editable === 'boolean', '`panel.editable` must be true or false')

  assertValid(
    locale === undefined || isLocale(locale),
    '`panel.locale` must be a language tag such as tr or en-US, with a hyphen'
  )

  assertObjects({ [MESSAGES]: texts })

  const given = Object.entries(texts).map(([language, translated]) => {
    assertObjects({ [`${MESSAGES}.${language}`]: translated })
    assertValid(isLocale(language), `\`${MESSAGES}\` is by language, such as { tr: … }; ${language} is none`)

    // Copied before the check, so that what was checked is what is shown.
    const copy = { ...translated }

    assertMessages(language, copy)

    return [canonicalOf(language), copy] as const
  })

  const messages = Object.fromEntries(given)

  assertValid(
    Object.keys(messages).length === given.length,
    `\`${MESSAGES}\` has a language twice, in two spellings such as en-us and en-US`
  )

  const ownLocale = locale && canonicalOf(locale)

  assertValid(
    ownLocale === undefined || hasTexts(ownLocale, messages),
    `\`${MESSAGES}\` has no texts for \`panel.locale\`, ${locale ?? ''}`
  )

  return { ...accessOf(own), locale: ownLocale, messages, isEditable: editable }
}

export const priceOf = (price: Price | undefined): Price | undefined => {
  if (price === undefined) return undefined

  assertObjects({ pricePerMessage: price })

  const { amount, currency } = price
  const isValid = Number.isFinite(amount) && amount >= 0 && typeof currency === 'string' && CURRENCY.test(currency)

  assertValid(isValid, '`pricePerMessage` needs an amount and a currency such as USD')

  return { amount, currency }
}

const basePathOf = (basePath = DEFAULT_BASE_PATH): string => {
  assertText({ basePath })
  assertValid(BASE_PATH.test(basePath), `\`basePath\` must look like ${DEFAULT_BASE_PATH}`)

  return basePath
}

/** Copies every value, so that nobody can change them afterwards through the object they came in. */
export const settingsOf = (options: Omit<WhatsAppOtpOptions, 'accessToken' | 'secret'>): Settings => {
  const { phoneNumberId, dailySendLimit = 0, onProblem } = options
  const methods = methodsOf(options.methods)
  const webhook = webhookOf(options.webhook)
  const sendsCodes = methods.includes(METHOD.OUTBOUND)
  const takesMessages = methods.includes(METHOD.INBOUND)

  assertText({ phoneNumberId })
  assertFunctions({ onProblem })

  if (sendsCodes) assertPositive({ dailySendLimit })

  assertValid(
    !takesMessages || webhook !== undefined,
    `The method ${METHOD.INBOUND} needs the \`webhook\` option, which brings the messages`
  )

  return {
    phoneNumberId,
    methods,
    inboundNumber: takesMessages ? fullPhoneOf(options.inboundNumber, INBOUND_NUMBER) : '',
    template: sendsCodes ? templateOf(options.template) : null,
    dailySendLimit: sendsCodes ? dailySendLimit : 0,
    basePath: basePathOf(options.basePath),
    limits: limitsOf(options.limits),
    timeZone: timeZoneOf(options.timeZone),
    allowedCallingCodes: callingCodesOf(options.allowedCallingCodes),
    webhook,
    panel: panelOf(options.panel),
    pricePerMessage: priceOf(options.pricePerMessage),
    historyDays: historyDaysOf(options.historyDays),
    onProblem,
    isPaused: false
  }
}
