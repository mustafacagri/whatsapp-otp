import { execFile } from 'node:child_process'
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StorageBusyError } from '../../src/index.ts'
import { HISTORY_DAYS, LIFETIME_MS, UNMATCHED_MS } from '../../src/options/policy.ts'
import { DELIVERY_STATE, DISPATCH_STATUS, ERROR_CODE, RECEIPT_STATUS } from '../../src/shared/constants.ts'
import { sumOf } from '../../src/shared/numbers.ts'
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../../src/shared/time.ts'
import { Database, IN_MEMORY } from '../../src/storage/database.ts'
import { SCHEMA_VERSION } from '../../src/storage/schema.ts'
import { createTestWhatsAppOtp } from '../../src/testing.ts'
import {
  ANYBODY,
  CLIENT_ADDRESS,
  CUSTOMER,
  GERMAN_CODE,
  KILL_SIGNAL,
  messageId,
  MODE,
  NATIONAL_PHONE,
  OTHER_SECRET,
  OTHER_SENDER,
  PHONE,
  PHONE_LAST4,
  REQUEST,
  SECRET,
  SHARED_LIMIT,
  UNSEEN_MESSAGE
} from '../helpers/fixtures.ts'
import {
  codeIn,
  DATABASE_FILE,
  deliveriesOf,
  dispatchId,
  echoing,
  fakeDate,
  hook,
  later,
  liveOtp,
  LOCKED,
  meetLock,
  NOON,
  ORIGIN,
  releaseClock,
  reportBody,
  rowsOf,
  silenced,
  startAt,
  startedOtp,
  tellerOf,
  temporaryFolder,
  tokenOf,
  withDatabase
} from '../helpers/support.ts'

const PERMISSION_BITS = 0o777
const OWNER_ONLY = 0o600
const OTHER_ACCOUNT = 'another `phoneNumberId`'
const WARN = 'warn'
const SLOW_TEST_MS = MINUTE_MS / 2
const DATA_FOLDER = 'data'
const EVERYBODY = 0o644

/** Makes every cleaning fail, without holding a lock. */
const HIDE_TABLE = 'ALTER TABLE daily_usage RENAME TO hidden'

/** With the row that is there already, three steps of 500. */
const BACKLOG = 1000

const COPY_VERIFICATION = `
  WITH RECURSIVE copy (number) AS (SELECT 1 UNION ALL SELECT number + 1 FROM copy WHERE number < ${BACKLOG})
  INSERT INTO verification
    (row_id, token_mac, phone_mac, phone_box, last4, purpose, template, language, created, expires)
  SELECT 'copy-' || number, randomblob(32), phone_mac, phone_box, last4, purpose, template, language, created, expires
  FROM verification, copy`

const CLOSED = 'closed'
const SELECT_REPORTS = 'SELECT wamid_mac FROM abuse_report'
const SHOW_TABLE = 'ALTER TABLE hidden RENAME TO daily_usage'
const COUNT_RECEIPTS = 'SELECT count(*) AS total FROM receipt'
const USERS = 'CREATE TABLE users (id INTEGER)'
const run = promisify(execFile)
const STARTING_TOGETHER = 12
const worker = path.join(import.meta.dirname, '../helpers/worker.ts')
let folder = ''
let database = ''

beforeEach(() => {
  folder = temporaryFolder()
  database = path.join(folder, DATA_FOLDER, DATABASE_FILE)
})

afterEach(() => {
  releaseClock()
  rmSync(folder, { recursive: true, force: true })
})

const change = (sql: string, file = database): void => {
  withDatabase(file, db => {
    db.exec(sql)
  })
}

/** Everything on the disk, the files SQLite keeps beside the database included. */
const storedText = (): string => {
  const place = path.dirname(database)
  const files = readdirSync(place).map(name => readFileSync(path.join(place, name)))

  return Buffer.concat(files).toString('latin1')
}

const phoneBoxes = () => rowsOf(database, 'SELECT phone_box FROM verification')

describe('the file', () => {
  it('is private and holds no number, code, token or message id', async () => {
    const { otp, meta } = liveOtp({ database })
    const started = await otp.start({ to: PHONE, client: CLIENT_ADDRESS })
    const token = tokenOf(started)
    const stored = storedText()

    expect(statSync(database).mode & PERMISSION_BITS).toBe(OWNER_ONLY)
    expect(stored).toContain(PHONE_LAST4)

    for (const secret of [NATIONAL_PHONE, codeIn(meta), token, messageId(1), CLIENT_ADDRESS])
      expect(stored).not.toContain(secret)

    expect(phoneBoxes()).toEqual([{ phone_box: expect.any(Uint8Array) as Uint8Array }])
    await expect(otp.check({ token, code: codeIn(meta) })).resolves.toMatchObject({ verified: true })
    await otp.close()

    expect(phoneBoxes()).toEqual([{ phone_box: null }])
  })

  it('refuses another secret, sender or mode, and is left as it is', async () => {
    const { otp } = liveOtp({ database })

    await otp.ready()
    await otp.close()
    chmodSync(database, EVERYBODY)

    await expect(liveOtp({ database, secret: OTHER_SECRET }).otp.ready()).rejects.toThrow('another `secret`')

    await expect(liveOtp({ database, phoneNumberId: OTHER_SENDER }).otp.ready()).rejects.toThrow(OTHER_ACCOUNT)

    const test = createTestWhatsAppOtp({ database, secret: SECRET, onCode: () => {} })

    await expect(test.ready()).rejects.toThrow(OTHER_ACCOUNT)
    expect(statSync(database).mode & PERMISSION_BITS).toBe(EVERYBODY)
  })
})

describe('a file that is not ours', () => {
  it.each([
    USERS,
    `${USERS}; PRAGMA user_version = ${SCHEMA_VERSION}`,
    `PRAGMA user_version = ${SCHEMA_VERSION}`,
    `${USERS}; CREATE TABLE pragma_application_id (application_id INTEGER)`,
    'PRAGMA application_id = 1234'
  ])('is refused and left as it was: %s', async content => {
    const other = path.join(folder, 'app.sqlite')

    change(content, other)

    const before = readFileSync(other)
    const { mode } = statSync(other)

    await expect(liveOtp({ database: other }).otp.ready()).rejects.toMatchObject({
      code: ERROR_CODE.DATABASE_MISMATCH
    })

    expect(readFileSync(other).equals(before)).toBe(true)
    expect(statSync(other).mode).toBe(mode)
  })
})

describe('a new file', () => {
  it('cannot be taken by another program while it is checked', async () => {
    const file = path.join(folder, 'new.sqlite')
    const { otp } = liveOtp({ database: file })
    const other = new DatabaseSync(file)

    const take = () => {
      other.exec(USERS)
    }

    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementationOnce(function takeFirst(
      this: DatabaseSync,
      sql
    ) {
      expect(take).toThrow(LOCKED)

      return this.prepare(sql)
    })

    await expect(otp.ready()).resolves.toBeUndefined()
    expect(prepare).toHaveBeenCalled()
    other.close()
  })
})

describe('a read that meets a lock', () => {
  it('says that the database is busy', async () => {
    const db = new Database(IN_MEMORY, { sender: '1', keyCheck: Buffer.from(SECRET) })

    await db.open()
    expect(() => db.read(meetLock)).toThrow(StorageBusyError)
    db.close()
  })
})

describe('erase on the disk', () => {
  it('leaves nothing of the person', async () => {
    const { otp } = liveOtp({ database })

    await otp.start({ ...ANYBODY, to: PHONE, ref: CUSTOMER })
    expect(storedText()).toContain(CUSTOMER)
    await otp.erase({ ref: CUSTOMER })
    expect(storedText()).not.toContain(CUSTOMER)
  })
})

describe('webhook data that never finds its message', () => {
  it('is kept while the message may still turn up, and then deleted', async () => {
    fakeDate()

    const { otp } = liveOtp({ database })

    await otp.handler(hook(reportBody(messageId(1))))
    later(UNMATCHED_MS - MINUTE_MS)
    await otp.ready()
    expect(rowsOf(database, SELECT_REPORTS)).toHaveLength(1)
    later(2 * MINUTE_MS)
    await otp.ready()
    expect(rowsOf(database, SELECT_REPORTS)).toEqual([])
  })
})

describe('a file from another version', () => {
  it('is refused', async () => {
    const { otp } = liveOtp({ database })

    await otp.ready()
    await otp.close()
    change(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`)
    await expect(liveOtp({ database }).otp.ready()).rejects.toThrow('another version')
  })
})

describe('a country that is no longer allowed', () => {
  it('gets no code again', async () => {
    fakeDate()

    const { otp, token } = await startedOtp({ database })

    await otp.close()
    later(MINUTE_MS)

    const narrowed = liveOtp({ database, allowedCallingCodes: [GERMAN_CODE] })

    await expect(narrowed.otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ status: DISPATCH_STATUS.BLOCKED })
    expect(narrowed.meta.sent).toEqual([])
  })
})

describe('a backlog', () => {
  it('catches up with more rows than one step takes, and takes their receipts along', async () => {
    fakeDate()

    const { otp } = await startedOtp({ database, historyDays: HISTORY_DAYS.MIN })

    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
    change(COPY_VERIFICATION)
    expect(phoneBoxes()).toHaveLength(BACKLOG + 1)
    expect(rowsOf(database, COUNT_RECEIPTS)).toEqual([{ total: 1 }])
    later((HISTORY_DAYS.MIN + 1) * DAY_MS)
    await otp.ready()
    expect(phoneBoxes()).toEqual([])
    expect(rowsOf(database, COUNT_RECEIPTS)).toEqual([{ total: 0 }])
  })
})

describe('cleaning', () => {
  it('forgets numbers after expiry and history after `historyDays`', async () => {
    fakeDate()

    const { otp } = await startedOtp({ database, historyDays: HISTORY_DAYS.MIN })

    later(LIFETIME_MS)
    await otp.ready()
    expect(phoneBoxes()).toEqual([{ phone_box: null }])
    later((HISTORY_DAYS.MIN + 1) * DAY_MS)
    await otp.ready()
    expect(phoneBoxes()).toEqual([])
  })

  it('forgets earlier failures once ready() has cleaned', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })

    const warn = silenced(WARN)
    const { otp } = liveOtp({ database })

    await otp.ready()

    change(HIDE_TABLE)
    await vi.advanceTimersByTimeAsync(HOUR_MS - MINUTE_MS)
    change(SHOW_TABLE)
    await otp.ready()
    change(HIDE_TABLE)
    await vi.advanceTimersByTimeAsync(2 * MINUTE_MS)
    expect(warn).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(HOUR_MS)
    expect(warn).toHaveBeenCalledTimes(1)
    await otp.close()
  })

  it('waits until something opened the database, and is quiet about it', async () => {
    vi.useFakeTimers()

    const warn = silenced(WARN)
    const { otp } = liveOtp({ database })

    await otp.handler(new Request(`${ORIGIN}/elsewhere`))
    await vi.advanceTimersByTimeAsync(2 * HOUR_MS)
    expect(warn).not.toHaveBeenCalled()
    expect(existsSync(database)).toBe(false)
  })
})

describe('several processes', () => {
  it(
    'share one daily limit',
    async () => {
      const results = await Promise.all(
        ['10', '20', '30'].map(prefix => run(process.execPath, [worker, MODE.FLOOD, database, prefix, String(NOON)]))
      )

      expect(sumOf(results.map(({ stdout }) => Number(stdout)))).toBe(SHARED_LIMIT)
    },
    SLOW_TEST_MS
  )

  it(
    'can all start at once with a file that is not there yet',
    async () => {
      const starts = Array.from({ length: STARTING_TOGETHER }, () =>
        run(process.execPath, [worker, MODE.OPEN, database])
      )

      await expect(Promise.all(starts)).resolves.toHaveLength(STARTING_TOGETHER)
    },
    SLOW_TEST_MS
  )

  it(
    'remember a send whose process died, and do not repeat it',
    async () => {
      await expect(run(process.execPath, [worker, MODE.CRASH, database])).rejects.toMatchObject({
        signal: KILL_SIGNAL
      })

      const { otp, meta } = liveOtp({ database })

      await expect(otp.start(REQUEST)).resolves.toMatchObject({
        canEnterCode: true,
        status: DISPATCH_STATUS.UNKNOWN
      })

      await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.LIMITED })
      expect(meta.sent).toEqual([])
      await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, echoing(await dispatchId(otp)), UNSEEN_MESSAGE)
      await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.DELIVERED])
    },
    SLOW_TEST_MS
  )
})

describe('closing', () => {
  it('finishes a send, even one that still has to open the database', async () => {
    const { otp } = liveOtp()
    const started = startAt(otp)

    await otp.close()
    await expect(started).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
    await expect(startAt(otp)).rejects.toThrow(CLOSED)
    await expect(otp.ready()).rejects.toThrow(CLOSED)
  })
})
