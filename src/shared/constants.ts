/** Names what a site keeps: its addresses, cookies and database file. */
export const SITE_NAME = 'whatsapp-otp'
export const PACKAGE_NAME = `${SITE_NAME}-kit`

/** What `npx whatsapp-otp-kit` can do. */
export const COMMAND = {
  SECRET: 'secret',
  SETUP: 'setup',
  DOCTOR: 'doctor',
  SEND: 'send',
  DEMO: 'demo',
  HELP: 'help'
} as const

export const NPX_COMMAND = `npx ${PACKAGE_NAME}`
export const SECRET_COMMAND = `${NPX_COMMAND} ${COMMAND.SECRET}`
export const SETUP_COMMAND = `${NPX_COMMAND} ${COMMAND.SETUP}`
export const DOCTOR_COMMAND = `${NPX_COMMAND} ${COMMAND.DOCTOR}`
export const LOG_PREFIX = `[${PACKAGE_NAME}]`

/** How a number is proven: the visitor types a code we sent, or sends us one that the site shows. */
export const METHOD = { OUTBOUND: 'outbound', INBOUND: 'inbound' } as const

export const VERIFICATION_STATE = {
  PENDING: 'pending',
  VERIFIED: 'verified',
  EXPIRED: 'expired',
  EXHAUSTED: 'exhausted',
  CANCELLED: 'cancelled',
  REPORTED: 'reported'
} as const

export const VERIFICATION_STATES = Object.values(VERIFICATION_STATE)

/** What asked for a message. */
export const DISPATCH_KIND = { START: 'start', RESEND: 'resend' } as const

/** What `start` and `resend` answer. */
export const DISPATCH_STATUS = {
  ACCEPTED: 'accepted',
  UNKNOWN: 'unknown',
  REJECTED: 'rejected',
  LIMITED: 'limited',
  BLOCKED: 'blocked',
  INACTIVE: 'inactive',
  TOO_LATE: 'too_late'
} as const

export const BLOCK_REASON = {
  INVALID_NUMBER: 'invalid_number',
  CALLING_CODE: 'calling_code',
  PAUSED: 'paused'
} as const

/** Which limit holds a request back. */
export const LIMIT_REASON = {
  COOLDOWN: 'cooldown',
  PHONE_HOUR: 'phone_hour',
  PHONE_DAY: 'phone_day',
  CLIENT_HOUR: 'client_hour',
  DAILY_LIMIT: 'daily_limit'
} as const

/** Why a request was turned away without a message, as the reports count it. */
export const PREVENTED_REASON = {
  ...LIMIT_REASON,
  CALLING_CODE: BLOCK_REASON.CALLING_CODE,
  PAUSED: BLOCK_REASON.PAUSED
} as const

export const PREVENTED_REASONS = Object.values(PREVENTED_REASON)

/** Why `check` refused a code. */
export const CHECK_REASON = {
  WRONG_CODE: 'wrong_code',
  EXPIRED: VERIFICATION_STATE.EXPIRED,
  EXHAUSTED: VERIFICATION_STATE.EXHAUSTED,
  INACTIVE: DISPATCH_STATUS.INACTIVE
} as const

/** What `startInbound` answers. */
export const INBOUND_STATUS = {
  READY: 'ready',
  LIMITED: DISPATCH_STATUS.LIMITED,
  BLOCKED: DISPATCH_STATUS.BLOCKED
} as const

/** What a visitor's message told about the number that was to be proven. */
export const ARRIVAL = { MATCHED: 'matched', OTHER_NUMBER: 'other_number', HIDDEN_NUMBER: 'hidden_number' } as const

/** Why `checkInbound` has no proven number. */
export const INBOUND_REASON = {
  WAITING: 'waiting',
  OTHER_NUMBER: ARRIVAL.OTHER_NUMBER,
  HIDDEN_NUMBER: ARRIVAL.HIDDEN_NUMBER,
  EXPIRED: CHECK_REASON.EXPIRED,
  INACTIVE: CHECK_REASON.INACTIVE
} as const

/** The statuses Meta reports by webhook. */
export const RECEIPT_STATUS = { SENT: 'sent', DELIVERED: 'delivered', READ: 'read', FAILED: 'failed' } as const

export const DELIVERY_STATE = {
  UNKNOWN: DISPATCH_STATUS.UNKNOWN,
  ACCEPTED: DISPATCH_STATUS.ACCEPTED,
  REJECTED: DISPATCH_STATUS.REJECTED,
  /** Never given to Meta: the code had ended, or somebody had stopped all sending. */
  WITHHELD: 'withheld',
  ...RECEIPT_STATUS
} as const

/** Why a reserved send was not made. Stored where Meta's reason for a refusal would be. */
export const WITHHELD = { ENDED: 'withdrawn', STOPPED: 'stopped', UNCHECKED: 'unchecked' } as const
export const WITHHELD_REASONS: ReadonlySet<unknown> = new Set(Object.values(WITHHELD))

/** How a request ended, judged by its best message. */
export const RESULT = {
  /** The right code was typed. */
  VERIFIED: VERIFICATION_STATE.VERIFIED,
  /** The code still works and may be typed. */
  WAITING: 'waiting',
  /** It arrived, and nobody typed the right code in time. */
  UNUSED: 'unused',
  /** Meta accepted it and has not said whether it arrived. */
  SILENT: 'silent',
  UNDELIVERED: 'undelivered',
  REFUSED: 'refused',
  /** Meta never answered. */
  UNANSWERED: 'unanswered'
} as const

export const PROBLEM_TYPE = {
  TOKEN_EXPIRED: 'token_expired',
  ACCOUNT_RESTRICTED: 'account_restricted',
  PAYMENT_REQUIRED: 'payment_required',
  TEMPLATE_MISSING: 'template_missing',
  TEMPLATE_PAUSED: 'template_paused',
  TEMPLATE_DISABLED: 'template_disabled',
  PERMISSION_DENIED: 'permission_denied',
  SENDER_UNREGISTERED: 'sender_unregistered',
  DAILY_LIMIT: LIMIT_REASON.DAILY_LIMIT
} as const

/** Percent of the daily limit at which somebody is told. */
export const LIMIT_THRESHOLD = { WARNING: 80, REACHED: 100 } as const

/** Tells the errors of this package apart. */
export const ERROR_CODE = {
  STORAGE_BUSY: 'STORAGE_BUSY',
  CLOSED: 'CLOSED',
  REQUEST_ID_REUSED: 'REQUEST_ID_REUSED',
  DATABASE_MISMATCH: 'DATABASE_MISMATCH',
  METHOD_OFF: 'METHOD_OFF'
} as const

export const HTTP_STATUS = {
  OK: 200,
  SEE_OTHER: 303,
  PERMANENT_REDIRECT: 308,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  PAYLOAD_TOO_LARGE: 413,
  TOO_MANY_REQUESTS: 429,
  SERVER_ERROR: 500,
  UNAVAILABLE: 503
} as const

/** The tables that more than one query names. */
export const TABLE = {
  DISPATCH: 'dispatch',
  INBOUND: 'inbound',
  RECEIPT: 'receipt',
  REPORT: 'abuse_report',
  VERIFICATION: 'verification'
} as const

export const HTTP_METHOD = { GET: 'GET', POST: 'POST', OPTIONS: 'OPTIONS', TRACE: 'TRACE' } as const

export const HEADER = {
  ACCEPT_LANGUAGE: 'accept-language',
  ALLOW: 'allow',
  AUTHORIZATION: 'authorization',
  CACHE_CONTROL: 'cache-control',
  CONNECTION: 'connection',
  CONTENT_LENGTH: 'content-length',
  CONTENT_SECURITY_POLICY: 'content-security-policy',
  CONTENT_TYPE: 'content-type',
  CONTENT_TYPE_OPTIONS: 'x-content-type-options',
  COOKIE: 'cookie',
  CROSS_ORIGIN_RESOURCE_POLICY: 'cross-origin-resource-policy',
  FETCH_SITE: 'sec-fetch-site',
  FRAME_OPTIONS: 'x-frame-options',
  LOCATION: 'location',
  ORIGIN: 'origin',
  REFERRER_POLICY: 'referrer-policy',
  RETRY_AFTER: 'retry-after',
  SET_COOKIE: 'set-cookie',
  SIGNATURE: 'x-hub-signature-256'
} as const

/** Ends the connection after this answer. */
export const CONNECTION_CLOSE = 'close'

/** What a browser says about a request that its own site caused, and a policy that keeps to that site. */
export const SAME_ORIGIN = 'same-origin'

export const MIME = {
  CSS: 'text/css',
  FONT: 'font/woff2',
  HTML: 'text/html',
  JSON: 'application/json',
  TEXT: 'text/plain'
} as const

export const ENCODING = { BASE64: 'base64', BASE64URL: 'base64url', HEX: 'hex', UTF8: 'utf8' } as const
export const SHA256 = 'sha256'
const PANEL_PATH = '/panel'

export const ROUTE = {
  WEBHOOK: '/webhook',
  PANEL: PANEL_PATH,
  RECORDS: `${PANEL_PATH}/verifications`,
  RECORD: `${PANEL_PATH}/verification`,
  HEALTH: `${PANEL_PATH}/health`,
  SETTINGS: `${PANEL_PATH}/settings`,
  SIGN_IN: `${PANEL_PATH}/sign-in`,
  SIGN_OUT: `${PANEL_PATH}/sign-out`,
  STYLE: `${PANEL_PATH}.css`,
  FONT: `${PANEL_PATH}/font.woff2`
} as const

/** How long to wait when another process holds the database. */
export const BUSY_RETRY_SECONDS = 1
export const PERCENT = 100

/** The base numbers are written in. */
export const DECIMAL = 10

/** Joins the parts of a key made from several values. */
export const KEY_SEPARATOR = ':'
export const PROTOCOL = { PLAIN: 'http:', SECURE: 'https:' } as const

export type ValueOf<Shape> = Shape[keyof Shape]
