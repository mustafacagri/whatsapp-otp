/// <reference lib="esnext.disposable" preserve="true" />
import type { InboundRequest, InboundRequestInput } from './codes/inbound-message.ts'
import type { PanelMessages } from './panel/translate.ts'
import type {
  BLOCK_REASON,
  CHECK_REASON,
  DELIVERY_STATE,
  DISPATCH_KIND,
  DISPATCH_STATUS,
  ERROR_CODE,
  INBOUND_REASON,
  INBOUND_STATUS,
  LIMIT_REASON,
  LIMIT_THRESHOLD,
  METHOD,
  PREVENTED_REASON,
  PROBLEM_TYPE,
  RESULT,
  ValueOf,
  VERIFICATION_STATE
} from './shared/constants.ts'

export type BlockReason = ValueOf<typeof BLOCK_REASON>

export type CheckReason = ValueOf<typeof CHECK_REASON>

export type DeliveryState = ValueOf<typeof DELIVERY_STATE>

export type DispatchKind = ValueOf<typeof DISPATCH_KIND>

export type DispatchStatus = ValueOf<typeof DISPATCH_STATUS>

export type ErrorCode = ValueOf<typeof ERROR_CODE>

export type InboundReason = ValueOf<typeof INBOUND_REASON>

export type InboundStatus = ValueOf<typeof INBOUND_STATUS>

export type LimitReason = ValueOf<typeof LIMIT_REASON>

export type LimitThreshold = ValueOf<typeof LIMIT_THRESHOLD>

export type Method = ValueOf<typeof METHOD>

export type PreventedReason = ValueOf<typeof PREVENTED_REASON>

export type ProblemType = ValueOf<typeof PROBLEM_TYPE>

export type RequestResult = ValueOf<typeof RESULT>

export type VerificationState = ValueOf<typeof VERIFICATION_STATE>

export type Authorize = (request: Request) => Promise<Response | boolean> | Response | boolean

export interface Limits {
  /** Codes one number can receive in an hour, resends included; 5 by default. */
  perPhonePerHour?: number | undefined
  /** Codes one number can receive in 24 hours, resends included; 10 by default. */
  perPhonePerDay?: number | undefined
  /** Codes one `client` can request in an hour; 20 by default. An IPv6 address counts as its /64 network. */
  perClientPerHour?: number | undefined
  /** Seconds between two codes to the same number; 60 by default. */
  resendAfterSeconds?: number | undefined
}

interface PanelAppearance {
  /**
   * The language the panel opens in, such as `tr` or `en-GB`, which also writes numbers and dates. Without it the
   * reader's browser decides. Either way the reader can switch.
   */
  locale?: string | undefined
  /**
   * Your own words, by language: `{ en: { title: 'Acme' }, pl: { … } }`. A language that does not come with the package
   * joins the ones to choose from; texts you leave out are in English. `PANEL_MESSAGES.en` lists every key.
   */
  messages?: Readonly<Record<string, PanelMessages>> | undefined
  /**
   * Whether whoever may open the panel may also change limits, the template and the like there; `true` by default. What
   * is changed there counts instead of the value given here, until somebody returns to it.
   */
  editable?: boolean | undefined
}

/** The panel's own sign-in page, for sites without an admin sign-in. */
interface PanelPassword {
  /** 16 to 1024 characters in one line; keep it with your other secrets. Changing it signs everybody out. */
  password: string
  authorize?: undefined
}

/** Your own admin sign-in. */
interface PanelAuthorize {
  /**
   * Decides on every request. Return your own `Response` to redirect to a sign-in page. With Express, `nodeRequestOf` of
   * `whatsapp-otp-kit/node` gives you its request, session included.
   */
  authorize: Authorize
  password?: undefined
}

export type PanelOptions = PanelAppearance & (PanelAuthorize | PanelPassword)

export interface WebhookOptions {
  /** The Meta app's secret, which signs every webhook. */
  appSecret: string
  /** A text you choose and also enter in Meta's webhook settings. */
  verifyToken: string
  /** Also reads template and account events of this account: Meta's Messaging account, once called WhatsApp Business account. */
  wabaId?: string | undefined
}

export interface Template {
  name: string
  /** Meta's language code, for example `tr` or `en_US`. */
  language: string
}

export interface Price {
  amount: number
  /** ISO 4217, for example `USD`. */
  currency: string
}

interface CommonOptions {
  /** The sender's phone number ID from Meta, not the number itself. */
  phoneNumberId: string
  /** 32 random bytes in hex or base64, kept outside the database and its backups. */
  secret: string
  /** Graph API version; `v27.0` by default. */
  apiVersion?: string | undefined
  /** How long to wait for Meta's answer, 60 000 at most; 15 000 by default. */
  timeoutMs?: number | undefined
  /** Your own `fetch`, for example one that goes through a proxy. */
  fetch?: typeof fetch | undefined
  /** SQLite file; `./data/whatsapp-otp.sqlite` by default. Needs a persistent disk. */
  database?: string | undefined
  /** Where `handler` is mounted; `/whatsapp-otp` by default. */
  basePath?: string | undefined
  limits?: Limits | undefined
  /** Only numbers starting with one of these, for example `['+90']`, up to 1000. Every country by default. */
  allowedCallingCodes?: readonly string[] | undefined
  /** Turns on delivery states, reports by number owners and account alerts. */
  webhook?: WebhookOptions | undefined
  /** Turns on the dashboard. */
  panel?: PanelOptions | false | undefined
  /** IANA zone for days in `stats()` and the panel; `UTC` by default. */
  timeZone?: string | undefined
  /** How long verifications are kept, 30 to 3650 days; 730 by default. After that they are deleted. */
  historyDays?: number | undefined
  /** Your own rate, only for the estimate in `stats()` and the panel. */
  pricePerMessage?: Price | undefined
  /**
   * Called when somebody should act: when a problem is met, but at most once an hour for the same one, and once a day for
   * each threshold of the daily limit. Without it, problems go to `console.warn`.
   */
  onProblem?: ((problem: Problem) => Promise<void> | void) | undefined
}

interface CodeOptions {
  /** A permanent system user token. Keep it on the server. */
  accessToken: string
  /** An approved authentication template with a copy-code button, and its default language. */
  template: Template
  /** The most codes sent in one UTC day. Reaching it refuses further codes. */
  dailySendLimit: number
}

/** The two switches, for a site that sends codes. */
interface WithCodes extends CodeOptions {
  /**
   * How visitors may prove a number: with `outbound` you send them a code to type, with `inbound` they send you one from
   * WhatsApp. Only `['outbound']` by default. Changing it needs no other change: options of a method that is off are ignored.
   */
  methods?: readonly Method[] | undefined
  /** For `inbound`: the WhatsApp number of `phoneNumberId`, which visitors write to, such as `+90 532 123 45 67`. */
  inboundNumber?: string | undefined
}

/** For a site whose visitors only write to it: no token, no template and no bill. */
interface InboundOnly extends Partial<{ [Key in keyof CodeOptions]: CodeOptions[Key] | undefined }> {
  methods: readonly (typeof METHOD.INBOUND)[]
  /** The WhatsApp number of `phoneNumberId`, which visitors write to, such as `+90 532 123 45 67`. */
  inboundNumber: string
  /** Brings the messages. */
  webhook: WebhookOptions
}

export type WhatsAppOtpOptions = CommonOptions & (InboundOnly | WithCodes)

export interface StartInput {
  /** Phone number with country code, for example `+90 532 123 45 67`. */
  to: string
  /** What the code allows, chosen by your server. A code only checks for the purpose it was started with. */
  purpose?: string | undefined
  /**
   * Who asks, from a source the visitor cannot choose, such as a trusted proxy's client address. `null` turns the limit
   * per visitor off; without another one in front, one visitor can then use up the whole daily limit.
   */
  client: string | null
  /** Your own opaque key for this row, such as a user id. Not for personal data. */
  ref?: string | undefined
  /** The template language for this message. */
  language?: string | undefined
  /**
   * Makes a repeated call answer for the message of the first, as it stands now, instead of sending again. That result opens the verification,
   * so use a random value, such as `crypto.randomUUID()`, and never one another visitor could guess.
   */
  requestId?: string | undefined
}

export type StartInboundInput = Pick<InboundRequestInput, 'text'> &
  Pick<StartInput, 'client' | 'purpose' | 'ref' | 'to'>

/** Show the link, or the number and the text, and ask `checkInbound` every few seconds. */
export interface InboundReady extends InboundRequest {
  status: typeof INBOUND_STATUS.READY
  /** Opens the verification. Keep it in the visitor's session. */
  token: string
  /** Unix milliseconds. */
  expiresAt: number
}

export interface InboundLimited {
  status: typeof INBOUND_STATUS.LIMITED
  reason: typeof LIMIT_REASON.CLIENT_HOUR
  retryAfterSeconds: number
}

export interface InboundBlocked {
  status: typeof INBOUND_STATUS.BLOCKED
  reason: Exclude<BlockReason, typeof BLOCK_REASON.PAUSED>
}

export type StartInboundResult = InboundBlocked | InboundLimited | InboundReady

export interface InboundNotYet {
  verified: false
  /**
   * Keep asking while it is `waiting`. `other_number`: the message came from another number than the one given.
   * `hidden_number`: WhatsApp did not say which number it came from. After both, the right message still counts.
   */
  reason: InboundReason
}

export interface CancelInput {
  /** The `token` that `start` or `startInbound` returned. */
  token: string
  /** The purpose given there, if any. */
  purpose?: string | undefined
}

export type ResendInput = CancelInput & Pick<StartInput, 'client' | 'requestId'>

export interface CancelResult {
  cancelled: boolean
}

export interface CheckInput extends CancelInput {
  /** As typed; spaces are ignored. */
  code: string
}

interface SentCode {
  canEnterCode: true
  /** Opens the verification. Keep it in the visitor's session. */
  token: string
  /** Unix milliseconds. */
  expiresAt: number
  /** When to offer "send again": the wait until this number may get another message. */
  retryAfterSeconds: number
}

/** Meta took the message. */
export interface DispatchAccepted extends SentCode {
  status: typeof DISPATCH_STATUS.ACCEPTED
}

/** Meta did not answer; the code may still arrive. */
export interface DispatchUnknown extends SentCode {
  status: typeof DISPATCH_STATUS.UNKNOWN
}

/** Show the code field. */
export type DispatchSent = DispatchAccepted | DispatchUnknown

/** The message was certainly not sent: Meta refused it or could not be reached. */
export interface DispatchRejected extends Omit<SentCode, 'canEnterCode'> {
  canEnterCode: false
  status: typeof DISPATCH_STATUS.REJECTED
  errorCode: string
}

export interface DispatchLimited {
  canEnterCode: false
  status: typeof DISPATCH_STATUS.LIMITED
  retryAfterSeconds: number
  reason: LimitReason
}

export interface DispatchBlocked {
  canEnterCode: false
  status: typeof DISPATCH_STATUS.BLOCKED
  reason: BlockReason
}

/** The verification is unknown or has ended: start again. */
export interface DispatchInactive {
  canEnterCode: false
  status: typeof DISPATCH_STATUS.INACTIVE
}

/** Too little time is left to send the code again. `canEnterCode` tells whether an earlier message holds a working one. */
export interface DispatchTooLate {
  canEnterCode: boolean
  status: typeof DISPATCH_STATUS.TOO_LATE
}

/** What `start` answers. */
export type DispatchResult = DispatchBlocked | DispatchInactive | DispatchLimited | DispatchRejected | DispatchSent

type WithEarlierCode<Result> = Result extends unknown ? Omit<Result, 'canEnterCode'> & { canEnterCode: boolean } : never

/**
 * What `resend` answers. `status` is about the new message; `canEnterCode` is about the code, which the visitor may
 * already have from an earlier one.
 */
export type ResendResult =
  | DispatchInactive
  | DispatchSent
  | DispatchTooLate
  | WithEarlierCode<DispatchBlocked | DispatchLimited | DispatchRejected>

export interface CheckVerified {
  verified: true
  /** The number that was proven. */
  to: string
  purpose: string
  ref?: string
}

export interface CheckWrongCode {
  verified: false
  reason: typeof CHECK_REASON.WRONG_CODE
  attemptsLeft: number
}

type ClosedFor<Reason> = Reason extends unknown ? { verified: false; reason: Reason } : never

/** `inactive`: unknown, already used, cancelled or reported. */
export type CheckClosed = ClosedFor<Exclude<CheckReason, typeof CHECK_REASON.WRONG_CODE>>

export type CheckInboundResult = CheckVerified | InboundNotYet

export type CheckResult = CheckClosed | CheckVerified | CheckWrongCode

/** What `status` tells about one code. */
export interface CodeStatus {
  state: VerificationState
  /** What became of its latest message. Past `accepted` it needs the webhook. */
  delivery: DeliveryState
  /**
   * Meta's code for a message that was refused or not delivered; 131026 often means a number without WhatsApp.
   * `network_error` when Meta could not be reached.
   */
  errorCode?: string
  /** Unix milliseconds. */
  expiresAt: number
}

export interface Dispatch {
  id: string
  kind: DispatchKind
  /** When it was reserved, even if it was then held back. Times are Unix milliseconds; `null`: not that anybody told. */
  at: number
  delivery: DeliveryState
  acceptedAt: number | null
  deliveredAt: number | null
  readAt: number | null
  failedAt: number | null
  errorCode?: string
}

export interface Verification {
  id: string
  last4: string
  purpose: string
  ref?: string
  template: string
  language: string
  state: VerificationState
  /** All times are Unix milliseconds. */
  createdAt: number
  expiresAt: number
  verifiedAt: number | null
  reportedAt: number | null
  cancelledAt: number | null
  failedAttempts: number
  dispatches: Dispatch[]
}

export interface ListOptions {
  /** 1 by default. New rows push older ones along; pass the same `until` with every page to keep them in place. */
  page?: number | undefined
  /** 25 by default, 100 at most. */
  limit?: number | undefined
  state?: VerificationState | undefined
  /** A full phone number. */
  to?: string | undefined
  ref?: string | undefined
  purpose?: string | undefined
  language?: string | undefined
  /** The last four digits or the ref, whichever matches. */
  search?: string | undefined
  reported?: boolean | undefined
  /** Only what started at this time or later, in Unix milliseconds. */
  since?: number | undefined
  /** Only what started at this time or earlier. */
  until?: number | undefined
  id?: string | undefined
  /** The id of a row: finds every row of the same number, without anybody knowing the number. */
  sameNumberAs?: string | undefined
}

export interface VerificationPage {
  items: Verification[]
  /** Matches on all pages together. */
  total: number
  /** Matches by state, whichever `state` was asked for. */
  states: Record<VerificationState, number>
}

export interface Counts {
  /** Verifications, by the day they started. */
  started: number
  verified: number
  reported: number
  cancelled: number
  /** Sends, by the day they were made. `accepted` includes those later delivered or failed. */
  attempted: number
  accepted: number
  rejected: number
  unknown: number
  /** Never given to Meta: the code had ended, all sending was stopped, or the last look before the send failed. */
  withheld: number
  delivered: number
  failed: number
}

export interface DayCounts extends Counts {
  day: string
}

export interface StatsOptions {
  /** The last so many days, today included; 30 by default. */
  days?: number | undefined
  /** Instead of `days`: the first day, such as `2025-01-01`, in `timeZone`. */
  from?: string | undefined
  /** The last day; today by default. */
  to?: string | undefined
}

/** Numbers proven, or not, by a message of the visitor. */
export interface InboundCounts {
  started: number
  verified: number
  /** The last message came from another number. */
  otherNumber: number
  /** WhatsApp did not say where the last message came from. */
  hiddenNumber: number
}

/** How one purpose or language did. */
export interface Share {
  name: string
  started: number
  verified: number
}

/** How many requests ended in one way. */
export interface Outcome {
  result: RequestResult
  /**
   * For `refused` and `undelivered`, Meta's code if it gave one, or the package's own word for a message that never
   * reached Meta. For `verified`, `delivered` where Meta said so. For `unused`, the
   * state. For `waiting`, how far it got, and so for `unanswered` where Meta accepted
   * another message.
   */
  reason: string | null
  times: number
}

/** From the request to the right code, in milliseconds. */
export interface TimeToVerify {
  median: number
  /** Nine in ten people were at least this quick. */
  nineInTen: number
}

export interface Stats {
  timeZone: string
  totals: Counts
  /** As many days just before; `null` when some of them are deleted already. */
  previous: Counts | null
  days: DayCounts[]
  /** Requests by hour of the day, a row of 24 for each weekday from Monday. */
  byHour: number[][]
  /** How the requests ended, the most frequent first. Each is in one of them, so they add up to `totals.started`. */
  outcomes: Outcome[]
  /** The daily ceiling, counted in UTC days. */
  today: Allowance
  /** Missing without `pricePerMessage` or the webhook, and `null` while messages are out and Meta has reported no delivery. */
  estimatedCost?: Price | null
  /** Requests for a code turned away in the period, by reason. No message was sent, and nobody's number is kept for it. */
  prevented: Record<PreventedReason, number>
  /** `null` when nobody was verified. */
  timeToVerify: TimeToVerify | null
  /** The ten most frequent, by verifications started. */
  purposes: Share[]
  languages: Share[]
  /** `null` unless the method `inbound` is on. Everything else here is about codes that were sent. */
  inbound: InboundCounts | null
}

export interface ProviderProblem {
  type: Exclude<ProblemType, typeof PROBLEM_TYPE.DAILY_LIMIT>
  at: number
  template?: string
  language?: string
  errorCode?: string
}

export interface DailyLimitProblem extends Allowance {
  type: typeof PROBLEM_TYPE.DAILY_LIMIT
  at: number
  threshold: LimitThreshold
}

export type Problem = DailyLimitProblem | ProviderProblem

/** How much of the day's messages is used. A day is a UTC day. */
export interface Allowance {
  used: number
  limit: number
  resetsAt: number
}

/** A send that Meta refused or did not answer. */
export interface SendFailure {
  at: number
  /** `rejected` when it was certainly not sent, `unknown` when it may have been. */
  status: typeof DISPATCH_STATUS.REJECTED | typeof DISPATCH_STATUS.UNKNOWN
  /** Meta's code, or `network_error`, `timeout` or `unreadable_answer`. */
  errorCode: string
}

export interface Health {
  /** Somebody stopped all sending in the dashboard, or its stored settings are damaged. */
  sendingPaused: boolean
  /** When Meta last took a message. */
  lastAcceptedAt: number | null
  /**
   * When sending last worked for certain: Meta took a message, or one was sent whose code was typed in, although nobody
   * had confirmed it.
   */
  lastWorkedAt: number | null
  lastWebhookAt: number | null
  webhookConfigured: boolean
  /** Meta accepted messages at least ten minutes ago and has reported nothing since, so delivery data is missing. */
  webhookSilent: boolean
  /** Problems of the last seven days, and older ones since which sending has not worked. Newest first. */
  recentProblems: Problem[]
  /**
   * The last code that did not go out, or whose sending nobody confirmed; `null` once the code of a later message was
   * typed in. Sending works again when `lastWorkedAt` is later.
   */
  lastFailure: SendFailure | null
  today: Allowance
}

export type EraseInput = { ref: string; to?: undefined } | { to: string; ref?: undefined }

export interface Erased {
  verifications: number
  dispatches: number
  receipts: number
}

/** `await using otp = createWhatsAppOtp(…)` closes it at the end of a script. */
export interface WhatsAppOtp extends AsyncDisposable {
  readonly basePath: string
  /** What the option of that name turned on. */
  readonly methods: readonly Method[]
  /** Where Meta's webhook is served, or `null` without the `webhook` option. */
  readonly webhookPath: string | null
  /** Opens the database now, so a bad path or a wrong secret fails at startup instead of at the first code. */
  ready: () => Promise<void>
  /** Sends a new code. When `canEnterCode` is true, show the code field and keep `token` in the session. */
  start: (input: StartInput) => Promise<DispatchResult>
  /** Sends the same code again. It keeps its first deadline. */
  resend: (input: ResendInput) => Promise<ResendResult>
  /** Spends the code when it is right. Take the number from the result, never from the form. */
  check: (input: CheckInput) => Promise<CheckResult>
  /** Gives the visitor a message to send you. Needs `inbound` in `methods`. */
  startInbound: (input: StartInboundInput) => Promise<StartInboundResult>
  /** Whether that message has come from the number. Answers `verified: true` once, so sign the visitor in then. */
  checkInbound: (input: CancelInput) => Promise<CheckInboundResult>
  /** Ends a pending code; `cancelled` is false when it had already ended. */
  cancel: (input: CancelInput) => Promise<CancelResult>
  /** How a code and its latest message are doing, or `null` for an unknown `token`. */
  status: (input: CancelInput) => Promise<CodeStatus | null>
  /** Deletes a person's rows. Also forgets their hourly and daily limits, so call it only from trusted code. */
  erase: (input: EraseInput) => Promise<Erased>
  /** Totals, days and outcomes of the last days or of any period that is still kept. */
  stats: (options?: StatsOptions) => Promise<Stats>
  /** Verifications, newest first. 25 to a `page`, with the total. */
  list: (options?: ListOptions) => Promise<VerificationPage>
  /** When Meta last accepted a code and last called the webhook, and recent problems. */
  health: () => Promise<Health>
  /** Serves the webhook and the panel under `basePath`. */
  handler: (request: Request) => Promise<Response>
  /** Waits for work in progress, then closes the database. */
  close: () => Promise<void>
}
