import { HEADER, MIME, PROTOCOL } from '../shared/constants.ts'
import { codeOf, isRecord, text } from '../shared/guards.ts'
import { SECOND_MS } from '../shared/time.ts'

/** The words of Meta's API, in one place. */

export const DEFAULT_API_VERSION = 'v27.0'
export const GRAPH_HOST = 'graph.facebook.com'

/** How Meta writes the ids of numbers, accounts and apps. */
export const DIGITS = /^\d+$/

/** What a header may carry. Anything else would fail every request and look like a broken connection. */
export const TOKEN = /^[\w\-.~+/=|]+$/

/** The name of the error with which `AbortSignal.timeout` ends a request. */
export const TIMEOUT_ERROR = 'TimeoutError'
const API_VERSION = /^v\d+\.\d+$/
export const MESSAGING_PRODUCT = 'whatsapp'
export const RECIPIENT_TYPE = 'individual'
export const MESSAGE_TYPE = { TEMPLATE: 'template', BUTTON: 'button', TEXT: 'text' } as const
export const PARAMETER_TYPE = 'text'

/** Meta stores the copy-code button as a link and expects it to be filled as one. */
export const COPY_BUTTON = { type: MESSAGE_TYPE.BUTTON, sub_type: 'url', index: '0' } as const
export const BODY = 'body'
export const NOT_REQUESTED = 'DID_NOT_REQUEST_CODE'

export const WEBHOOK_FIELD = {
  MESSAGES: 'messages',
  ACCOUNT: 'account_update',
  TEMPLATE: 'message_template_status_update'
} as const

export const ACCOUNT_EVENT = {
  DELETED: 'ACCOUNT_DELETED',
  RESTRICTED: 'ACCOUNT_RESTRICTION',
  BAN_CHANGED: 'DISABLED_UPDATE'
} as const

export const BAN_LIFTED = 'REINSTATE'

export const TEMPLATE_STATUS = {
  APPROVED: 'APPROVED',
  PENDING: 'PENDING',
  REJECTED: 'REJECTED',
  PAUSED: 'PAUSED',
  DISABLED: 'DISABLED',
  DELETED: 'DELETED',
  PENDING_DELETION: 'PENDING_DELETION'
} as const

export const TEMPLATE_CATEGORY = 'AUTHENTICATION'
export const COMPONENT = { BODY: 'BODY', BUTTONS: 'BUTTONS' } as const

/** Meta could not deliver the message, most often because the number has no WhatsApp. */
export const UNDELIVERABLE = '131026'

/** Meta's test number writes only to people who were added to its list. */
export const NOT_ON_LIST = '131030'

/** What Meta calls the token of a system user. */
export const SYSTEM_USER = 'SYSTEM_USER'

/** Meta writes `en_US` where the web, and sometimes Meta's own webhook, writes `en-US`. */
export const LANGUAGE_GAP = { META: '_', WEB: '-' } as const

/** Throttling codes: app, account, throughput and per-recipient limits. */
export const APP_THROTTLED = '4'
export const THROTTLED: ReadonlySet<string> = new Set([APP_THROTTLED, '80007', '130429', '131056'])
export const PAUSED_TEMPLATE = '132015'

/** Also what an account gets that Meta does not yet let create authentication templates. */
export const NOT_PERMITTED = '10'

/** The error codes that mean that messages will keep failing until somebody acts, by the problem they tell of. */
export const PROBLEM_CODES = {
  TOKEN_EXPIRED: ['0', '190'],
  PERMISSION_DENIED: ['3', NOT_PERMITTED, '131005'],
  ACCOUNT_RESTRICTED: ['368', '130497', '131031', '131048'],
  PAYMENT_REQUIRED: ['131042'],
  SENDER_UNREGISTERED: ['131045', '133010'],
  TEMPLATE_MISSING: ['132001'],
  TEMPLATE_PAUSED: [PAUSED_TEMPLATE],
  TEMPLATE_DISABLED: ['132016']
} as const

/** The worst of the marks it gives a number. */
export const BAD_QUALITY = 'RED'
export const BUTTON_TYPE = 'OTP'
export const OTP_TYPE = 'COPY_CODE'
export const OTP_TYPE_PARAMETER = 'otp_type'

export const HANDSHAKE = {
  MODE: 'hub.mode',
  TOKEN: 'hub.verify_token',
  CHALLENGE: 'hub.challenge',
  SUBSCRIBE: 'subscribe'
} as const

/** Codes of our own, for failures Meta did not explain. */
export const FAILURE = { NETWORK: 'network_error', TIMEOUT: 'timeout', UNREADABLE: 'unreadable_answer' } as const

/** The states of a phone number in which it sends nothing. */
export const UNUSABLE_PHONE_STATUS = {
  BANNED: 'BANNED',
  DELETED: 'DELETED',
  DISCONNECTED: 'DISCONNECTED',
  MIGRATED: 'MIGRATED',
  PENDING: 'PENDING',
  RESTRICTED: 'RESTRICTED',
  UNVERIFIED: 'UNVERIFIED'
} as const

/** Whether Meta lets an account send. */
export const SENDING = { AVAILABLE: 'AVAILABLE', BLOCKED: 'BLOCKED', LIMITED: 'LIMITED' } as const

/** The error codes of the calling API. */
export const CALLING_PROBLEM = /^138\d{3}$/
export const MESSAGING_SCOPE = 'whatsapp_business_messaging'

/** Paths of the Graph API. All but the token check sit below the id of a business account or a phone number. */
export const EDGE = {
  DEBUG_TOKEN: 'debug_token',
  MESSAGES: 'messages',
  PHONE_NUMBERS: 'phone_numbers',
  SUBSCRIBED_APPS: 'subscribed_apps',
  TEMPLATES: 'message_templates'
} as const

const TIMEOUT_SECONDS = 15
export const DEFAULT_TIMEOUT_MS = TIMEOUT_SECONDS * SECOND_MS

/** A redirect would carry the token to another address. */
export const NO_REDIRECT = 'manual'

export const graphUrl = (version: string, path: string): string => {
  // A list with one version in it would match too.
  if (typeof version !== 'string' || !API_VERSION.test(version))
    throw new TypeError(`\`apiVersion\` must look like ${DEFAULT_API_VERSION}`)

  return `${PROTOCOL.SECURE}//${GRAPH_HOST}/${version}/${path}`
}

/** How Meta explains a refusal. Without an explanation the HTTP status stands in for the code. */
export const explanationIn = (body: unknown, status: number): { code: string; message: string | undefined } => {
  const error = isRecord(body) && isRecord(body.error) ? body.error : {}

  return { code: codeOf(error.code) ?? String(status), message: text(error.error_user_msg) ?? text(error.message) }
}

export const jsonHeaders = (token: string): Record<string, string> => ({
  [HEADER.AUTHORIZATION]: `Bearer ${token}`,
  [HEADER.CONTENT_TYPE]: MIME.JSON
})

/** The answer's body, or `null` when it is not JSON. */
export const jsonOf = (response: Response): Promise<unknown> => response.json().catch(() => null)
