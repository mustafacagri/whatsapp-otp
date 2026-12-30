import { randomInt } from 'node:crypto'
import { parseTexts, type TextMessage } from '../meta/webhook.ts'
import { snapshotOf, type Fields } from '../options/input.ts'
import { INBOUND_NUMBER } from '../options/settings.ts'
import { assertDistinct, assertText, assertValid } from '../shared/assert.ts'
import { fullPhoneOf } from '../shared/phone.ts'

/** Without vowels, so no code is a word, and without the characters people mistake for others. */
const ALPHABET = 'BCDFGHJKMNPQRSTVWXYZ23456789'
const CODE_LENGTH = 8
const CODE_PLACE = '{code}'
const CHAT_ADDRESS = 'https://wa.me/'
const CHAT_TEXT = '?text='
const FIELDS: Fields<InboundRequestInput> = { inboundNumber: true, text: true }
const GAPS = /\s+/g
const ONE_SPACE = ' '

/** Anybody can write to the number, so a longer message is not looked at. */
const MAX_TEXT_LENGTH = 500

export interface InboundRequestInput {
  /** The WhatsApp number that visitors write to, with its country code. */
  inboundNumber: string
  /**
   * The message, with `{code}` where the code goes. Say in the visitor's language which site it is for and what it
   * confirms, such as `Sign in to Acme: {code}`. The visitor has to send exactly this, so nobody can be talked into
   * confirming something else.
   */
  text: string
}

/** What a visitor is asked to send. */
export interface InboundRequest {
  /** Not a secret, and no proof: only the whole message from the visitor's own WhatsApp is one. */
  code: string
  /** The whole message, with single spaces. */
  text: string
  /** Opens WhatsApp with the message written; on a computer, show it as a QR code too. */
  link: string
}

/** So that a space at the end or a line break makes no other message. */
const canonical = (text: string): string => text.normalize().replaceAll(GAPS, ONE_SPACE).trim()

const newCode = (): string =>
  Array.from({ length: CODE_LENGTH }, () => ALPHABET.charAt(randomInt(ALPHABET.length))).join('')

/** Refuses a text that no visitor could send back. */
export const inboundTextOf = (text: string): string => {
  assertText({ text })
  assertDistinct({ text })
  assertValid(text.includes(CODE_PLACE), `\`text\` must have ${CODE_PLACE} where the code goes`)
  assertValid(text.replaceAll(CODE_PLACE, '').trim() !== '', '`text` must say what the code is for')
  assertValid(text.length < MAX_TEXT_LENGTH / 2, `\`text\` must have fewer than ${MAX_TEXT_LENGTH / 2} characters`)

  return text
}

/** A new code, and the message that carries it. The link is not made with `URL`, which would write spaces as `+`. */
export const createInboundRequest = (input: InboundRequestInput): InboundRequest => {
  const { inboundNumber, text: wanted } = snapshotOf(input, FIELDS)
  const digits = fullPhoneOf(inboundNumber, INBOUND_NUMBER).slice(1)
  const code = newCode()
  const text = canonical(inboundTextOf(wanted).replaceAll(CODE_PLACE, () => code))

  return { code, text, link: [CHAT_ADDRESS, digits, CHAT_TEXT, encodeURIComponent(text)].join('') }
}

/**
 * What people wrote to your numbers, for a body whose signature was checked. A message that was sent as it was asked for
 * has the same `text` as its `InboundRequest`.
 */
export const parseInboundMessages = (body: unknown): TextMessage[] =>
  parseTexts(body)
    .filter(({ text }) => text.length <= MAX_TEXT_LENGTH)
    .map(message => ({ ...message, text: canonical(message.text) }))
    .filter(({ text }) => text !== '')
