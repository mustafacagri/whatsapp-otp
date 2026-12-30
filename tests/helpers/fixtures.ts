import { LAST_DIGITS } from '../../src/options/policy.ts'
import { KEY_BYTES } from '../../src/storage/keys.ts'

/** What the tests and the processes they start agree on. */
export const SECRET = 'ab'.repeat(KEY_BYTES)
export const OTHER_SECRET = 'cd'.repeat(KEY_BYTES)
export const SHARED_LIMIT = 30
export const MODE = { FLOOD: 'flood', CRASH: 'crash', OPEN: 'open' } as const
export const KILL_SIGNAL = 'SIGKILL'
export const COUNTRY_CODE = '+90'
export const PHONE = '+905321234567'
export const NATIONAL_PHONE = PHONE.slice(COUNTRY_CODE.length)
export const PHONE_LAST4 = PHONE.slice(-LAST_DIGITS)
export const CUSTOMER = 'customer-42'
export const OTHER_CUSTOMER = 'somebody-else'

/** For a request where it does not matter who asks. */
export const ANYBODY = { client: null }
export const SIGNUP = 'signup'
export const REQUEST_ID = 'request-1'

/** A request with an id, which may be repeated. */
export const REQUEST = { ...ANYBODY, to: PHONE, requestId: REQUEST_ID }
export const BERLIN = 'Europe/Berlin'
export const LAST_YEAR = { from: '2025-01-01', to: '2025-12-31' }
export const LANGUAGE = 'tr'
export const OTHER_LANGUAGE = 'en_US'
export const CODE = '123456'
export const CLIENT_ADDRESS = '203.0.113.9'
export const PHONE_NUMBER_ID = '100'
export const OTHER_SENDER = '999'
export const ACCESS_TOKEN = 'access-token-of-the-tests'
export const TEMPLATE_NAME = 'login_code'

/** What a sender of the tests is asked to send. */
export const MESSAGE = { to: PHONE, code: CODE, template: TEMPLATE_NAME, language: LANGUAGE }
export const SENDER_OPTIONS = { phoneNumberId: PHONE_NUMBER_ID, accessToken: ACCESS_TOKEN }

/** What every live package in the tests is set up with. */
export const ACCOUNT_OPTIONS = {
  ...SENDER_OPTIONS,
  template: { name: TEMPLATE_NAME, language: LANGUAGE },
  onProblem: () => {}
}

/** A number abroad. */
export const GERMAN_CODE = '+49'
export const FOREIGN_PHONE = `${GERMAN_CODE}15112345678`

/** Another number for each index, inside a block of three digits. */
export const phoneAt = (index: number, block = '000'): string =>
  `${COUNTRY_CODE}532${block}${String(index).padStart(LAST_DIGITS, '0')}`

/** Somebody else than `PHONE`. */
export const OTHER_PHONE = phoneAt(0)

export const messageId = (suffix: number | string): string => `wamid.${suffix}`

/** Messages that no answer to a send has named. */
export const UNSEEN_MESSAGE = messageId('unseen')
export const ANY_MESSAGE = messageId('any')
