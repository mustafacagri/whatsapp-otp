import { randomUUID } from 'node:crypto'
import type { SendResult } from '../meta/sender.ts'
import { APP_THROTTLED, MESSAGE_TYPE, NOT_REQUESTED, PAUSED_TEMPLATE, UNDELIVERABLE } from '../meta/vocabulary.ts'
import { signedRequest } from '../meta/webhook.ts'
import type { Delivery } from '../options/settings.ts'
import { DISPATCH_STATUS, HTTP_STATUS, RECEIPT_STATUS, type ValueOf } from '../shared/constants.ts'
import { SECOND_MS } from '../shared/time.ts'
import { codeFrom } from '../storage/keys.ts'
import type { WhatsAppOtp } from '../types.ts'

export const SENDER = 'demo-sender'
export const WEBHOOK = { appSecret: randomUUID(), verifyToken: randomUUID(), wabaId: '0' }

/** The end of a number that is not on WhatsApp. */
export const WITHOUT_WHATSAPP = '00'

/** Never contacted: the request is handed to the package directly. */
const ORIGIN = 'https://demo.invalid'

/** Shown in place of Meta's code when Meta gave no answer. */
const NO_ANSWER = 'demo_no_answer'

/** How Meta treats the next message, when it is not simply delivered. */
export const MOOD = { REFUSING: 'refusing', SILENT: 'keeping_quiet', PAUSED: 'pausing' } as const

export type Mood = ValueOf<typeof MOOD>

/** A code of the right shape that is not `code`. */
export const wrongCode = (code: string): string => codeFrom(Number(code) + 1)

/** Meta gives the time in whole seconds. */
export const secondsOf = (at: number): string => String(Math.floor(at / SECOND_MS))

/** What became of a message, as Meta's webhook tells it. */
export const statusNews = (id: string, status: string, at: number, details: object = {}) => ({
  statuses: [{ id, status, timestamp: secondsOf(at), ...details }]
})

/** The receiver of a message pressed "I didn't request a code". */
export const reportNews = (id: string, at: number) => ({
  messages: [
    { type: MESSAGE_TYPE.BUTTON, button: { payload: NOT_REQUESTED }, context: { id }, timestamp: secondsOf(at) }
  ]
})

/**
 * Stands in for Meta: takes messages and reports on them through the real webhook, signature included, so the package
 * under it runs exactly as it does in production.
 */
export class DemoMeta {
  readonly #now: () => number
  /** The site whose webhook hears of every message. It is made after its Meta. */
  site: WhatsAppOtp | null = null
  mood: Mood | null = null
  /** The last message, as its receiver sees it. */
  lastMessage: { id: string; code: string } | null = null

  constructor(now: () => number) {
    this.#now = now
  }

  readonly deliver = async ({ to, code, callbackData }: Delivery): Promise<SendResult> => {
    const { mood } = this

    if (mood === MOOD.REFUSING) return { status: DISPATCH_STATUS.REJECTED, code: APP_THROTTLED, retryable: true }

    if (mood === MOOD.PAUSED) return { status: DISPATCH_STATUS.REJECTED, code: PAUSED_TEMPLATE, retryable: false }

    if (mood === MOOD.SILENT) return { status: DISPATCH_STATUS.UNKNOWN, code: NO_ANSWER }

    const id = randomUUID()

    if (to.endsWith(WITHOUT_WHATSAPP)) {
      this.lastMessage = null

      await this.#report(id, RECEIPT_STATUS.FAILED, {
        biz_opaque_callback_data: callbackData,
        errors: [{ code: UNDELIVERABLE }]
      })
    } else {
      this.lastMessage = { id, code }
      await this.#report(id, RECEIPT_STATUS.DELIVERED, { biz_opaque_callback_data: callbackData })
    }

    return { status: DISPATCH_STATUS.ACCEPTED, messageId: id }
  }

  /** The receiver opened the last message. */
  async read(): Promise<void> {
    if (this.lastMessage !== null) await this.#report(this.lastMessage.id, RECEIPT_STATUS.READ)
  }

  /** The receiver pressed "I didn't request a code". */
  async complain(): Promise<void> {
    if (this.lastMessage !== null) await this.#post(reportNews(this.lastMessage.id, this.#now()))
  }

  #report(id: string, status: string, details?: object): Promise<void> {
    return this.#post(statusNews(id, status, this.#now(), details))
  }

  async #post(value: object): Promise<void> {
    const { site } = this

    if (!site?.webhookPath) return

    const url = new URL(site.webhookPath, ORIGIN)
    const { status } = await site.handler(signedRequest(url, WEBHOOK.appSecret, SENDER, value))

    if (status !== HTTP_STATUS.OK) throw new Error(`The demo's own webhook answered ${status}`)
  }
}
