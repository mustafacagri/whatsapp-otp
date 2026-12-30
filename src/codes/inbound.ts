import type { TextMessage } from '../meta/webhook.ts'
import { withOverrides } from '../options/overrides.ts'
import { LIFETIME_MS } from '../options/policy.ts'
import { assertMethod, purposeOf, refOf, type Context, type CurrentContext } from '../options/settings.ts'
import { assertStrings } from '../shared/assert.ts'
import { ARRIVAL, BLOCK_REASON, INBOUND_REASON, INBOUND_STATUS, LIMIT_REASON, METHOD } from '../shared/constants.ts'
import { hasCallingCode, isSamePhone, parsePhone } from '../shared/phone.ts'
import type { Range } from '../shared/time.ts'
import { bytesIn, numberIn, numberOrNullIn, textIn, textOrNullIn, totalIn, type Row } from '../storage/database.ts'
import { DIGEST } from '../storage/keys.ts'
import { COLUMN } from '../storage/schema.ts'
import type {
  CancelInput,
  CheckInboundResult,
  InboundBlocked,
  InboundCounts,
  InboundNotYet,
  StartInboundInput,
  StartInboundResult
} from '../types.ts'
import { clientMacs, newId } from './dispatch.ts'
import { createInboundRequest, inboundTextOf } from './inbound-message.ts'
import { inboundFreeAt, secondsUntil } from './quota.ts'
import { toChallenge } from './verification.ts'

const INSERT = `
  INSERT INTO inbound (row_id, token_mac, text_mac, phone_mac, phone_box, purpose, ref, network_mac, created, expires)
  VALUES ($rowId, $token, $text, $phone, $phoneBox, $purpose, $ref, $network, $now, $expiresAt)`

const SELECT_CHALLENGE = 'SELECT * FROM inbound WHERE token_mac = $token AND purpose = $purpose'

/** A message that proved the number stays the one that counts, whatever comes after it. */
const SELECT_AWAITED = `
  SELECT row_id, phone_box FROM inbound
  WHERE text_mac = $text AND phone_box IS NOT NULL AND expires > $now AND arrival IS NOT '${ARRIVAL.MATCHED}'`

const NOTE_ARRIVAL = 'UPDATE inbound SET arrival = $arrival WHERE row_id = $rowId'
const MARK_VERIFIED = 'UPDATE inbound SET verified_at = $now, phone_box = NULL WHERE row_id = $rowId'

/** A number to be proven, and what is known about the request. */
interface Subject {
  phone: string
  network: Uint8Array | null
  purpose: string
  ref: string | null
  text: string
}

const countArrivals = (arrival: string): string => `coalesce(sum(verified_at IS NULL AND arrival = '${arrival}'), 0)`

const COUNT = `
  SELECT count(*) AS started, count(verified_at) AS verified,
    ${countArrivals(ARRIVAL.OTHER_NUMBER)} AS other_number,
    ${countArrivals(ARRIVAL.HIDDEN_NUMBER)} AS hidden_number
  FROM inbound WHERE created >= $from AND created < $to`

const refused = (reason: InboundBlocked['reason']): InboundBlocked => ({ status: INBOUND_STATUS.BLOCKED, reason })

const open = (context: CurrentContext, { phone, network, purpose, ref, text }: Subject): StartInboundResult => {
  const { db, keys, settings } = context
  const now = context.now()

  if (!hasCallingCode(phone, settings.allowedCallingCodes)) return refused(BLOCK_REASON.CALLING_CODE)

  const freeAt = inboundFreeAt(context, network, now)

  if (freeAt > now)
    return {
      status: INBOUND_STATUS.LIMITED,
      reason: LIMIT_REASON.CLIENT_HOUR,
      retryAfterSeconds: secondsUntil(freeAt, now)
    }

  const rowId = newId()
  const token = keys.token(rowId)
  const request = createInboundRequest({ inboundNumber: settings.inboundNumber, text })
  const expiresAt = now + LIFETIME_MS

  db.run(INSERT, {
    rowId,
    token: keys.mac(DIGEST.TOKEN, token),
    text: keys.mac(DIGEST.INBOUND, request.text),
    phone: keys.phoneMac(phone),
    phoneBox: keys.seal(rowId, phone),
    purpose,
    ref,
    network,
    now,
    expiresAt
  })

  return { status: INBOUND_STATUS.READY, token, ...request, expiresAt }
}

export const startInbound = (
  context: Context,
  input: StartInboundInput
): Promise<StartInboundResult> | StartInboundResult => {
  assertMethod(context, METHOD.INBOUND)
  assertStrings({ to: input.to })

  const phone = parsePhone(input.to)
  const purpose = purposeOf(input.purpose)
  const ref = refOf(input.ref)
  const text = inboundTextOf(input.text)
  const { network } = clientMacs(context, input.client)

  if (phone === null) return refused(BLOCK_REASON.INVALID_NUMBER)

  return context.db.write(() => open(withOverrides(context), { phone, network, purpose, ref, text }))
}

const notYet = (reason: InboundNotYet['reason']): InboundNotYet => ({ verified: false, reason })

/** Why the number is not proven, or `null` once its message is here. */
const missingIn = (row: Row | undefined, now: number): InboundNotYet['reason'] | null => {
  const isOver = (numberOrNullIn(row, COLUMN.VERIFIED_AT) ?? numberOrNullIn(row, COLUMN.CANCELLED_AT)) !== null

  if (row === undefined || isOver) return INBOUND_REASON.INACTIVE

  // The number is erased after the end, which a clock that was set back would not know.
  if (numberIn(row, COLUMN.EXPIRES) <= now || row[COLUMN.PHONE_BOX] === null) return INBOUND_REASON.EXPIRED

  const arrival = textOrNullIn(row, COLUMN.ARRIVAL)

  if (arrival === ARRIVAL.MATCHED) return null

  if (arrival === ARRIVAL.OTHER_NUMBER || arrival === ARRIVAL.HIDDEN_NUMBER) return arrival

  return INBOUND_REASON.WAITING
}

export const checkInbound = (
  context: Context,
  input: CancelInput
): CheckInboundResult | Promise<CheckInboundResult> => {
  assertMethod(context, METHOD.INBOUND)

  const { db, keys } = context
  const params = toChallenge(context, input)

  // A page asks every few seconds, so the lock is only taken once there is something to spend.
  const missing = db.read(() => missingIn(db.get(SELECT_CHALLENGE, params), context.now()))

  if (missing !== null) return notYet(missing)

  return db.write(() => {
    const now = context.now()
    const row = db.get(SELECT_CHALLENGE, params)
    const reason = missingIn(row, now)

    if (row === undefined || reason !== null) return notYet(reason ?? INBOUND_REASON.INACTIVE)

    const rowId = textIn(row, COLUMN.ROW_ID)
    const ref = textOrNullIn(row, COLUMN.REF)
    const to = keys.open(rowId, bytesIn(row, COLUMN.PHONE_BOX))

    db.run(MARK_VERIFIED, { rowId, now })

    return { verified: true, to, purpose: params.purpose, ...(ref !== null && { ref }) }
  })
}

const arrivalOf = (from: string | null, phone: string): string => {
  if (from === null) return ARRIVAL.HIDDEN_NUMBER

  return isSamePhone(from, phone) ? ARRIVAL.MATCHED : ARRIVAL.OTHER_NUMBER
}

/** Meta has signed who wrote it, so the text that was asked for proves the number it came from. */
export const applyInboundMessage = ({ db, keys }: Context, { from, text }: TextMessage, now: number): void => {
  const row = db.get(SELECT_AWAITED, { text: keys.mac(DIGEST.INBOUND, text), now })

  if (row === undefined) return

  const rowId = textIn(row, COLUMN.ROW_ID)
  const phone = keys.open(rowId, bytesIn(row, COLUMN.PHONE_BOX))

  db.run(NOTE_ARRIVAL, { rowId, arrival: arrivalOf(from, phone) })
}

export const inboundIn = ({ db }: Context, { from, to }: Range): InboundCounts => {
  const row = db.get(COUNT, { from, to })

  return {
    started: totalIn(row, COLUMN.STARTED),
    verified: totalIn(row, COLUMN.VERIFIED),
    otherNumber: totalIn(row, COLUMN.OTHER_NUMBER),
    hiddenNumber: totalIn(row, COLUMN.HIDDEN_NUMBER)
  }
}
