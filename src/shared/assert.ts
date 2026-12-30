import { isRecord, type Json } from './guards.ts'

export const NUL = '\0'

type Named = Readonly<Json>

export const assertValid = (valid: boolean, message: string): void => {
  if (!valid) throw new TypeError(message)
}

/** Checks each value by one rule. The keys are the names people see. */
const assertEach = <Value>(
  values: Readonly<Record<string, Value>>,
  isValid: (value: Value) => boolean,
  complaint: string
): void => {
  for (const [name, value] of Object.entries(values)) assertValid(isValid(value), `\`${name}\` ${complaint}`)
}

/**
 * An object literal, also one from another realm: what stands above it is nothing, or the top of all objects. Anything
 * else could hold fields of its own up there, a `Map` has entries instead, and a promise is one that nobody awaited.
 */
const isPlain = (value: unknown): boolean => {
  if (!isRecord(value)) return false

  const parent: unknown = Object.getPrototypeOf(value)

  if (parent === null) return true

  if (Object.getPrototypeOf(parent) !== null) return false

  // The `Object` function descends from the top object it makes. No dictionary or class can say so of itself.
  const { constructor } = parent as object

  if (typeof constructor !== 'function' || constructor.prototype !== parent) return false

  return Object.getPrototypeOf(Object.getPrototypeOf(constructor)) === parent
}

/** Plain JavaScript can read a field of anything, finds none, and would go on with the defaults. */
export const assertObjects = (values: Named): void =>
  assertEach(values, isPlain, 'must be a plain object with named fields')

/** Refuses a misspelled name, whose value would be ignored. A hidden field counts, since reading by name finds it. */
export const assertNames = (value: object, known: Named, within = ''): void => {
  for (const name of Object.getOwnPropertyNames(value))
    assertValid(Object.hasOwn(known, name), `There is no option named \`${within}${name}\``)
}

/** An empty text is one too. */
export const assertStrings = (values: Named): void =>
  assertEach(values, value => typeof value === 'string', 'must be a text')

/** Every value must be a text that is not empty. */
export const assertText = (values: Named): void => {
  assertEach(values, value => value !== undefined && value !== null && value !== '', 'is required')
  assertStrings(values)
}

/**
 * Every broken character is written as the same one, so two people's values would become one. A NUL ends a text early
 * for SQLite.
 */
export const assertDistinct = (values: Readonly<Record<string, string>>): void =>
  assertEach(values, value => value.isWellFormed() && !value.includes(NUL), 'has a broken or NUL character')

export const assertPositive = (values: Readonly<Record<string, number>>): void =>
  assertEach(values, value => Number.isSafeInteger(value) && value > 0, 'must be a positive whole number')

export const assertBetween = (values: Readonly<Record<string, number>>, min: number, max: number): void =>
  assertEach(
    values,
    value => Number.isSafeInteger(value) && value >= min && value <= max,
    `must be a whole number from ${min} to ${max}`
  )

/** What may be left out, but has to be callable when it is there. */
export const assertFunctions = (values: Named): void =>
  assertEach(values, value => value === undefined || typeof value === 'function', 'must be a function')
