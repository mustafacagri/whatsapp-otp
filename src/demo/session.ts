import { MARK, type Mark } from '../panel/layout/html.ts'
import {
  BLOCK_REASON,
  CHECK_REASON,
  DELIVERY_STATE,
  DISPATCH_KIND,
  DISPATCH_STATUS,
  type ValueOf
} from '../shared/constants.ts'
import { SECONDS_PER_MINUTE } from '../shared/time.ts'
import type { WhatsAppOtp } from '../types.ts'
import type { DemoLanguage, TranslateDemo } from './texts.ts'

/** What a visitor can do on the demo site. */
export const ACTION = { ...DISPATCH_KIND, CHECK: 'check', CHANGE: 'change', RESET: 'reset' } as const
export const FIELD = { ACTION: 'action', PHONE: 'phone', CODE: 'code' } as const
export const SCREEN = { PHONE: 'phone', CODE: 'code', DONE: 'done' } as const
const CLIENT = 'demo-visitor'
const REF = 'you'
const IN_SECONDS: Intl.NumberFormatOptions = { style: 'unit', unit: 'second', unitDisplay: 'long' }
const IN_MINUTES: Intl.NumberFormatOptions = { ...IN_SECONDS, unit: 'minute' }
export const NEW_SESSION: DemoSession = { screen: SCREEN.PHONE, token: '', phone: '', note: null, call: null }

interface Note {
  tone: Mark['tone']
  text: string
}

/** Where the one visitor of the demo is. Your site keeps the `token` in the visitor's own session. */
export interface DemoSession {
  screen: ValueOf<typeof SCREEN>
  token: string
  phone: string
  note: Note | null
  /** The last call to the package and what it answered, for whoever reads along. */
  call: { code: string; answer: object } | null
}

interface Step {
  otp: WhatsAppOtp
  t: TranslateDemo
  language: DemoLanguage
  session: DemoSession
  form: URLSearchParams
}

/** "1 minute" or "45 seconds", in the visitor's language. */
const waitOf = (language: DemoLanguage, seconds: number): string => {
  const inMinutes = seconds >= SECONDS_PER_MINUTE
  const value = inMinutes ? Math.ceil(seconds / SECONDS_PER_MINUTE) : seconds

  return value.toLocaleString(language, inMinutes ? IN_MINUTES : IN_SECONDS)
}

const failure = (text: string): Note => ({ tone: MARK.BAD.tone, text })

const waitNote = (t: TranslateDemo, language: DemoLanguage, seconds: number): Note =>
  failure(t('code.wait', { time: waitOf(language, seconds) }))

const ended = (t: TranslateDemo, session: DemoSession): DemoSession => ({
  ...session,
  screen: SCREEN.PHONE,
  note: failure(t('code.ended'))
})

const start = async ({ otp, t, language, form }: Step): Promise<DemoSession> => {
  const phone = form.get(FIELD.PHONE)?.trim() ?? ''

  if (phone === '') return { ...NEW_SESSION, note: failure(t('phone.invalid')) }

  const answer = await otp.start({ to: phone, client: CLIENT, ref: REF })
  const session = { ...NEW_SESSION, phone, call: { code: `await otp.start({ to: '${phone}', client, ref })`, answer } }

  if (answer.canEnterCode) return { ...session, screen: SCREEN.CODE, token: answer.token }

  if (answer.status === DISPATCH_STATUS.LIMITED)
    return { ...session, note: waitNote(t, language, answer.retryAfterSeconds) }

  const isInvalid = answer.status === DISPATCH_STATUS.BLOCKED && answer.reason === BLOCK_REASON.INVALID_NUMBER

  return { ...session, note: failure(isInvalid ? t('phone.invalid') : t('phone.refused')) }
}

const check = async ({ otp, t, session, form }: Step): Promise<DemoSession> => {
  const { token } = session
  const code = form.get(FIELD.CODE) ?? ''
  const answer = await otp.check({ token, code })
  const next = { ...session, call: { code: `await otp.check({ token, code: '${code}' })`, answer } }

  if (answer.verified) return { ...next, screen: SCREEN.DONE, phone: answer.to, note: null }

  if (answer.reason === CHECK_REASON.WRONG_CODE)
    return { ...next, note: failure(t('code.wrong', { count: answer.attemptsLeft })) }

  return ended(t, next)
}

const resend = async ({ otp, t, language, session }: Step): Promise<DemoSession> => {
  const answer = await otp.resend({ token: session.token, client: CLIENT })
  const next = { ...session, call: { code: 'await otp.resend({ token, client })', answer } }

  if (!answer.canEnterCode) return ended(t, next)

  if (answer.status === DISPATCH_STATUS.LIMITED)
    return { ...next, note: waitNote(t, language, answer.retryAfterSeconds) }

  if (answer.status === DISPATCH_STATUS.TOO_LATE) return { ...next, note: failure(t('code.tooLate')) }

  if (answer.status === DISPATCH_STATUS.BLOCKED || answer.status === DISPATCH_STATUS.REJECTED)
    return { ...next, note: failure(t('phone.refused')) }

  return { ...next, note: { tone: MARK.GOOD.tone, text: t('code.again') } }
}

/** Ends the code of the old number, so that only the new one can be proven. */
const change = async ({ otp, session }: Step): Promise<DemoSession> => {
  const answer = await otp.cancel({ token: session.token })

  return { ...NEW_SESSION, phone: session.phone, call: { code: 'await otp.cancel({ token })', answer } }
}

const STEPS = new Map<string | null, (step: Step) => Promise<DemoSession>>([
  [ACTION.START, start],
  [ACTION.CHECK, check],
  [ACTION.RESEND, resend],
  [ACTION.CHANGE, change]
])

/** Anything else starts over. */
export const nextSession = (step: Step): Promise<DemoSession> =>
  STEPS.get(step.form.get(FIELD.ACTION))?.(step) ?? Promise.resolve(NEW_SESSION)

/** Tells the visitor when the message could not be delivered, so that nobody waits for it. */
export const withDelivery = async (otp: WhatsAppOtp, t: TranslateDemo, session: DemoSession): Promise<DemoSession> => {
  if (session.screen !== SCREEN.CODE || session.note?.tone === MARK.BAD.tone) return session

  // A message that was just "sent again" may have failed too.
  const status = await otp.status({ token: session.token })

  return status?.delivery === DELIVERY_STATE.FAILED ? { ...session, note: failure(t('code.undelivered')) } : session
}
