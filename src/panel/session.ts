import { cookieFor, cookieIn } from '../http/cookies.ts'
import type { Context } from '../options/settings.ts'
import { ENCODING, type ValueOf } from '../shared/constants.ts'
import { sameText } from '../shared/guards.ts'
import { HOUR_MS, SECOND_MS } from '../shared/time.ts'
import { DIGEST } from '../storage/keys.ts'

const SESSION_COOKIE = 'session'

/** A working day. */
const SESSION_HOURS = 12
const SESSION_MS = SESSION_HOURS * HOUR_MS
const PART_GAP = '.'

const digest = ({ keys }: Context, name: ValueOf<typeof DIGEST>, value: string): string =>
  keys.mac(name, value).toString(ENCODING.BASE64URL)

/** Depends on the password, so changing that ends every session. */
const signatureOf = (context: Context, password: string, expiresAt: string): string =>
  digest(context, DIGEST.SESSION, [expiresAt, password].join(PART_GAP))

/** Compares digests, which have one length, so that the time taken tells nothing about the password. */
export const isPassword = (context: Context, password: string, given: string): boolean =>
  sameText(digest(context, DIGEST.SIGN_IN, given), digest(context, DIGEST.SIGN_IN, password))

/** Nothing is stored: the cookie says until when it counts, and its signature that we wrote it. */
export const isSignedIn = (context: Context, password: string, headers: Headers): boolean => {
  const [expiresAt = '', signature = '', ...rest] = cookieIn(headers, SESSION_COOKIE)?.split(PART_GAP) ?? []

  return (
    rest.length === 0 &&
    Number(expiresAt) > context.now() &&
    sameText(signature, signatureOf(context, password, expiresAt))
  )
}

export const sessionCookie = (context: Context, password: string, isSecure: boolean): string => {
  const expiresAt = String(context.now() + SESSION_MS)

  return cookieFor(context.settings.basePath, SESSION_COOKIE, {
    value: [expiresAt, signatureOf(context, password, expiresAt)].join(PART_GAP),
    maxAgeSeconds: SESSION_MS / SECOND_MS,
    isSecure
  })
}

export const endedSessionCookie = ({ settings }: Context): string =>
  cookieFor(settings.basePath, SESSION_COOKIE, { value: '', maxAgeSeconds: 0 })
