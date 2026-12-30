import type { SendResult } from '../meta/sender.ts'
import { withOverrides } from '../options/overrides.ts'
import { ID_BYTES, REQUEST_ID_LENGTH } from '../options/policy.ts'
import type { Context, CurrentContext } from '../options/settings.ts'
import { assertDistinct, assertText, assertValid } from '../shared/assert.ts'
import { BLOCK_REASON, DISPATCH_STATUS, ERROR_CODE, KEY_SEPARATOR, LOG_PREFIX, WITHHELD } from '../shared/constants.ts'
import { WhatsAppOtpError } from '../shared/errors.ts'
import { sameBytes } from '../shared/guards.ts'
import { bytesOrNullIn, PATIENT_RETRIES, textIn } from '../storage/database.ts'
import { DIGEST, randomHex } from '../storage/keys.ts'
import { COLUMN } from '../storage/schema.ts'
import { storedOf, type StoredVerification } from '../storage/stored.ts'
import type {
  BlockReason,
  DispatchBlocked,
  DispatchInactive,
  DispatchKind,
  DispatchLimited,
  DispatchResult,
  Problem,
  ResendInput
} from '../types.ts'
import { bindMessage, forgetErased, outcomeOf, problemOfFailure, settleSend, type SendOutcome } from './deliveries.ts'
import { networkOf } from './network.ts'
import { countPrevented } from './prevented.ts'
import { announce, problemOfCode, problemsToTell } from './problems.ts'
import { holdOn, secondsUntil, spendDaily, type QuotaRequest } from './quota.ts'
import { isOpen } from './verification.ts'

const SELECT_REQUEST = `
  SELECT d.id AS dispatch_id, d.client_mac, d.network_mac, v.*
  FROM dispatch d JOIN verification v ON v.row_id = d.vid
  WHERE d.request_mac = $request`

const INSERT_DISPATCH = `
  INSERT INTO dispatch (id, vid, kind, request_mac, client_mac, network_mac, reserved)
  VALUES ($dispatchId, $rowId, $kind, $request, $client, $network, $now)`

const REFUSE = 'UPDATE dispatch SET refusal = $reason WHERE id = $dispatchId AND wamid_mac IS NULL'

/** The request id is free again: a later try may send. */
const WITHHOLD = 'UPDATE dispatch SET refusal = $reason, request_mac = NULL WHERE id = $dispatchId'

/** Keyed digests of who asks. A request id belongs to one `client`, while the limits count its whole `network`. */
export interface Caller {
  request: Uint8Array | null
  client: Uint8Array | null
  network: Uint8Array | null
}

/** A send that is counted and stored, but not made yet. */
export interface Reserved {
  dispatchId: string
  kind: DispatchKind
  rowId: string
  phone: string
  phoneMac: Uint8Array
  network: Uint8Array | null
  template: string
  language: string
  expiresAt: number
  /** When its limits allow the number another message. */
  holdUntil: number
}

export type Unheld = Omit<Reserved, 'dispatchId' | 'holdUntil' | 'network'>

export interface Reservation {
  reserved: Reserved
  problems: Problem[]
}

/** What is left of a send once it is stored. */
type StoredSend = Pick<Reserved, 'dispatchId' | 'expiresAt' | 'network' | 'phoneMac' | 'rowId'>

/** One of the two, once the last look is over. */
interface Handoff {
  sending?: Promise<SendResult>
  instead?: DispatchBlocked | DispatchInactive
}

export const inactive = (): DispatchInactive => ({ canEnterCode: false, status: DISPATCH_STATUS.INACTIVE })

export const blocked = (reason: BlockReason): DispatchBlocked => ({
  canEnterCode: false,
  status: DISPATCH_STATUS.BLOCKED,
  reason
})

/** Turns a request away and counts it, or `null` when a message may go now. */
export const heldBack = (context: CurrentContext, request: QuotaRequest): DispatchLimited | null => {
  const { now } = request
  const { until, reason } = holdOn(context, request)

  if (until <= now) return null

  countPrevented(context, reason, now)

  return {
    canEnterCode: false,
    status: DISPATCH_STATUS.LIMITED,
    retryAfterSeconds: secondsUntil(until, now),
    reason
  }
}

export const newId = (): string => randomHex(ID_BYTES)

const requestMac = ({ keys }: Context, kind: DispatchKind, requestId: string | undefined): Buffer | null => {
  if (requestId === undefined) return null

  assertText({ requestId })
  assertDistinct({ requestId })

  const { MIN, MAX } = REQUEST_ID_LENGTH

  assertValid(requestId.length >= MIN && requestId.length <= MAX, `\`requestId\` takes ${MIN} to ${MAX} characters`)

  return keys.mac(DIGEST.REQUEST, `${kind}${KEY_SEPARATOR}${requestId}`)
}

export const clientMacs = ({ keys }: Context, client: string | null): Pick<Caller, 'client' | 'network'> => {
  if (client === null) return { client: null, network: null }

  assertValid(typeof client === 'string', "`client` must be the visitor's address, or null to limit visitors yourself")
  assertDistinct({ client })

  return { client: keys.mac(DIGEST.CLIENT, client), network: keys.mac(DIGEST.NETWORK, networkOf(client)) }
}

export const callerOf = (
  context: Context,
  kind: DispatchKind,
  { requestId, client }: Pick<ResendInput, 'client' | 'requestId'>
): Caller => ({
  request: requestMac(context, kind, requestId),
  ...clientMacs(context, client)
})

/** How long the number has to wait for another message. Other sends may have used up a limit since this one began. */
const waitAfter = (context: CurrentContext, { phoneMac, network }: StoredSend): number => {
  const now = context.now()

  return secondsUntil(holdOn(context, { phoneMac, network, now }).until, now)
}

const answerOf = (
  { keys }: Context,
  send: StoredSend,
  outcome: SendOutcome,
  retryAfterSeconds: number
): DispatchResult => {
  const { rowId, expiresAt } = send
  const credential = { token: keys.token(rowId), expiresAt, retryAfterSeconds }

  if (outcome.status === DISPATCH_STATUS.REJECTED) return { canEnterCode: false, ...credential, ...outcome }

  return { canEnterCode: true, ...credential, status: outcome.status }
}

/** A code that has ended meanwhile is not offered for typing. */
const offered = (context: Context, { rowId }: StoredSend, result: DispatchResult): DispatchResult =>
  result.canEnterCode && !isOpen(context, rowId) ? inactive() : result

/** What is stored about a send. */
const resultOf = (context: CurrentContext, send: StoredSend): DispatchResult => {
  const outcome = outcomeOf(context, send.dispatchId)

  if (outcome.status === DISPATCH_STATUS.REJECTED && outcome.errorCode === WITHHELD.ENDED) return inactive()

  return offered(context, send, answerOf(context, send, outcome, waitAfter(context, send)))
}

/**
 * The first call's result, for a request id that was used before. The same id for another request, or from another
 * client, is refused: the result holds a credential.
 */
export const replayed = (
  context: CurrentContext,
  { request, client }: Caller,
  isSame: (stored: StoredVerification) => boolean
): DispatchResult | null => {
  if (request === null) return null

  const row = context.db.get(SELECT_REQUEST, { request })

  if (row === undefined) return null

  const stored = storedOf(row)

  if (!isSame(stored) || !sameBytes(bytesOrNullIn(row, COLUMN.CLIENT_MAC), client))
    throw new WhatsAppOtpError(ERROR_CODE.REQUEST_ID_REUSED, '`requestId` was already used for a different request')

  return resultOf(context, {
    dispatchId: textIn(row, COLUMN.DISPATCH_ID),
    rowId: stored.rowId,
    expiresAt: stored.expiresAt,
    phoneMac: stored.phoneMac,
    network: bytesOrNullIn(row, COLUMN.NETWORK_MAC)
  })
}

export const reserve = (
  context: CurrentContext,
  send: Unheld,
  { request, client, network }: Caller,
  now: number
): Reservation => {
  const { rowId, kind, phoneMac } = send
  const dispatchId = newId()

  context.db.run(INSERT_DISPATCH, { dispatchId, rowId, kind, now, request, client, network })

  const problems = spendDaily(context, now)
  const { until: holdUntil } = holdOn(context, { phoneMac, network, now })

  return { reserved: { ...send, dispatchId, network, holdUntil }, problems }
}

/** The problems that Meta's answer tells of. */
const problemsOf = (context: Context, { dispatchId, template, language }: Reserved, sent: SendResult): Problem[] => {
  const { db, keys } = context
  const now = context.now()

  if (sent.status === DISPATCH_STATUS.ACCEPTED) {
    const wamid = keys.mac(DIGEST.MESSAGE, sent.messageId)

    return bindMessage(context, dispatchId, { wamid, acceptedAt: now }) ? problemOfFailure(context, wamid) : []
  }

  if (sent.status === DISPATCH_STATUS.REJECTED) db.run(REFUSE, { dispatchId, reason: sent.code })

  // A webhook has told already that Meta has the message, so this answer says nothing about sending.
  if (outcomeOf(context, dispatchId).status === DISPATCH_STATUS.ACCEPTED) return []

  return problemsToTell(context, problemOfCode(sent.code, { name: template, language }, now))
}

/** Stores Meta's answer and returns the problems somebody should hear about. */
const store = (context: Context, reserved: Reserved, sent: SendResult): Problem[] => {
  const { dispatchId } = reserved
  const doubt = sent.status === DISPATCH_STATUS.ACCEPTED ? null : sent.code

  if (!settleSend(context, dispatchId, doubt)) return []

  const problems = problemsOf(context, reserved, sent)

  // Without an answer, a webhook may still tell.
  if (outcomeOf(context, dispatchId).status !== DISPATCH_STATUS.UNKNOWN) forgetErased(context, dispatchId)

  return problems
}

const outcomeOfAnswer = (sent: SendResult): SendOutcome =>
  sent.status === DISPATCH_STATUS.REJECTED ? { status: sent.status, errorCode: sent.code } : { status: sent.status }

export const hasExpired = ({ now }: Context, { expiresAt }: Reserved): boolean => expiresAt <= now()

/** Meta's answer when it could not be stored. Even the look at the code may fail then; its deadline is known. */
const unstored = (context: Context, reserved: Reserved, sent: SendResult): DispatchResult => {
  const wait = secondsUntil(reserved.holdUntil, context.now())
  const answer = answerOf(context, reserved, outcomeOfAnswer(sent), wait)

  try {
    return offered(context, reserved, answer)
  } catch {
    return answer.canEnterCode && hasExpired(context, reserved) ? inactive() : answer
  }
}

/**
 * The message may be on its way, so a storage failure here must not look like a failed send: the caller still gets
 * Meta's answer and the credential, and the stored send stays without one.
 */
const settle = async (context: Context, reserved: Reserved, sent: SendResult): Promise<DispatchResult> => {
  try {
    const { result, problems } = await context.db.write(() => {
      const found = store(context, reserved, sent)

      return { problems: found, result: resultOf(withOverrides(context), reserved) }
    }, PATIENT_RETRIES)

    announce(context, problems)

    return result
  } catch (error) {
    console.error(LOG_PREFIX, "Meta's answer could not be stored:", error)

    return unstored(context, reserved, sent)
  }
}

/** The caller hears of the failed look, so a failure to mark the send is only logged. */
const markUnchecked = async ({ db }: Context, { dispatchId }: Reserved): Promise<void> => {
  try {
    await db.write(() => db.run(WITHHOLD, { dispatchId, reason: WITHHELD.UNCHECKED }), PATIENT_RETRIES)
  } catch (error) {
    console.error(LOG_PREFIX, 'A send that was not made could not be marked:', error)
  }
}

/**
 * Marks the send and says what to answer instead of making it: since its reservation the code was cancelled, used or
 * erased or has expired, or somebody stopped all sending.
 */
const withheld = (context: Context, { rowId, dispatchId }: Reserved): DispatchBlocked | DispatchInactive | null => {
  const { db, now } = context

  if (!isOpen(context, rowId)) {
    db.run(REFUSE, { dispatchId, reason: WITHHELD.ENDED })
    forgetErased(context, dispatchId)

    return inactive()
  }

  if (!withOverrides(context).settings.isPaused) return null

  db.run(WITHHOLD, { dispatchId, reason: WITHHELD.STOPPED })
  countPrevented(context, BLOCK_REASON.PAUSED, now())

  return blocked(BLOCK_REASON.PAUSED)
}

const deliver = (context: Context, reserved: Reserved): Promise<SendResult> => {
  const { rowId, phone, template, language, kind, dispatchId } = reserved

  return context.deliver({
    token: context.keys.token(rowId),
    kind,
    to: phone,
    code: context.keys.code(rowId),
    template,
    language,
    callbackData: dispatchId
  })
}

/** A message that could not even be handed over has not left. */
const answered = async (context: Context, reserved: Reserved, sending: Promise<SendResult>): Promise<SendResult> => {
  try {
    return await sending
  } catch (error) {
    await markUnchecked(context, reserved)

    throw error
  }
}

/** Makes a reserved send, unless something came between. Whoever cannot find out does not send. */
export const dispatch = async (context: Context, { reserved, problems }: Reservation): Promise<DispatchResult> => {
  announce(context, problems)

  const handoff: Handoff = {}

  try {
    // The message leaves under the lock of the last look, so no process can erase or stop anything in between.
    await context.db.write(() => {
      const instead = withheld(context, reserved)

      if (instead === null) handoff.sending = deliver(context, reserved)
      else handoff.instead = instead
    }, PATIENT_RETRIES)
  } catch (error) {
    if (handoff.sending === undefined) {
      await markUnchecked(context, reserved)

      throw error
    }

    // The message has left, so its answer counts, whatever became of the lock.
    console.error(LOG_PREFIX, 'The lock of a send could not be released:', error)
  }

  const { sending, instead = inactive() } = handoff

  return sending === undefined ? instead : settle(context, reserved, await answered(context, reserved, sending))
}
