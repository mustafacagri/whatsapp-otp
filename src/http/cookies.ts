import { HEADER, PACKAGE_NAME } from '../shared/constants.ts'

const COOKIE_GAP = ';'
const VALUE_MARK = '='

interface Cookie {
  value: string
  /** 0 removes it. */
  maxAgeSeconds: number
  isSecure?: boolean
}

const fullName = (name: string): string => `${PACKAGE_NAME}-${name}`

export const cookieIn = (headers: Headers, name: string): string | undefined => {
  const start = `${fullName(name)}${VALUE_MARK}`
  const cookies = (headers.get(HEADER.COOKIE) ?? '').split(COOKIE_GAP).map(cookie => cookie.trim())

  return cookies.find(cookie => cookie.startsWith(start))?.slice(start.length)
}

/** Sent back to `path` and below, never to a script and never with a form that another site posts. */
export const cookieFor = (path: string, name: string, { value, maxAgeSeconds, isSecure = false }: Cookie): string =>
  `${fullName(name)}${VALUE_MARK}${value}; Path=${path}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${isSecure ? '; Secure' : ''}`
