import type { Context } from '../options/settings.ts'
import { DISPATCH_STATUS, RECEIPT_STATUS } from '../shared/constants.ts'
import { bytesOrNullIn, numberIn, numberOrNullIn, textIn, textOrNullIn } from '../storage/database.ts'
import { forgetting, lastFailedSend } from '../storage/history.ts'
import { COLUMN } from '../storage/schema.ts'
import type { DispatchSent, Problem, SendFailure } from '../types.ts'
import { problemOfCode, problemsToTell } from './problems.ts'
import { DELIVERED } from './received.ts'

/** Meta tells whole seconds, which may round an event to before its own message. */
export const RESERVED = '(SELECT reserved FROM dispatch WHERE wamid_mac = $wamid)'

/** Ends a pending verification because its owner did not ask for it. A verified one is only flagged. */
const FLAG_REPORTED = `
  UPDATE verification SET phone_box = NULL, reported_at = max($at, ${RESERVED})
  WHERE reported_at IS NULL
    AND row_id = (SELECT vid FROM dispatch WHERE wamid_mac = $wamid)`

const BIND_MESSAGE = `
  UPDATE dispatch SET wamid_mac = $wamid, accepted = max(reserved, $at)
  WHERE id = $dispatchId AND wamid_mac IS NULL AND refusal IS NULL
    AND NOT EXISTS (SELECT 1 FROM dispatch WHERE wamid_mac = $wamid)`

/** Meta had the message by the time of anything it reports about it. */
const ACCEPTED_BY = `
  UPDATE dispatch SET accepted = max(reserved, min(accepted, $at))
  WHERE wamid_mac = $wamid`

const SELECT_FIRST_NEWS = 'SELECT min(received) AS received FROM receipt WHERE wamid_mac = $wamid'
const TAKE_EARLY_REPORT = 'DELETE FROM abuse_report WHERE wamid_mac = $wamid RETURNING received'

const MATCH_RECEIPTS = `
  UPDATE receipt SET matched = 1, received = max(received, ${RESERVED})
  WHERE wamid_mac = $wamid`

const SELECT_OUTCOME = 'SELECT wamid_mac, refusal FROM dispatch WHERE id = $dispatchId'

const SELECT_FAILURE = `
  SELECT r.error, r.received, coalesce(v.template, d.template) AS template, coalesce(v.language, d.language) AS language
  FROM receipt r
  JOIN dispatch d ON d.wamid_mac = r.wamid_mac
  LEFT JOIN verification v ON v.row_id = d.vid
  WHERE r.wamid_mac = $wamid AND r.status = '${RECEIPT_STATUS.FAILED}' AND r.error IS NOT NULL
    AND NOT ${DELIVERED}`

const SELECT_LAST_FAILURE = lastFailedSend()
const SETTLE = 'UPDATE dispatch SET settled_at = $now, doubt = $doubt WHERE id = $dispatchId'
const FORGET_ERASED = forgetting('SELECT id FROM dispatch WHERE id = $dispatchId AND vid IS NULL')

const FLAG_MESSAGE = `
  UPDATE dispatch SET reported_at = max($at, reserved)
  WHERE wamid_mac = $wamid AND reported_at IS NULL`

export type SendOutcome =
  { status: DispatchSent['status'] } | { status: typeof DISPATCH_STATUS.REJECTED; errorCode: string }

interface AcceptedMessage {
  wamid: Uint8Array
  /** A webhook may be the first to tell, and then Meta had the message by the time of its event. */
  acceptedAt: number
}

/** Moves the acceptance back to news that is older. */
export const acceptedBy = ({ db }: Context, wamid: Uint8Array, at: number): void => {
  db.run(ACCEPTED_BY, { wamid, at })
}

/** Notes that Meta's answer came, or why none did. `false` when the send is no longer known. */
export const settleSend = ({ db, now }: Context, dispatchId: string, doubt: string | null): boolean =>
  db.run(SETTLE, { dispatchId, doubt, now: now() }) > 0

/** A send whose person was erased is only kept until it is known what became of it. */
export const forgetErased = ({ db }: Context, dispatchId: string): void => {
  FORGET_ERASED(db, { dispatchId })
}

export const lastFailure = ({ db }: Context): SendFailure | null => {
  const row = db.get(SELECT_LAST_FAILURE)

  if (row === undefined) return null

  return {
    at: numberIn(row, COLUMN.AT),
    status: numberIn(row, COLUMN.FOR_SURE) === 1 ? DISPATCH_STATUS.REJECTED : DISPATCH_STATUS.UNKNOWN,
    errorCode: textIn(row, COLUMN.CODE)
  }
}

export const applyReport = (context: Context, wamid: Uint8Array, at: number): void => {
  context.db.run(FLAG_REPORTED, { wamid, at })
  context.db.run(FLAG_MESSAGE, { wamid, at })
  acceptedBy(context, wamid, at)
}

/**
 * The problem behind a message that Meta accepted and could not deliver, when somebody should hear of it. It is as old
 * as the failure, which may be found out later than another message was accepted.
 */
export const problemOfFailure = (context: Context, wamid: Uint8Array): Problem[] => {
  const row = context.db.get(SELECT_FAILURE, { wamid })

  if (row === undefined) return []

  const template = { name: textIn(row, COLUMN.TEMPLATE), language: textIn(row, COLUMN.LANGUAGE) }
  const problem = problemOfCode(textIn(row, COLUMN.ERROR), template, numberIn(row, COLUMN.RECEIVED))

  return problemsToTell(context, problem, wamid)
}

/**
 * Ties Meta's message to our dispatch, whichever arrives first: the answer to the send or a webhook. What was already
 * received about the message is applied now. A dispatch that has another message, or was refused, is left alone, and
 * the answer is `false`, as it is for a status that names none.
 */
export const bindMessage = (
  context: Context,
  dispatchId: string | undefined,
  { wamid, acceptedAt }: AcceptedMessage
): boolean => {
  const { db } = context

  if (dispatchId === undefined || db.run(BIND_MESSAGE, { dispatchId, wamid, at: acceptedAt }) === 0) return false

  db.run(MATCH_RECEIPTS, { wamid })

  const firstNews = numberOrNullIn(db.get(SELECT_FIRST_NEWS, { wamid }), COLUMN.RECEIVED)

  if (firstNews !== null) acceptedBy(context, wamid, firstNews)

  const report = db.get(TAKE_EARLY_REPORT, { wamid })

  if (report !== undefined) applyReport(context, wamid, numberIn(report, COLUMN.RECEIVED))

  return true
}

/** The refusal of a dispatch, or whether Meta is known to have it. */
export const outcomeOf = ({ db }: Context, dispatchId: string): SendOutcome => {
  const row = db.get(SELECT_OUTCOME, { dispatchId })

  if (row === undefined) return { status: DISPATCH_STATUS.UNKNOWN }

  const refusal = textOrNullIn(row, COLUMN.REFUSAL)

  if (refusal !== null) return { status: DISPATCH_STATUS.REJECTED, errorCode: refusal }

  const isAccepted = bytesOrNullIn(row, COLUMN.WAMID_MAC) !== null

  return { status: isAccepted ? DISPATCH_STATUS.ACCEPTED : DISPATCH_STATUS.UNKNOWN }
}
