import { assertText } from './assert.ts'

const PLUS = '+'
export const EXAMPLE_PHONE = '+905321234567'
export const E164 = /^\+[1-9]\d{6,14}$/

/**
 * The 1 that Mexico once dialled before mobile numbers, and WhatsApp still writes. The ten digits after it are nobody
 * else's. Brazil and Argentina have such digits too, but there the number without one can be another person's.
 */
const OLD_MEXICAN_PREFIX = /(?<=^\+52)1(?=\d{10}$)/

/** Also the other dashes and the invisible direction marks that come with a number copied from a contact list. */
const SEPARATORS = /[\s().\p{Pd}\p{Cf}]/gu

/** How a number begins when it is dialled from most countries. */
const DIALLED_ABROAD = /^00(?=[1-9])/

/**
 * Countries where a number is dialled at home with a zero that it does not have abroad, although many people write both.
 * Left out are those whose numbers do begin with a zero, such as Italy. A second zero is no such slip.
 */
const HOME_ZERO = new RegExp(
  String.raw`^\+(${[
    '20|27|31|32|33|40|41|43|44|46|49|60|61|62|63|64|66|81|82|84|86|90|91|92|93|94|95|98',
    '212|213|233|234|251|254|255|256|353|355|358|359|380|381|385|386|387|389|421',
    '880|886|961|962|963|964|966|967|971|972|977|994|995|996'
  ].join('|')})0(?=[1-9])`
)

/** A number may come without its plus sign where the caller has promised a full one. */
export const withPlus = (phone: string): string => (phone.startsWith(PLUS) ? phone : `${PLUS}${phone}`)

/** `+905321234567` for `+90 (532) 123-45-67` or `0090 0532 …`; `null` when it is not a full international number. */
export const parsePhone = (value: string): string | null => {
  const phone = value.replaceAll(SEPARATORS, '').replace(DIALLED_ABROAD, PLUS).replace(HOME_ZERO, `${PLUS}$1`)

  return E164.test(phone) ? phone : null
}

export const withoutOldPrefix = (phone: string): string => phone.replace(OLD_MEXICAN_PREFIX, '')

/** Whether two full numbers, each with its `+`, are the same one. Mexico's have two spellings. */
export const isSamePhone = (one: string, other: string): boolean => withoutOldPrefix(one) === withoutOldPrefix(other)

/** What `parsePhone` finds, where a wrong number is a mistake of the code, not of a visitor. */
export const fullPhoneOf = (value: string | undefined, name: string): string => {
  assertText({ [name]: value })

  const phone = parsePhone(value ?? '')

  if (phone === null) throw new TypeError(`\`${name}\` must be a full international phone number`)

  return phone
}

export const hasCallingCode = (phone: string, allowed: readonly string[] | undefined): boolean =>
  allowed?.some(code => phone.startsWith(code)) ?? true
