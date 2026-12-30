import { checkInbound, startInbound } from '../codes/inbound.ts'
import { resend, start } from '../codes/start.ts'
import { cancel, check, erase } from '../codes/verification.ts'
import { handle } from '../http/handler.ts'
import { FIELDS, snapshotOf, type Fields } from '../options/input.ts'
import { readCurrent } from '../options/overrides.ts'
import { settingsOf, type Context } from '../options/settings.ts'
import { health } from '../reports/health.ts'
import { list, status } from '../reports/list.ts'
import { stats } from '../reports/stats.ts'
import { LOG_PREFIX, PACKAGE_NAME, ROUTE } from '../shared/constants.ts'
import { closedError } from '../shared/errors.ts'
import { HOUR_MS, MINUTE_MS } from '../shared/time.ts'
import { Database } from '../storage/database.ts'
import { DIGEST, Keys } from '../storage/keys.ts'
import type { WhatsAppOtp, WhatsAppOtpOptions } from '../types.ts'
import { cleanUp } from './cleanup.ts'

const DEFAULT_DATABASE = `./data/${PACKAGE_NAME}.sqlite`

/** Its digest is stored in every database and tells whether the secret is the one it was created with. */
const KEY_CHECK_TEXT = 'the secret of this database'

/** The token stays with the sender. */
type InstanceOptions = Omit<WhatsAppOtpOptions, 'accessToken'>

interface Runtime {
  isTesting: boolean
  now: () => number
  deliver: Context['deliver']
}

const contextOf = (options: InstanceOptions, { now, deliver, isTesting }: Runtime): Context => {
  const { secret, database = DEFAULT_DATABASE } = options
  const settings = settingsOf(options)
  const keys = new Keys(secret)

  const db = new Database(database, {
    sender: settings.phoneNumberId,
    keyCheck: keys.mac(DIGEST.CHECK, KEY_CHECK_TEXT)
  })

  return { settings, configured: settings, db, keys, now, deliver, isTesting }
}

/** Cleans up, and speaks up only when it has been failing for an hour: a busy round is left to the next one. */
const createCleaner = () => {
  let failingSince: number | null = null

  const clean = async (context: Context): Promise<void> => {
    await cleanUp(context)
    failingSince = null
  }

  const cleanQuietly = async (context: Context): Promise<void> => {
    if (!context.db.isOpen) return

    try {
      await clean(context)
    } catch (error) {
      const now = context.now()

      failingSince ??= now

      if (now - failingSince < HOUR_MS) return

      failingSince = now
      console.warn(LOG_PREFIX, 'old records could not be deleted for an hour:', error)
    }
  }

  return { clean, cleanQuietly }
}

/** Runs work against an open database, and lets `close` wait for what has started. */
class Session {
  readonly #context: Context
  readonly #cleaner = createCleaner()
  readonly #active = new Set<Promise<unknown>>()
  #cleaning: NodeJS.Timeout | null = null
  #closing = false

  constructor(context: Context) {
    this.#context = context
  }

  /** Runs like any other work, so `close` waits for it too. */
  #startCleaning(): NodeJS.Timeout {
    return setInterval(() => void this.run(this.#cleaner.cleanQuietly), MINUTE_MS).unref()
  }

  async #track<Result>(work: Promise<Result>): Promise<Result> {
    this.#active.add(work)

    try {
      return await work
    } finally {
      this.#active.delete(work)
    }
  }

  run<Result>(work: (context: Context) => Promise<Result> | Result): Promise<Result> {
    if (this.#closing) return Promise.reject(closedError())

    this.#cleaning ??= this.#startCleaning()

    // Through a promise, so that work which throws at once rejects instead.
    return this.#track(Promise.resolve(this.#context).then(work))
  }

  /** Opens on first use, so building a site never touches its database. */
  query<Result>(work: (context: Context) => Promise<Result> | Result): Promise<Result> {
    return this.run(async context => {
      await context.db.open()

      return work(context)
    })
  }

  /** Opens the database and cleans it now, so a failure reaches the caller. */
  ready(): Promise<void> {
    return this.query(this.#cleaner.clean)
  }

  async close(): Promise<void> {
    this.#closing = true

    if (this.#cleaning !== null) clearInterval(this.#cleaning)

    await Promise.allSettled(this.#active)
    this.#context.db.close()
  }
}

export const createInstance = (options: InstanceOptions, runtime: Runtime): WhatsAppOtp => {
  const context = contextOf(options, runtime)
  const { basePath, methods, webhook } = context.settings
  const session = new Session(context)

  /** Reads the input before anything is awaited. */
  const taking =
    <Input extends object, Result>(
      fields: Fields<Input>,
      operation: (opened: Context, input: Input) => Promise<Result> | Result
    ) =>
    async (input?: Input): Promise<Result> => {
      const own = snapshotOf(input, fields)
      const result = await session.query(opened => operation(opened, own))

      return result
    }

  return {
    basePath,
    methods,
    webhookPath: webhook === undefined ? null : `${basePath}${ROUTE.WEBHOOK}`,
    ready: () => session.ready(),
    start: taking(FIELDS.START, start),
    resend: taking(FIELDS.RESEND, resend),
    check: taking(FIELDS.CHECK, check),
    startInbound: taking(FIELDS.START_INBOUND, startInbound),
    checkInbound: taking(FIELDS.CHECK_INBOUND, checkInbound),
    cancel: taking(FIELDS.CANCEL, cancel),
    status: taking(FIELDS.STATUS, status),
    erase: taking(FIELDS.ERASE, erase),
    stats: taking(FIELDS.STATS, (opened, input) => readCurrent(opened, still => stats(still, input))),
    list: taking(FIELDS.LIST, (opened, input) => readCurrent(opened, still => list(still, input))),
    health: () => session.query(opened => readCurrent(opened, health)),
    handler: request => session.run(opened => handle(opened, request)),
    close: () => session.close(),
    [Symbol.asyncDispose]: () => session.close()
  }
}
