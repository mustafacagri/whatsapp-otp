import {
  BUTTON_TYPE,
  COMPONENT,
  OTP_TYPE,
  OTP_TYPE_PARAMETER,
  TEMPLATE_CATEGORY,
  TEMPLATE_STATUS
} from '../meta/vocabulary.ts'
import { LIFETIME_MINUTES, LIFETIME_MS } from '../options/policy.ts'
import { records, text, type Json } from '../shared/guards.ts'
import { SECOND_MS } from '../shared/time.ts'
import { failed, ok, skipped, UNKNOWN, waiting, type Check } from './check.ts'

/** Meta stops trying to deliver a message after this time. Left unset it would try for longer than any code lives. */
const MESSAGE_TTL_SECONDS = LIFETIME_MS / SECOND_MS

/** No expiry line: a resent code keeps its first deadline, so "expires in 5 minutes" would be wrong. */
export const templateBody = (name: string, language: string): Json => ({
  name,
  language,
  category: TEMPLATE_CATEGORY,
  message_send_ttl_seconds: MESSAGE_TTL_SECONDS,
  components: [
    { type: COMPONENT.BODY, add_security_recommendation: true },
    { type: COMPONENT.BUTTONS, buttons: [{ type: BUTTON_TYPE, otp_type: OTP_TYPE }] }
  ]
})

/** Meta is given an OTP button and hands back a link; the kind is then a parameter of its address. */
const otpTypeOf = (button: Json): string | undefined =>
  text(button.otp_type) ?? text(URL.parse(text(button.url) ?? '')?.searchParams.get(OTP_TYPE_PARAMETER))

const buttonOf = (entry: Json): Json | undefined =>
  records(entry.components).flatMap(({ buttons }) => records(buttons))[0]

export const templateLabel = (name: string, language: string): string => `template ${name} (${language})`

/** What is wrong with the translation's kind, or `null`. */
const mismatchOf = (entry: Json, hasButton: boolean, otpType: string | undefined): string | null => {
  if (entry.category !== TEMPLATE_CATEGORY) return 'is not an authentication template'

  if (!hasButton) return 'has no copy-code button'

  if (otpType !== undefined && otpType !== OTP_TYPE) return `has a ${otpType} button, not a copy-code one`

  return null
}

export const checkStatus = (name: string, status: string): Check => {
  switch (status) {
    case TEMPLATE_STATUS.APPROVED: {
      return ok(`${name} is approved`)
    }

    case TEMPLATE_STATUS.PENDING: {
      return waiting(`${name} waits for Meta's review`)
    }

    default: {
      return failed(`${name} is ${status.toLowerCase()}`)
    }
  }
}

/** Whether a message may still arrive when its code is no longer good. */
const outlivesCode = ({ message_send_ttl_seconds: ttl }: Json): boolean =>
  !(typeof ttl === 'number' && ttl > 0 && ttl <= MESSAGE_TTL_SECONDS)

/** What may go wrong with an approved translation, though nothing says that it will. */
const doubtsAbout = (entry: Json, otpType: string | undefined): string[] => {
  const doubts: string[] = []

  if (otpType === undefined) doubts.push('Meta did not say what its button does')

  if (outlivesCode(entry))
    doubts.push(
      `it may deliver codes that have expired; set its message validity period to ${LIFETIME_MINUTES} minutes in WhatsApp Manager`
    )

  return doubts
}

/** Whether a stored translation can carry our codes. */
export const checkTemplate = (entry: Json): Check => {
  const name = templateLabel(text(entry.name) ?? '', text(entry.language) ?? '')
  const button = buttonOf(entry)
  const otpType = otpTypeOf(button ?? {})
  const mismatch = mismatchOf(entry, button !== undefined, otpType)
  const status = text(entry.status) ?? UNKNOWN

  if (mismatch !== null) return failed(`${name} ${mismatch}`)

  if (status !== TEMPLATE_STATUS.APPROVED) return checkStatus(name, status)

  const doubts = doubtsAbout(entry, otpType)

  return doubts.length === 0 ? checkStatus(name, status) : skipped(`${name} is approved, but ${doubts.join('; ')}`)
}
