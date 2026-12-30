import { randomInt } from 'node:crypto'
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import timers from 'node:timers/promises'
import { assertDistinct, assertText } from '../shared/assert.ts'
import { cached } from '../shared/cache.ts'
import { ERROR_CODE, PACKAGE_NAME } from '../shared/constants.ts'
import { closedError, StorageBusyError, WhatsAppOtpError } from '../shared/errors.ts'
import { isRecord, sameBytes, type Json } from '../shared/guards.ts'
import { COLUMN, SCHEMA, SCHEMA_VERSION } from './schema.ts'

export const IN_MEMORY = ':memory:'
const OWNER_ONLY_FOLDER = 0o700
const OWNER_ONLY_FILE = 0o600

/** Creates a missing file and leaves another as it is. */
const APPEND = 'a'
const SQLITE_BUSY = 5

/** SQLite keeps the general code in the low byte and the detail above it. */
const PRIMARY_CODE_MASK = 0xff

/** SQLite waits synchronously, so it waits briefly and the rest of the waiting is asynchronous. */
const LOCK_TIMEOUT_MS = 10
const LOCK_RETRIES = 4

/** For work that must not be given up lightly: together about a second. */
export const PATIENT_RETRIES = 7

/** A site that starts can wait while others that start with it create or open the same file: about ten seconds. */
const OPEN_RETRIES = 10
const RETRY_BASE_MS = 10

/** What SQLite reports for a file that nobody has marked yet. */
const NEW_FILE_VERSION = 0
const NO_APPLICATION = 0

/** Marks a file as ours, whatever its version. Any number would do; this one reads `wotp`. */
const APPLICATION_ID = 0x77_6f_74_70

const SQL = {
  /** Deleted rows are overwritten, so what was erased or forgotten does not stay readable in the file. */
  CONFIGURE:
    'PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON',
  READ_APPLICATION: 'PRAGMA application_id',
  FIND_TABLE: 'SELECT 1 FROM sqlite_schema LIMIT 1',
  READ_VERSION: 'PRAGMA user_version',
  WRITE_VERSION: `PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${SCHEMA_VERSION}`,
  EMPTY_LOG: 'PRAGMA wal_checkpoint(TRUNCATE)',
  READ_CONFIG: 'SELECT sender, key_check FROM config',
  INSERT_CONFIG: `
    INSERT INTO config (singleton, sender, key_check)
    VALUES (1, $sender, $keyCheck)`,
  BEGIN_READ: 'BEGIN',
  BEGIN_WRITE: 'BEGIN IMMEDIATE',
  COMMIT: 'COMMIT',
  ROLLBACK: 'ROLLBACK'
} as const

export type Row = Json

export type Params = Record<string, SQLInputValue>

interface Identity {
  sender: string
  keyCheck: Uint8Array
}

const isBusy = (error: unknown): boolean => {
  if (!isRecord(error) || typeof error.errcode !== 'number') return false

  return (error.errcode & PRIMARY_CODE_MASK) === SQLITE_BUSY
}

/** `null` when another process holds the lock. */
const unlessBusy = <Result>(attempt: () => Result): { result: Result } | null => {
  try {
    return { result: attempt() }
  } catch (error) {
    if (isBusy(error)) return null

    throw error
  }
}

/** Doubles each time, with a random part so that two waiting processes do not keep meeting. */
const retryDelay = (attempt: number): number => RETRY_BASE_MS * 2 ** attempt + randomInt(RETRY_BASE_MS)

/** Repeats `attempt` while another process holds the lock. `null` means it was busy. */
const whenFree = async <Result>(retries: number, attempt: () => { result: Result } | null): Promise<Result> => {
  for (let round = 0; ; round += 1) {
    const done = attempt()

    if (done !== null) return done.result

    if (round >= retries) throw new StorageBusyError()

    await timers.setTimeout(retryDelay(round))
  }
}

const applicationOf = (db: DatabaseSync): unknown => db.prepare(SQL.READ_APPLICATION).get()?.application_id

const versionOf = (db: DatabaseSync): unknown => db.prepare(SQL.READ_VERSION).get()?.user_version

/** Whether nobody has marked the file or put anything into it. */
const isUntouched = (db: DatabaseSync): boolean =>
  applicationOf(db) === NO_APPLICATION &&
  versionOf(db) === NEW_FILE_VERSION &&
  db.prepare(SQL.FIND_TABLE).get() === undefined

/** One SQLite file. Every write runs in a short synchronous transaction, so no two writers interleave. */
export class Database {
  readonly #path: string
  readonly #identity: Identity
  readonly #statements = new Map<string, StatementSync>()
  #db: DatabaseSync | null = null
  #opening: Promise<void> | null = null
  #closed = false

  constructor(file: string, identity: Identity) {
    assertText({ database: file })
    assertDistinct({ database: file })
    this.#path = file === IN_MEMORY ? file : path.resolve(file)
    this.#identity = identity
  }

  get isOpen(): boolean {
    return this.#db !== null
  }

  /** Must finish before anything else is called. Simultaneous callers share one attempt. */
  async open(): Promise<void> {
    if (this.#closed) throw closedError()

    if (this.#db !== null) return

    this.#opening ??= this.#openWhenFree()
    await this.#opening
  }

  async #openWhenFree(): Promise<void> {
    try {
      const db = await whenFree(OPEN_RETRIES, () => unlessBusy(() => this.#connect()))

      // Closed while another process held the file.
      if (this.#closed) {
        db.close()

        throw closedError()
      }

      this.#db = db
    } finally {
      this.#opening = null
    }
  }

  #connect(): DatabaseSync {
    if (this.#path !== IN_MEMORY) {
      mkdirSync(path.dirname(this.#path), { recursive: true, mode: OWNER_ONLY_FOLDER })

      // SQLite would create a file that others can open until its mode is changed.
      closeSync(openSync(this.#path, APPEND, OWNER_ONLY_FILE))
    }

    const db = new DatabaseSync(this.#path, { timeout: LOCK_TIMEOUT_MS })

    try {
      this.#claim(db)
      db.exec(SQL.CONFIGURE)
    } catch (error) {
      db.close()

      throw error
    }

    return db
  }

  #mismatch(reason: string): WhatsAppOtpError {
    return new WhatsAppOtpError(ERROR_CODE.DATABASE_MISMATCH, `${this.#path} ${reason}`)
  }

  /**
   * Checks the file, and creates the tables of a new one, under a single write lock: nobody else can take an empty file
   * in between, and a mistaken path does not turn another application's file into ours.
   */
  #claim(db: DatabaseSync): void {
    db.exec(SQL.BEGIN_WRITE)

    this.#commit(() => {
      const isNew = isUntouched(db)

      // A file of somebody else is left exactly as it is.
      if (!isNew) this.#assertOwn(db)

      if (this.#path !== IN_MEMORY) chmodSync(this.#path, OWNER_ONLY_FILE)

      if (isNew) this.#create(db)
    }, db)
  }

  #assertOwn(db: DatabaseSync): void {
    if (applicationOf(db) !== APPLICATION_ID)
      throw this.#mismatch('belongs to another application; give this package a file of its own')

    if (versionOf(db) !== SCHEMA_VERSION) throw this.#mismatch(`was written by another version of ${PACKAGE_NAME}`)

    this.#assertIdentity(db.prepare(SQL.READ_CONFIG).get())
  }

  #create(db: DatabaseSync): void {
    db.exec(SCHEMA)
    db.prepare(SQL.INSERT_CONFIG).run({ ...this.#identity })
    db.exec(SQL.WRITE_VERSION)
  }

  #assertIdentity(config: Row | undefined): void {
    const { sender, keyCheck } = this.#identity

    if (config === undefined || !sameBytes(bytesOrNullIn(config, COLUMN.KEY_CHECK), keyCheck))
      throw this.#mismatch('was created with another `secret`')

    if (config.sender !== sender) throw this.#mismatch('belongs to another `phoneNumberId`')
  }

  #statement(sql: string): StatementSync {
    const db = this.#db

    if (db === null) throw new Error('The database is not open')

    return cached(this.#statements, sql, () => db.prepare(sql))
  }

  get(sql: string, params: Params = {}): Row | undefined {
    return this.#statement(sql).get(params)
  }

  all(sql: string, params: Params = {}): Row[] {
    return this.#statement(sql).all(params)
  }

  /** The number of rows changed. */
  run(sql: string, params: Params = {}): number {
    return Number(this.#statement(sql).run(params).changes)
  }

  /** Runs several reads against one snapshot, so another process cannot change the picture between them. */
  read<Result>(work: () => Result): Result {
    if (this.#db?.isTransaction) return work()

    try {
      this.run(SQL.BEGIN_READ)

      return this.#commit(work)
    } catch (error) {
      if (isBusy(error)) throw new StorageBusyError()

      throw error
    }
  }

  /**
   * Runs `work` under the write lock. Only taking the lock is retried, never `work`. Nothing may be awaited between
   * the lock and the commit: this connection is shared, so another caller would land inside the transaction.
   */
  write<Result>(work: () => Result, retries = LOCK_RETRIES): Promise<Result> {
    return whenFree(retries, () => unlessBusy(() => this.run(SQL.BEGIN_WRITE)) && { result: this.#commit(work) })
  }

  #commit<Result>(work: () => Result, db = this.#db): Result {
    try {
      const result = work()

      db?.exec(SQL.COMMIT)

      return result
    } catch (error) {
      // SQLite has already rolled back after some failures, such as a full disk.
      if (db?.isTransaction) db.exec(SQL.ROLLBACK)

      throw error
    }
  }

  /** Empties the file of recent changes, which still holds what was deleted. A later call does it when this one is busy. */
  emptyLog(): void {
    unlessBusy(() => this.get(SQL.EMPTY_LOG))
  }

  close(): void {
    this.#closed = true
    this.#statements.clear()
    this.#db?.close()
    this.#db = null
  }
}

/** Reads a column of one kind: where it must hold a value, and where it may not. */
const reader = <Value>(isKind: (value: unknown) => value is Value, kind: string) => {
  const orNull = (row: Row | undefined, column: string): Value | null => {
    const value = row?.[column]

    return isKind(value) ? value : null
  }

  const required = (row: Row, column: string): Value => {
    const value = orNull(row, column)

    if (value === null) throw new Error(`Column ${column} holds no ${kind}`)

    return value
  }

  return [required, orNull] as const
}

export const [numberIn, numberOrNullIn] = reader(value => typeof value === 'number', 'number')
export const [textIn, textOrNullIn] = reader(value => typeof value === 'string', 'string')
export const [bytesIn, bytesOrNullIn] = reader(value => value instanceof Uint8Array, 'bytes')

/** A total. SQLite answers a sum over no rows with nothing. */
export const totalIn = (row: Row | undefined, column: string): number => numberOrNullIn(row, column) ?? 0

/** A count for every name, from rows of one name and its times. A name without a row has none. */
export const timesByName = <Name extends string>(
  names: readonly Name[],
  rows: readonly Row[],
  column: string
): Record<Name, number> => {
  const times = new Map(rows.map(row => [textIn(row, column), numberIn(row, COLUMN.TIMES)]))

  return Object.fromEntries(names.map(name => [name, times.get(name) ?? 0])) as Record<Name, number>
}
