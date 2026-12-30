import { acceptedBy, applyReport, bindMessage, problemOfFailure, RESERVED } from '../codes/deliveries.ts'
import { parseInboundMessages } from '../codes/inbound-message.ts'
import { applyInboundMessage } from '../codes/inbound.ts'
import { announce, problemsToTell, takeBackProblems } from '../codes/problems.ts'
import { holdOn } from '../codes/quota.ts'
import { ARRIVED } from '../codes/received.ts'
import { ACCOUNT_EVENT, BAN_LIFTED, LANGUAGE_GAP, TEMPLATE_STATUS, WEBHOOK_FIELD } from '../meta/vocabulary.ts'
import {
  NO_TIME,
  parseAbuseReports,
  parseAccountEvents,
  parseStatuses,
  verifySignature,
  verifySubscription,
  type AbuseReport,
  type AccountEvent,
  type DeliveryStatus
} from '../meta/webhook.ts'
import { withOverrides } from '../options/overrides.ts'
import { IN_FLIGHT_MS, MIN_RESEND_LIFE_MS } from '../options/policy.ts'
import type { Context, CurrentContext } from '../options/settings.ts'
import {
  ENCODING,
  HEADER,
  HTTP_METHOD,
  HTTP_STATUS,
  LOG_PREFIX,
  METHOD,
  MIME,
  PROBLEM_TYPE,
  RECEIPT_STATUS
} from '../shared/constants.ts'
import { StorageBusyError } from '../shared/errors.ts'
import { isRecord, parsedJson, text, type Json } from '../shared/guards.ts'
import { hasCallingCode } from '../shared/phone.ts'
import { SECOND_MS } from '../shared/time.ts'
import { bytesIn, numberIn, textIn } from '../storage/database.ts'
import { DIGEST } from '../storage/keys.ts'
import { COLUMN } from '../storage/schema.ts'
import type { ProviderProblem, WebhookOptions } from '../types.ts'
import { bodyUpTo } from './body.ts'
import { emptyResponse, GET_AND_POST, methodNotAllowed } from './response.ts'

const MEBIBYTE = 1_048_576
const MAX_BODY_MEBIBYTES = 3

/** Meta's documented ceiling for one delivery. */
export const MAX_BODY_BYTES = MAX_BODY_MEBIBYTES * MEBIBYTE
const KNOWN_STATUSES: ReadonlySet<string> = new Set(Object.values(RECEIPT_STATUS))
const ACCOUNT_EVENTS: ReadonlySet<string> = new Set(Object.values(ACCOUNT_EVENT))

const PROBLEM_BY_TEMPLATE_STATUS = new Map<string, ProviderProblem['type']>([
  [TEMPLATE_STATUS.PAUSED, PROBLEM_TYPE.TEMPLATE_PAUSED],
  [TEMPLATE_STATUS.DISABLED, PROBLEM_TYPE.TEMPLATE_DISABLED],
  [TEMPLATE_STATUS.REJECTED, PROBLEM_TYPE.TEMPLATE_MISSING],
  [TEMPLATE_STATUS.DELETED, PROBLEM_TYPE.TEMPLATE_MISSING],
  [TEMPLATE_STATUS.PENDING_DELETION, PROBLEM_TYPE.TEMPLATE_MISSING]
])

/** The plus keeps SQLite off the index of messages, which would walk every unanswered send ever kept. */
const SELECT_IN_FLIGHT = `
  SELECT 1 FROM dispatch
  WHERE reserved > $since AND +wamid_mac IS NULL AND refusal IS NULL
  LIMIT 1`

const SELECT_MESSAGE = 'SELECT 1 FROM dispatch WHERE wamid_mac = $wamid'

/** A repeated status changes nothing, unless it brings the reason that was missing. */
const INSERT_RECEIPT = `
  INSERT INTO receipt (wamid_mac, status, received, error, matched)
  VALUES ($wamid, $status, max($at, coalesce(${RESERVED}, 0)), $error, $matched)
  ON CONFLICT DO UPDATE SET error = excluded.error
  WHERE error IS NULL AND excluded.error IS NOT NULL`

const INSERT_REPORT = 'INSERT INTO abuse_report (wamid_mac, received) VALUES ($wamid, $at) ON CONFLICT DO NOTHING'

const SELECT_OPEN = `
  SELECT row_id, phone_mac, phone_box, expires FROM verification
  WHERE phone_box IS NOT NULL AND expires > $now AND template = $template AND language = coalesce($language, language)`

const TOUCH_WEBHOOK = 'UPDATE config SET last_webhook_at = $now'

export const RAW_BODY_HELP =
  `${LOG_PREFIX} The raw body of a request is unavailable. Mount the handler before anything that reads the body ` +
  '(in Express: app.use(nodeHandler(otp)) before express.json()), or pass the raw bytes with nodeHandler(otp, { rawBody }). ' +
  'A parsed body cannot be used: it no longer matches its signature.'

interface Affected {
  name: string
  /** Left out when the event is about every language. */
  language: string | undefined
}

export const declaresTooMuch = (headers: Headers): boolean =>
  Number(headers.get(HEADER.CONTENT_LENGTH)) > MAX_BODY_BYTES

const isOurMessage = ({ db }: Context, wamid: Uint8Array): boolean => db.get(SELECT_MESSAGE, { wamid }) !== undefined

const hasSendInFlight = ({ db }: Context, now: number): boolean =>
  db.get(SELECT_IN_FLIGHT, { since: now - IN_FLIGHT_MS }) !== undefined

/**
 * When it had happened for certain, which may be long before we hear of it. Meta tells the second it began in, so this is
 * the end of that second: a failure must not look older than a message that was accepted before it.
 */
const happenedAt = (timestamp: number, now: number): number =>
  timestamp === NO_TIME ? now : Math.min(timestamp + SECOND_MS - 1, now)

/** Meta had the message by then, and when it arrived, no failure of it counts. */
const applyToOurs = (context: Context, wamid: Uint8Array, { status, at }: { status: string; at: number }): void => {
  acceptedBy(context, wamid, at)

  if (ARRIVED.has(status)) takeBackProblems(context, wamid)
}

/**
 * The number may send other messages too, so a status is only stored when it can be about one of our codes. Returns the
 * message when its failure is to be looked at, once everything that came along with it is stored too.
 */
const applyStatus = (context: Context, event: DeliveryStatus, now: number): Buffer[] => {
  const { status, callbackData, errorCode, timestamp } = event

  if (!KNOWN_STATUSES.has(status)) return []

  const wamid = context.keys.mac(DIGEST.MESSAGE, event.messageId)
  const at = happenedAt(timestamp, now)
  const isBound = bindMessage(context, callbackData, { wamid, acceptedAt: at })
  const isOurs = isOurMessage(context, wamid)

  if (!isOurs && (callbackData !== undefined || !hasSendInFlight(context, now))) return []

  const changed = context.db.run(INSERT_RECEIPT, {
    wamid,
    status,
    at,
    error: errorCode ?? null,
    matched: Number(isOurs)
  })

  if (isOurs) applyToOurs(context, wamid, { status, at })

  return isBound || (changed > 0 && status === RECEIPT_STATUS.FAILED) ? [wamid] : []
}

const applyAbuseReport = (context: Context, report: AbuseReport, now: number): void => {
  const wamid = context.keys.mac(DIGEST.MESSAGE, report.messageId)
  const at = happenedAt(report.timestamp, now)

  if (isOurMessage(context, wamid)) applyReport(context, wamid, at)
  else context.db.run(INSERT_REPORT, { wamid, at })
}

/** Each message once, by its bytes. */
const distinct = (wamids: readonly Buffer[]): Buffer[] => [
  ...new Map(wamids.map(wamid => [wamid.toString(ENCODING.HEX), wamid])).values()
]

const accountProblem = ({ event, ban_info: ban }: Json, at: number): ProviderProblem | null => {
  const lifted = isRecord(ban) && ban.waba_ban_state === BAN_LIFTED

  return ACCOUNT_EVENTS.has(text(event) ?? '') && !lifted ? { type: PROBLEM_TYPE.ACCOUNT_RESTRICTED, at } : null
}

/** The template of new codes, or of a code that can still be sent again before it ends. */
const isInUse = (context: CurrentContext, { name, language }: Affected, now: number): boolean => {
  const { template } = context.settings

  if (template === null || name === template.name) return template !== null

  const open = context.db.all(SELECT_OPEN, { template: name, language: language ?? null, now })

  return open.some(row => {
    const phone = context.keys.open(textIn(row, COLUMN.ROW_ID), bytesIn(row, COLUMN.PHONE_BOX))

    if (!hasCallingCode(phone, context.settings.allowedCallingCodes)) return false

    const { until } = holdOn(context, { phoneMac: bytesIn(row, COLUMN.PHONE_MAC), network: null, now })

    return numberIn(row, COLUMN.EXPIRES) - Math.max(until, now) >= MIN_RESEND_LIFE_MS
  })
}

const templateProblem = (context: CurrentContext, value: Json, at: number): ProviderProblem | null => {
  const type = PROBLEM_BY_TEMPLATE_STATUS.get(text(value.event) ?? '')
  const template = text(value.message_template_name)
  const language = text(value.message_template_language)?.replace(LANGUAGE_GAP.WEB, LANGUAGE_GAP.META)

  if (type === undefined || template === undefined || !isInUse(context, { name: template, language }, at)) return null

  return { type, at, template, ...(language !== undefined && { language }) }
}

const problemOfEvent = (
  context: CurrentContext,
  { field, value }: AccountEvent,
  at: number
): ProviderProblem | null => {
  if (field === WEBHOOK_FIELD.ACCOUNT) return accountProblem(value, at)

  if (field === WEBHOOK_FIELD.TEMPLATE) return templateProblem(context, value, at)

  return null
}

const apply = async (context: Context, body: unknown): Promise<void> => {
  const { db, settings } = context

  const isOurs = (event: { phoneNumberId: string }): boolean => event.phoneNumberId === settings.phoneNumberId

  const statuses = parseStatuses(body).filter(isOurs)
  const reports = parseAbuseReports(body).filter(isOurs)
  const events = parseAccountEvents(body).filter(({ wabaId }) => wabaId === settings.webhook?.wabaId)
  const messages = settings.methods.includes(METHOD.INBOUND) ? parseInboundMessages(body).filter(isOurs) : []

  // Someone else's events say nothing about whether ours arrive.
  if (statuses.length + reports.length + events.length + messages.length === 0) return

  await db.open()

  const problems = await db.write(() => {
    const now = context.now()

    db.run(TOUCH_WEBHOOK, { now })

    for (const report of reports) applyAbuseReport(context, report, now)

    for (const message of messages) applyInboundMessage(context, message, now)

    const affected = distinct(statuses.flatMap(status => applyStatus(context, status, now)))

    return [
      ...affected.flatMap(wamid => problemOfFailure(context, wamid)),
      ...events.flatMap(event => problemsToTell(context, problemOfEvent(withOverrides(context), event, now)))
    ]
  })

  announce(context, problems)
}

const handshake = ({ verifyToken }: WebhookOptions, request: Request): Response => {
  const query = Object.fromEntries(new URL(request.url).searchParams)
  const challenge = verifySubscription(query, verifyToken)

  if (challenge === null) return emptyResponse(HTTP_STATUS.FORBIDDEN)

  return new Response(challenge, { headers: { [HEADER.CONTENT_TYPE]: MIME.TEXT } })
}

const receive = async (context: Context, { appSecret }: WebhookOptions, request: Request): Promise<Response> => {
  const raw = declaresTooMuch(request.headers) ? null : await bodyUpTo(MAX_BODY_BYTES, request)

  if (raw === null) return emptyResponse(HTTP_STATUS.PAYLOAD_TOO_LARGE)

  if (!verifySignature(raw, request.headers.get(HEADER.SIGNATURE), appSecret))
    return emptyResponse(HTTP_STATUS.UNAUTHORIZED)

  const body = parsedJson(raw.toString())

  if (!isRecord(body)) return emptyResponse(HTTP_STATUS.BAD_REQUEST)

  try {
    await apply(context, body)

    return emptyResponse(HTTP_STATUS.OK)
  } catch (error) {
    // Meta repeats a webhook that was not answered with 200.
    if (error instanceof StorageBusyError) return emptyResponse(HTTP_STATUS.UNAVAILABLE)

    throw error
  }
}

/** For a body that something else has already read, so that its signature cannot be checked. */
export const refuseReadBody = (): Response => {
  console.error(RAW_BODY_HELP)

  return emptyResponse(HTTP_STATUS.SERVER_ERROR)
}

export const handleWebhook = (
  context: Context,
  webhook: WebhookOptions,
  request: Request
): Promise<Response> | Response => {
  if (request.method === HTTP_METHOD.GET) return handshake(webhook, request)

  if (request.method !== HTTP_METHOD.POST) return methodNotAllowed(GET_AND_POST)

  if (request.bodyUsed || request.body?.locked) return refuseReadBody()

  return receive(context, webhook, request)
}
