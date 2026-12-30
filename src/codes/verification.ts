import { IN_FLIGHT_MS, MAX_MISSES } from '../options/policy.ts'
import { purposeOf, refOf, type Context } from '../options/settings.ts'
import { assertStrings, assertValid } from '../shared/assert.ts'
import { CHECK_REASON } from '../shared/constants.ts'
import { numberIn } from '../storage/database.ts'
import { forgetting } from '../storage/history.ts'
import { DIGEST, isCodeShaped } from '../storage/keys.ts'
import { COLUMN } from '../storage/schema.ts'
import { storedOf, type StoredVerification } from '../storage/stored.ts'
import type { CancelInput, CancelResult, CheckClosed, CheckInput, CheckResult, Erased, EraseInput } from '../types.ts'
import { DELIVERY_FAILED } from './received.ts'

const SPACES = /\s/g
const SELECT_ROW = 'SELECT * FROM verification WHERE row_id = $rowId'
const SELECT_CHALLENGE = 'SELECT * FROM verification WHERE token_mac = $token AND purpose = $purpose'

/**
 * A code whose every send was refused reached nobody, so nobody can rightly know it. A send without an answer counts:
 * the message can arrive before Meta's answer does.
 */
const HAS_POSSIBLE_SEND = 'SELECT 1 FROM dispatch WHERE vid = $rowId AND refusal IS NULL AND id IS NOT $except LIMIT 1'

const COUNT_MISS = `
  UPDATE verification SET
    misses = misses + 1,
    phone_box = iif(misses + 1 >= ${MAX_MISSES}, NULL, phone_box)
  WHERE row_id = $rowId`

const MARK_VERIFIED = 'UPDATE verification SET verified_at = $now, phone_box = NULL WHERE row_id = $rowId'

/**
 * All messages of a verification carry the same code, so a typed one proves no more than that one of them arrived. That
 * is taken to be the first that may have, and nothing learned later changes it.
 */
const MARK_PROVEN = `
  UPDATE dispatch SET proven = 1
  WHERE id = (
    SELECT d.id FROM dispatch d
    WHERE d.vid = $rowId AND d.refusal IS NULL AND NOT ${DELIVERY_FAILED}
    ORDER BY d.reserved LIMIT 1)
  RETURNING reserved`

const NOTE_PROOF = 'UPDATE config SET proven_at = max(coalesce(proven_at, 0), $at)'
const MARK_CANCELLED = 'UPDATE verification SET cancelled_at = $now, phone_box = NULL WHERE row_id = $rowId'

const CANCEL_INBOUND = `
  UPDATE inbound SET cancelled_at = $now, phone_box = NULL
  WHERE token_mac = $token AND purpose = $purpose AND phone_box IS NOT NULL AND expires > $now`

/** The person's rows, by number or by ref; the parameter that is not given is NULL and matches nothing. */
const OWNED = 'SELECT row_id FROM verification WHERE phone_mac = $phone OR ref = $ref'

/** Meta may still tell what became of these. Until then they stay without the person and all that leads there. */
const DETACH = `
  UPDATE dispatch SET
    vid = NULL, request_mac = NULL, client_mac = NULL, network_mac = NULL,
    template = (SELECT template FROM verification WHERE row_id = vid),
    language = (SELECT language FROM verification WHERE row_id = vid)
  WHERE refusal IS NULL AND (settled_at IS NULL OR wamid_mac IS NULL) AND reserved > $since AND vid IN (${OWNED})`

const FORGET_OWNED = forgetting(`SELECT id FROM dispatch WHERE vid IN (${OWNED})`)
const DELETE_OWNED = `DELETE FROM verification WHERE row_id IN (${OWNED})`
const DELETE_INBOUND = 'DELETE FROM inbound WHERE phone_mac = $phone OR ref = $ref'

/** The digest of a credential, and the purpose it must have been made for. */
type Challenge = Readonly<{ token: Buffer; purpose: string }>

export const toChallenge = ({ keys }: Context, { token, purpose }: CancelInput): Challenge => {
  assertStrings({ token })

  return { token: keys.mac(DIGEST.TOKEN, token), purpose: purposeOf(purpose) }
}

/** The row a credential opens, for its purpose. */
export const challengeOf = ({ db }: Context, challenge: Challenge): StoredVerification | undefined => {
  const row = db.get(SELECT_CHALLENGE, challenge)

  return row && storedOf(row)
}

/** Why a verification takes no code any more, or `null` while it does. */
const closedReason = (stored: StoredVerification, now: number): CheckClosed['reason'] | null => {
  const { verifiedAt, reportedAt, cancelledAt, misses, expiresAt, phoneBox } = stored

  if ([verifiedAt, reportedAt, cancelledAt].some(at => at !== null)) return CHECK_REASON.INACTIVE

  if (misses >= MAX_MISSES) return CHECK_REASON.EXHAUSTED

  // The number is erased after the end, which a clock that was set back would not know.
  return expiresAt <= now || phoneBox === null ? CHECK_REASON.EXPIRED : null
}

export const isOpen = ({ db, now }: Context, rowId: string): boolean => {
  const row = db.get(SELECT_ROW, { rowId })

  return row !== undefined && closedReason(storedOf(row), now()) === null
}

/** Whether a message may have arrived; `except` leaves one send out. */
const hasPossibleSend = ({ db }: Context, rowId: string, except: string | null = null): boolean =>
  db.get(HAS_POSSIBLE_SEND, { rowId, except }) !== undefined

/** Whether the code still works and an earlier message than this send may have brought it. */
export const hasEarlierCode = (context: Context, rowId: string, dispatchId: string): boolean =>
  isOpen(context, rowId) && hasPossibleSend(context, rowId, dispatchId)

/** Whether a visitor who has the code could still type it. */
export const isUsable = (context: Context, stored: StoredVerification): boolean =>
  closedReason(stored, context.now()) === null && hasPossibleSend(context, stored.rowId)

const closed = (reason: CheckClosed['reason']): CheckClosed => ({ verified: false, reason })

const wrongCode = (attemptsLeft: number): CheckResult =>
  attemptsLeft === 0
    ? closed(CHECK_REASON.EXHAUSTED)
    : { verified: false, reason: CHECK_REASON.WRONG_CODE, attemptsLeft }

/** Compares the code of an open verification, and spends either the code or an attempt. */
const judge = (context: Context, stored: StoredVerification, code: string, now: number): CheckResult => {
  const { db, keys } = context
  const { rowId, phoneBox, purpose, ref, misses } = stored

  // Asked before the comparison, so the answer never tells whether a guess was right.
  if (phoneBox === null || !hasPossibleSend(context, rowId)) return closed(CHECK_REASON.INACTIVE)

  const attemptsLeft = MAX_MISSES - misses

  // A half-typed code is not a guess, so it costs no attempt.
  if (!isCodeShaped(code)) return wrongCode(attemptsLeft)

  if (!keys.isCode(rowId, code)) {
    db.run(COUNT_MISS, { rowId })

    return wrongCode(attemptsLeft - 1)
  }

  db.run(MARK_VERIFIED, { rowId, now })

  const proof = db.get(MARK_PROVEN, { rowId })

  if (proof !== undefined) db.run(NOTE_PROOF, { at: numberIn(proof, COLUMN.RESERVED) })

  return { verified: true, to: keys.open(rowId, phoneBox), purpose, ...(ref !== null && { ref }) }
}

export const check = (context: Context, { code, ...input }: CheckInput): Promise<CheckResult> => {
  const challenge = toChallenge(context, input)

  // An empty one is a half-typed code, not a mistake of the caller.
  assertStrings({ code })

  const typed = code.replaceAll(SPACES, '')

  return context.db.write(() => {
    const now = context.now()
    const stored = challengeOf(context, challenge)

    if (stored === undefined) return closed(CHECK_REASON.INACTIVE)

    const reason = closedReason(stored, now)

    return reason === null ? judge(context, stored, typed, now) : closed(reason)
  })
}

export const cancel = (context: Context, input: CancelInput): Promise<CancelResult> => {
  const challenge = toChallenge(context, input)

  return context.db.write(() => {
    const now = context.now()
    const stored = challengeOf(context, challenge)

    if (stored === undefined) return { cancelled: context.db.run(CANCEL_INBOUND, { ...challenge, now }) > 0 }

    if (closedReason(stored, now) !== null) return { cancelled: false }

    context.db.run(MARK_CANCELLED, { rowId: stored.rowId, now })

    return { cancelled: true }
  })
}

/** Exactly one owner, judged by what was given and not by what could be read: a typo must delete nothing. */
const ownerOf = ({ keys }: Context, { to, ref }: EraseInput): { phone: Buffer | null; ref: string | null } => {
  assertValid((to === undefined) !== (ref === undefined), '`erase` takes either `to` or `ref`')

  return to === undefined ? { phone: null, ref: refOf(ref) } : { phone: keys.phoneMac(to), ref: null }
}

export const erase = async (context: Context, input: EraseInput): Promise<Erased> => {
  const { db } = context
  const owner = ownerOf(context, input)

  const erased = await db.write(() => {
    const detached = db.run(DETACH, { ...owner, since: context.now() - IN_FLIGHT_MS })
    const { dispatches, receipts } = FORGET_OWNED(db, owner)
    const verifications = db.run(DELETE_OWNED, owner) + db.run(DELETE_INBOUND, owner)

    return { verifications, dispatches: detached + dispatches, receipts }
  })

  db.emptyLog()

  return erased
}
