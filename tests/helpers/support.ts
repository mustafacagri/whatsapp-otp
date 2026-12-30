import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, vi } from 'vitest'
import { reportNews, statusNews } from '../../src/demo/meta.ts'
import {
  PANEL_MESSAGES,
  type DeliveryState,
  type DispatchResult,
  type ListOptions,
  type Problem,
  type ResendResult,
  type Verification,
  type WhatsAppOtp,
  type WhatsAppOtpOptions
} from '../../src/index.ts'
import { createLive } from '../../src/instance/live.ts'
import {
  PAUSED_TEMPLATE,
  TEMPLATE_STATUS,
  TIMEOUT_ERROR,
  UNDELIVERABLE,
  WEBHOOK_FIELD
} from '../../src/meta/vocabulary.ts'
import { signatureOf } from '../../src/meta/webhook.ts'
import type { SettingName } from '../../src/options/overrides.ts'
import { ACTION, ACTION_FIELD, SEEN_AT_FIELD } from '../../src/panel/pages/settings.ts'
import { DEFAULT_LANGUAGE, panelTranslator } from '../../src/panel/translate.ts'
import { PARAMETER } from '../../src/panel/view.ts'
import {
  HEADER,
  HTTP_METHOD,
  HTTP_STATUS,
  PACKAGE_NAME,
  ROUTE,
  SAME_ORIGIN,
  SITE_NAME
} from '../../src/shared/constants.ts'
import { MINUTE_MS, SECOND_MS } from '../../src/shared/time.ts'
import { IN_MEMORY } from '../../src/storage/database.ts'
import { ACCOUNT_OPTIONS, ANYBODY, messageId, PHONE, PHONE_NUMBER_ID, SECRET, TEMPLATE_NAME } from './fixtures.ts'

export { secondsOf, wrongCode } from '../../src/demo/meta.ts'

export const { en, tr } = PANEL_MESSAGES
export const t = panelTranslator(DEFAULT_LANGUAGE)
export const ORIGIN = 'https://x.test'
export const SITE = `${ORIGIN}/${SITE_NAME}`

/** What a browser says when another site sends it. */
export const OTHER_SITE = 'cross-site'

/** Opens a panel with a password. */
export const PHRASE = 'correct horse battery'
export const WITH_PASSWORD = { panel: { password: PHRASE } }
export const OPEN_PANEL = { authorize: () => true }
export const WEBHOOK = { appSecret: 'app-secret', verifyToken: 'verify-token', wabaId: '102290129340398' }
export const NOON = Date.parse('2026-12-26T12:00:00Z')

/** Long enough for another send to the same number. */
export const WAIT_MS = 2 * MINUTE_MS

/** Codes Meta explains a refusal with. */
export const META_ERROR = {
  UNDELIVERABLE: Number(UNDELIVERABLE),
  PAYMENT: 131_042,
  TEMPLATE_PAUSED: Number(PAUSED_TEMPLATE),
  TOKEN: 190
} as const

/** A title of the panel's owner. */
export const OWN_TITLE = 'Codes'
export const CURRENCY = 'USD'
export const PRICE = { amount: 0.25, currency: CURRENCY }
export const BROKEN_TEXT = 'broken or NUL character'
export const NOT_A_FUNCTION = 'must be a function'

/** What a callback of the tests throws. */
export const BROKEN = 'broken'
export const REUSED = 'already used'
export const LOCKED = 'locked'
export const DATABASE_FILE = 'otp.sqlite'
export const LIVE_DAILY_LIMIT = 100

/** What an instance cannot do without. */
export const LIVE_OPTIONS = { ...ACCOUNT_OPTIONS, secret: SECRET, dailySendLimit: LIVE_DAILY_LIMIT }

/** SQLite's code while another process repairs the file. */
const BUSY_RECOVERY = 261

/** A period the tests ask for, in days. */
export const MONTH = 30

/** Lets the same number have its next message almost at once. */
export const QUICK_RESEND = { resendAfterSeconds: 1 }

/** Between the fields of an address, and as a page holds it. */
const AMPERSAND = '&'
const ESCAPED_AMPERSAND = '&amp;'

/** How a rival process keeps a database for itself. */
const LOCK = 'BEGIN IMMEDIATE'

/** What a test sets differently, for a package that sends codes. */
export type Changes = Partial<Extract<WhatsAppOtpOptions, { accessToken: string }>>

type Answer = () => Promise<Response> | Response

interface Sent {
  to: string
  code: string
  language: string
  callback: string
}

export interface SentBody {
  to: string
  template: { language: { code: string }; components: { parameters: { text: string }[] }[] }
  biz_opaque_callback_data: string
}

type Meta = ReturnType<typeof fakeMeta>

/** The JSON a request carried. */
export const bodyOf = <Body>(init: RequestInit | undefined): Body => {
  if (typeof init?.body !== 'string') throw new TypeError('The request has no text body')

  return JSON.parse(init.body) as Body
}

const sentIn = (init: RequestInit | undefined): Sent => {
  const { to, template, biz_opaque_callback_data: callback } = bodyOf<SentBody>(init)

  return { to, code: template.components[0]?.parameters[0]?.text ?? '', language: template.language.code, callback }
}

/** Meta, as the package sees it: `answers` holds what it says next, and accepts everything once it is empty. */
const fakeMeta = () => {
  const sent: Sent[] = []
  const answers: Answer[] = []

  const fetcher = vi.fn<typeof fetch>((_url, init) => {
    sent.push(sentIn(init))

    const id = messageId(sent.length)
    const answer = answers.shift() ?? (() => accepted(id))

    return Promise.resolve().then(answer)
  })

  return { sent, answers, fetcher }
}

export const statusOf = async (otp: WhatsAppOtp, request: Request): Promise<number> => {
  const { status } = await otp.handler(request)

  return status
}

export const textOf = async (otp: WhatsAppOtp, request: Request): Promise<string> => {
  const response = await otp.handler(request)

  return response.text()
}

export const itemsOf = async (otp: WhatsAppOtp, options: ListOptions = {}): Promise<Verification[]> => {
  const { items } = await otp.list(options)

  return items
}

/** How every send of the instance went. */
export const deliveriesOf = async (otp: WhatsAppOtp): Promise<DeliveryState[]> => {
  const items = await itemsOf(otp)

  return items.flatMap(({ dispatches }) => dispatches.map(({ delivery }) => delivery))
}

/** The credential of a send that has one. */
export const tokenOf = (result: DispatchResult): string => {
  if (!('token' in result)) throw new Error(`no token in ${result.status}`)

  return result.token
}

export const accepted = (id: string): Response => Response.json({ messages: [{ id }] })

export const refused = (code: number, status: number = HTTP_STATUS.BAD_REQUEST): Response =>
  Response.json({ error: { code } }, { status })

/** The code a message carried, by default the first. */
export const codeIn = (meta: Meta, index = 0): string => meta.sent[index]?.code ?? ''

/** Holds the date and leaves every timer real. */
export const fakeDate = (now = Date.now()): void => {
  vi.useFakeTimers({ toFake: ['Date'], now })
}

export const releaseClock = (): void => {
  vi.useRealTimers()
}

/** Holds the date at `NOON` for every test of a file. */
export const freezeClock = (): void => {
  beforeEach(() => {
    fakeDate(NOON)
  })

  afterEach(releaseClock)
}

/** Moves the faked clock, back when it is a negative number. */
export const later = (milliseconds: number) => vi.setSystemTime(Date.now() + milliseconds)

/** An `onProblem` that keeps what it was told. */
const collected = () => {
  const problems: Problem[] = []

  return {
    problems,
    onProblem: (problem: Problem) => {
      problems.push(problem)
    }
  }
}

/** Keeps what the package logs out of the test's output, and counts it. */
export const silenced = (method: 'error' | 'warn' = 'error') => vi.spyOn(console, method).mockReturnValue()

/** Exactly this many digits, and nothing else. */
export const digits = (length: number): RegExp => new RegExp(String.raw`^\d{${length}}$`)

export const get = (address: string, headers: Record<string, string> = {}): Request =>
  new Request(`${SITE}${address}`, { headers })

/** The name and value of the cookie an answer sets, as the browser sends them back. */
export const cookiePairOf = ({ headers }: Response): string => headers.get(HEADER.SET_COOKIE)?.split(';')[0] ?? ''

/** A form as a browser sends it from the panel's own pages. */
export const postForm = (
  route: string,
  fields: Record<string, string> = {},
  headers: Record<string, string> = {},
  site = SITE
): Request =>
  new Request(`${site}${route}`, {
    method: HTTP_METHOD.POST,
    headers: { [HEADER.FETCH_SITE]: SAME_ORIGIN, ...headers },
    body: new URLSearchParams(fields)
  })

/** The reason Meta gives with a failed status. */
const failedWith = (code: number) => ({ errors: [{ code }] })

export const PAYMENT_FAILED = failedWith(META_ERROR.PAYMENT)
export const UNDELIVERED = failedWith(META_ERROR.UNDELIVERABLE)

/** The callback data Meta sends back with a status. */
export const echoing = (callback: string | undefined) => ({ biz_opaque_callback_data: callback })

/** What Meta sends back with a status of the message at `index`. */
export const echoOf = (meta: Meta, index = 0) => echoing(meta.sent[index]?.callback)

/** An answer from Meta that never arrives. */
export const timesOut = (): never => {
  throw new DOMException('late', TIMEOUT_ERROR)
}

export const temporaryFolder = (): string => mkdtempSync(path.join(tmpdir(), `${PACKAGE_NAME}-`))

/** Gives a test of the file a database of its own each time, and removes them all after it. */
export const temporaryDatabases = (): (() => string) => {
  const folders: string[] = []

  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
  })

  return () => {
    const folder = temporaryFolder()

    folders.push(folder)

    return path.join(folder, DATABASE_FILE)
  }
}

/** Opens a database file beside the package, for as long as `use` takes, which must not wait for anything. */
export const withDatabase = <Result>(file: string, use: (db: DatabaseSync) => Result): Result => {
  using db = new DatabaseSync(file)

  return use(db)
}

export const rowsOf = (file: string, sql: string) => withDatabase(file, db => db.prepare(sql).all())

export const liveOtp = (options: Changes = {}): { otp: WhatsAppOtp; meta: Meta } => {
  const meta = fakeMeta()

  const otp = createLive({
    ...LIVE_OPTIONS,
    database: IN_MEMORY,
    webhook: WEBHOOK,
    fetch: meta.fetcher,
    ...options
  })

  return { otp, meta }
}

/** Asks for a code, for a request where nothing but the number matters. */
export const startAt = (otp: WhatsAppOtp, to = PHONE): ReturnType<WhatsAppOtp['start']> => otp.start({ ...ANYBODY, to })

/** A package that has sent its first code. */
export const startedOtp = async (options: Changes = {}) => {
  const setup = liveOtp(options)

  return { ...setup, token: tokenOf(await startAt(setup.otp)) }
}

export const startedPanel = (options: Changes = {}) => startedOtp({ panel: OPEN_PANEL, ...options })

export const openPanel = (options: Changes = {}) => liveOtp({ panel: OPEN_PANEL, ...options })

/** A package, the problems it told of, and the usual ways to send and to report. */
export const watchedOtp = (options: Changes = {}) => {
  const { problems, onProblem } = collected()
  const setup = liveOtp({ onProblem, ...options })
  const { otp } = setup

  return {
    ...setup,
    problems,
    send: (to = PHONE) => startAt(otp, to),
    tell: tellerOf(otp)
  }
}

/** The same with an open panel. Nothing else may need one, so other tests leave it out. */
export const watchedPanel = (options: Changes = {}) => watchedOtp({ panel: OPEN_PANEL, ...options })

/** The path of a route as the package serves it. */
export const pathOf = (route: string): string => `/${SITE_NAME}${route}`

export const panelPageOf = (otp: WhatsAppOtp, headers?: Record<string, string>): Promise<string> =>
  textOf(otp, get(ROUTE.PANEL, headers))

export const settingsPageOf = (otp: WhatsAppOtp): Promise<string> => textOf(otp, get(ROUTE.SETTINGS))

export const healthPageOf = (otp: WhatsAppOtp): Promise<string> => textOf(otp, get(ROUTE.HEALTH))

export const hook = (body: unknown, secret = WEBHOOK.appSecret): Request => {
  const raw = JSON.stringify(body)

  return new Request(`${SITE}${ROUTE.WEBHOOK}`, {
    method: HTTP_METHOD.POST,
    body: raw,
    headers: {
      [HEADER.SIGNATURE]: signatureOf(raw, secret)
    }
  })
}

export const eventBody = (field: string, value: object) => ({
  entry: [{ id: WEBHOOK.wabaId, changes: [{ field, value }] }]
})

/** Several events in one webhook, in this order. */
export const together = (...bodies: readonly ReturnType<typeof eventBody>[]): Request =>
  hook({ entry: bodies.flatMap(({ entry }) => entry) })

export const templateEvent = (language: string) =>
  eventBody(WEBHOOK_FIELD.TEMPLATE, {
    event: TEMPLATE_STATUS.PAUSED,
    message_template_name: TEMPLATE_NAME,
    message_template_language: language
  })

/** The latest moment that a time in whole seconds may stand for. */
export const endOfSecond = (at: number): number => at + SECOND_MS - 1

export const messagesBody = (content: object, phoneNumberId = PHONE_NUMBER_ID) =>
  eventBody(WEBHOOK_FIELD.MESSAGES, { metadata: { phone_number_id: phoneNumberId }, ...content })

export const statusBody = (id: string, status: string, extra: Record<string, unknown> = {}, phoneNumberId?: string) =>
  messagesBody(statusNews(id, status, Date.now(), extra), phoneNumberId)

/** Tells an instance what became of a message, by default its first. */
export const tellerOf =
  (otp: WhatsAppOtp) =>
  (status: string, extra: Record<string, unknown> = {}, id = messageId(1)): Promise<Response> =>
    otp.handler(hook(statusBody(id, status, extra)))

export const reportBody = (id: string, at = Date.now()) => messagesBody(reportNews(id, at))

/** Stands in for a statement that another process keeps waiting. */
export const meetLock = (): never => {
  throw Object.assign(new Error(LOCKED), { errcode: BUSY_RECOVERY })
}

/** The id of the first message there is, as Meta sends it back. */
export const dispatchId = async (otp: WhatsAppOtp): Promise<string> => {
  const [item] = await itemsOf(otp)

  return item?.dispatches[0]?.id ?? ''
}

/** The dates of a period, as an address holds them. */
export const between = (from: string, to = from): string => `${PARAMETER.FROM}=${from}&${PARAMETER.TO}=${to}`

/** An address as a link in a page holds it, and back. */
export const escapedAddress = (address: string): string => address.replaceAll(AMPERSAND, ESCAPED_AMPERSAND)

export const unescapedAddress = (address: string): string => address.replaceAll(ESCAPED_AMPERSAND, AMPERSAND)

/** What `fetch` throws when the connection fails. */
export const fetchFailure = (code: string): TypeError => new TypeError('fetch failed', { cause: { code } })

/** A connection that fails before anything can leave. */
export const unreachable = (): never => {
  throw fetchFailure('ENOTFOUND')
}

/** Where the first verification that matches has its page. */
export const recordAddress = async (otp: WhatsAppOtp, options: ListOptions = {}): Promise<string> => {
  const [item] = await itemsOf(otp, options)

  return `${ROUTE.RECORD}?${PARAMETER.ID}=${item?.id ?? ''}`
}

/** The page of the first verification that matches. */
export const recordPageOf = async (otp: WhatsAppOtp, options?: ListOptions): Promise<string> =>
  textOf(otp, get(await recordAddress(otp, options)))

/** The way of the code, as its page draws it. */
export const journeyIn = (page: string): string => /<ol class="journey">(.*?)<\/ol>/s.exec(page)?.[1] ?? ''

export const changeSettings = (
  otp: WhatsAppOtp,
  action: string,
  fields: Partial<Record<SettingName | typeof SEEN_AT_FIELD, string>> = {}
): Promise<Response> => otp.handler(postForm(ROUTE.SETTINGS, { [ACTION_FIELD]: action, ...fields }))

/** Every field of the form as the page shows it, as a browser would send it back. */
export const fieldsIn = (page: string): Record<string, string> =>
  Object.fromEntries(
    [...page.matchAll(/<input[^>]*>/g)].flatMap(([tag]) => {
      const name = /\sname="([^"]*)"/.exec(tag)?.[1]

      return name === undefined ? [] : [[name, /\svalue="([^"]*)"/.exec(tag)?.[1] ?? '']]
    })
  )

/** Opens the page and goes back to the values of the code. */
export const resetSettings = async (otp: WhatsAppOtp): Promise<Response> =>
  changeSettings(otp, ACTION.RESET, fieldsIn(await settingsPageOf(otp)))

/** When the settings had last been changed, as a page with the button tells it. */
export const seenAtIn = (page: string): string =>
  new RegExp(String.raw`name="${SEEN_AT_FIELD}" value="(\d+)"`).exec(page)?.[1] ?? ''

/** Opens the page and presses its button, as somebody who has just looked. */
export const resumeSending = async (otp: WhatsAppOtp): Promise<Response> =>
  changeSettings(otp, ACTION.RESUME, { [SEEN_AT_FIELD]: seenAtIn(await settingsPageOf(otp)) })

/** A second connection that can hold the write lock. */
export const rival = (database: string) => {
  const db = new DatabaseSync(database)

  return {
    lock: () => {
      db.exec(LOCK)
    },
    close: () => {
      db.close()
    }
  }
}

/** A send that Meta answers only when the test says so. */
export const heldSend = async (
  { otp, meta }: ReturnType<typeof liveOtp>,
  begin: () => Promise<DispatchResult | ResendResult> = () => startAt(otp)
) => {
  const answer = Promise.withResolvers<Response>()
  const reached = Promise.withResolvers<unknown>()

  meta.answers.push(() => {
    reached.resolve(null)

    return answer.promise
  })

  const sending = begin()

  // A send that ends before it reaches Meta must not leave the test waiting.
  await Promise.race([reached.promise, sending])

  return { sending, answer: answer.resolve }
}
