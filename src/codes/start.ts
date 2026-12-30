import { withOverrides } from '../options/overrides.ts'
import { LAST_DIGITS, LIFETIME_MS, MIN_RESEND_LIFE_MS } from '../options/policy.ts'
import { assertMethod, purposeOf, refOf, type Context, type CurrentContext } from '../options/settings.ts'
import { languageOf, templateOf } from '../options/template.ts'
import { assertStrings } from '../shared/assert.ts'
import { BLOCK_REASON, DISPATCH_KIND, DISPATCH_STATUS, LOG_PREFIX, METHOD } from '../shared/constants.ts'
import { sameBytes } from '../shared/guards.ts'
import { hasCallingCode, parsePhone } from '../shared/phone.ts'
import { DIGEST } from '../storage/keys.ts'
import type { StoredVerification } from '../storage/stored.ts'
import type {
  DispatchBlocked,
  DispatchResult,
  DispatchTooLate,
  ResendInput,
  ResendResult,
  StartInput
} from '../types.ts'
import {
  blocked,
  callerOf,
  dispatch,
  hasExpired,
  heldBack,
  inactive,
  newId,
  replayed,
  reserve,
  type Caller,
  type Reservation,
  type Reserved,
  type Unheld
} from './dispatch.ts'
import { countPrevented } from './prevented.ts'
import { challengeOf, hasEarlierCode, isUsable, toChallenge } from './verification.ts'

const INSERT_VERIFICATION = `
  INSERT INTO verification
    (row_id, token_mac, phone_mac, phone_box, last4, purpose, ref, template, language, chosen_language, created, expires)
  VALUES
    ($rowId, $token, $phone, $phoneBox, $last4, $purpose, $ref, $template, $language, $chosenLanguage, $now, $expiresAt)`

/** Only a reservation has it; a finished answer does not. */
const RESERVATION_KEY = 'reserved'

/** A finished answer, or a send that is reserved and still to be made. */
type Step = DispatchResult | DispatchTooLate | Reservation

interface Subject {
  phone: string
  phoneMac: Buffer
  purpose: string
  ref: string | null
  /** `null` when the application leaves it to the settings. */
  chosenLanguage: string | null
}

/** What the settings keep out, whoever asks. Counted, so that somebody can see it. */
const refusedBySettings = (context: Context, phone: string): DispatchBlocked | null => {
  const { isPaused, allowedCallingCodes } = context.settings

  if (!isPaused && hasCallingCode(phone, allowedCallingCodes)) return null

  const reason = isPaused ? BLOCK_REASON.PAUSED : BLOCK_REASON.CALLING_CODE

  countPrevented(context, reason, context.now())

  return blocked(reason)
}

const insertVerification = ({ db, keys, settings }: Context, subject: Subject, now: number): Unheld => {
  const { phone, phoneMac, purpose, ref, chosenLanguage } = subject
  const rowId = newId()
  const expiresAt = now + LIFETIME_MS
  const { name: template, language: usualLanguage } = templateOf(settings.template)
  const language = chosenLanguage ?? usualLanguage

  db.run(INSERT_VERIFICATION, {
    rowId,
    token: keys.mac(DIGEST.TOKEN, keys.token(rowId)),
    phone: phoneMac,
    phoneBox: keys.seal(rowId, phone),
    last4: phone.slice(-LAST_DIGITS),
    purpose,
    ref,
    template,
    language,
    chosenLanguage,
    now,
    expiresAt
  })

  return {
    kind: DISPATCH_KIND.START,
    rowId,
    phone,
    phoneMac,
    template,
    language,
    expiresAt
  }
}

const reserveStart = (context: CurrentContext, subject: Subject, caller: Caller): DispatchResult | Reservation => {
  const earlier = replayed(
    context,
    caller,
    ({ phoneMac, purpose, ref, chosenLanguage }) =>
      sameBytes(phoneMac, subject.phoneMac) &&
      purpose === subject.purpose &&
      ref === subject.ref &&
      chosenLanguage === subject.chosenLanguage
  )

  if (earlier !== null) return earlier

  const refused = refusedBySettings(context, subject.phone)

  if (refused !== null) return refused

  const now = context.now()
  const held = heldBack(context, { phoneMac: subject.phoneMac, network: caller.network, now })

  return held ?? reserve(context, insertVerification(context, subject, now), caller, now)
}

const reserveResend = (context: CurrentContext, stored: StoredVerification | undefined, caller: Caller): Step => {
  const earlier = replayed(context, caller, ({ rowId }) => rowId === stored?.rowId)

  if (earlier !== null) return earlier

  const now = context.now()

  // The number is kept only while a code is open, so its absence means the code has ended.
  if (!stored?.phoneBox || stored.expiresAt <= now) return inactive()

  const { rowId, phoneMac, phoneBox, template, language, expiresAt } = stored

  if (expiresAt - now < MIN_RESEND_LIFE_MS) return { canEnterCode: false, status: DISPATCH_STATUS.TOO_LATE }

  const phone = context.keys.open(rowId, phoneBox)
  const refused = refusedBySettings(context, phone)

  if (refused !== null) return refused

  const held = heldBack(context, { phoneMac, network: caller.network, now })

  if (held !== null) return held

  return reserve(
    context,
    {
      kind: DISPATCH_KIND.RESEND,
      rowId,
      phone,
      phoneMac,
      template,
      language,
      expiresAt
    },
    caller,
    now
  )
}

/** A refused or limited resend takes nothing away: the code of an earlier message still works. */
const withEarlierCode = (result: DispatchResult | DispatchTooLate, mayEnterCode: () => boolean): ResendResult =>
  result.canEnterCode || result.status === DISPATCH_STATUS.INACTIVE
    ? result
    : { ...result, canEnterCode: mayEnterCode() }

export const start = async (context: Context, input: StartInput): Promise<DispatchResult> => {
  const { keys } = context

  assertMethod(context, METHOD.OUTBOUND)

  // A visitor can leave the field empty; that is no mistake of the code.
  assertStrings({ to: input.to })

  const phone = parsePhone(input.to)
  const purpose = purposeOf(input.purpose)
  const ref = refOf(input.ref)
  const chosenLanguage = input.language === undefined ? null : languageOf(input.language)
  const caller = callerOf(context, DISPATCH_KIND.START, input)

  if (phone === null) return blocked(BLOCK_REASON.INVALID_NUMBER)

  const subject = { phone, phoneMac: keys.phoneMac(phone), purpose, ref, chosenLanguage }

  // Read under the lock: a limit or a stop somebody has just saved counts already.
  const step = await context.db.write(() => reserveStart(withOverrides(context), subject, caller))

  return RESERVATION_KEY in step ? dispatch(context, step) : step
}

/** Earlier sends may have been refused meanwhile, so it is looked up again. If that fails, the first look counts. */
const mayTypeEarlierCode = (context: Context, reserved: Reserved, wasUsable: boolean): boolean => {
  try {
    return hasEarlierCode(context, reserved.rowId, reserved.dispatchId)
  } catch (error) {
    console.error(LOG_PREFIX, 'An earlier message could not be looked up:', error)

    return wasUsable && !hasExpired(context, reserved)
  }
}

export const resend = async (context: Context, input: ResendInput): Promise<ResendResult> => {
  assertMethod(context, METHOD.OUTBOUND)

  const challenge = toChallenge(context, input)
  const caller = callerOf(context, DISPATCH_KIND.RESEND, input)

  // Looked at before the new send is stored, which could itself pass for a message that arrived.
  const { step, wasUsable } = await context.db.write(() => {
    const stored = challengeOf(context, challenge)
    const isWorking = stored !== undefined && isUsable(context, stored)

    return { wasUsable: isWorking, step: reserveResend(withOverrides(context), stored, caller) }
  })

  if (!(RESERVATION_KEY in step)) return withEarlierCode(step, () => wasUsable)

  const result = await dispatch(context, step)

  return withEarlierCode(result, () => mayTypeEarlierCode(context, step.reserved, wasUsable))
}
