import { timingSafeEqual } from 'node:crypto'

export type Json = Record<string, unknown>

export const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The objects in `value` when it is an array; anything else has none. */
export const records = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isRecord) : [])

export const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** What a text holds as JSON, or `null` when it is not JSON. */
export const parsedJson = (source: string): unknown => {
  try {
    return JSON.parse(source)
  } catch {
    return null
  }
}

/** Meta's error codes are numbers in some payloads and strings in others. */
export const codeOf = (value: unknown): string | undefined => (typeof value === 'number' ? String(value) : text(value))

/** What the machine says about why a request failed, such as `ENOTFOUND`. */
export const causeCodeOf = (error: Error): string | undefined =>
  isRecord(error.cause) ? text(error.cause.code) : undefined

export const sameBytes = (left: Uint8Array | null, right: Uint8Array | null): boolean => {
  if (left === null || right === null) return left === right

  return left.length === right.length && timingSafeEqual(left, right)
}

/** Compares secrets in a time that does not tell how much of them matches. */
export const sameText = (left: string, right: string): boolean => sameBytes(Buffer.from(left), Buffer.from(right))
