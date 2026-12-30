import { describe, expect, it, vi } from 'vitest'
import { DISPATCH_STATUS } from '../../src/shared/constants.ts'
import { DAY_MS } from '../../src/shared/time.ts'
import { Database } from '../../src/storage/database.ts'
import { ANYBODY, CUSTOMER, messageId, PHONE, REQUEST } from '../helpers/fixtures.ts'
import {
  accepted,
  freezeClock,
  later,
  liveOtp,
  LOCKED,
  meetLock,
  rival,
  rowsOf,
  startAt,
  temporaryDatabases
} from '../helpers/support.ts'

const MOST_TURNS = 12

/** How many turns of the event queue an erasure comes later than the send it overlaps with. */
const TURNS = Array.from({ length: MOST_TURNS }, (_, index) => index)

freezeClock()

const temporaryDatabase = temporaryDatabases()

const afterTurns = async (turns: number): Promise<void> => {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve()
}

describe('a message that leaves', () => {
  it.each(TURNS)('tells nothing about a person whose erasure %i turns later was already stored', async turns => {
    const database = temporaryDatabase()
    const { otp, meta } = liveOtp({ database })

    await otp.ready()

    const rowsAtSend: unknown[] = []

    meta.fetcher.mockImplementation(() => {
      rowsAtSend.push(...rowsOf(database, 'SELECT 1 FROM verification'))

      return Promise.resolve(accepted(messageId(1)))
    })

    const started = otp.start({ ...ANYBODY, to: PHONE, ref: CUSTOMER })

    await afterTurns(turns)
    await Promise.all([started, otp.erase({ ref: CUSTOMER })])
    await otp.close()
    expect(rowsAtSend).toHaveLength(meta.fetcher.mock.calls.length)
  })

  it('lets no other process erase or stop anything while a message leaves', async () => {
    const database = temporaryDatabase()
    const { otp, meta } = liveOtp({ database })

    await otp.ready()

    const other = rival(database)
    const attempt = vi.fn(other.lock)

    meta.fetcher.mockImplementation(() => {
      expect(attempt).toThrow(LOCKED)

      return Promise.resolve(accepted(messageId(1)))
    })

    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
    expect(attempt).toHaveBeenCalledTimes(1)
    other.close()
    await otp.close()
  })
})

describe('a code that cannot be read again before its send', () => {
  it('is not sent, and the same request can send later', async () => {
    let isLocked = true

    // The last code of the day is announced between the reservation and the send.
    const { otp, meta } = liveOtp({
      dailySendLimit: 1,
      onProblem: () => {
        if (isLocked) vi.spyOn(Database.prototype, 'get').mockImplementationOnce(meetLock)

        isLocked = false
      }
    })

    await expect(otp.start(REQUEST)).rejects.toThrow(LOCKED)
    expect(meta.sent).toEqual([])
    // Nobody stopped anything, so the dashboard must not say so.
    await expect(otp.stats()).resolves.toMatchObject({ totals: { withheld: 1 }, prevented: { paused: 0 } })
    later(DAY_MS)
    await expect(otp.start(REQUEST)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })
})
