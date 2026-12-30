import { describe, expect, it, vi } from 'vitest'
import { StorageBusyError, type WhatsAppOtp } from '../../src/index.ts'
import { DISPATCH_STATUS, HTTP_STATUS, RECEIPT_STATUS } from '../../src/shared/constants.ts'
import { MINUTE_MS, nextUtcDay, SECOND_MS } from '../../src/shared/time.ts'
import { Database } from '../../src/storage/database.ts'
import { ANY_MESSAGE, ANYBODY, messageId } from '../helpers/fixtures.ts'
import {
  accepted,
  codeIn,
  freezeClock,
  hook,
  later,
  liveOtp,
  meetLock,
  META_ERROR,
  refused,
  rival,
  silenced,
  startAt,
  statusBody,
  statusOf,
  temporaryDatabases,
  tokenOf,
  type Changes
} from '../helpers/support.ts'

freezeClock()

const temporaryDatabase = temporaryDatabases()

/** An instance that is ready, on a database of its own, with a rival for it. */
const rivalled = async (options: Changes = {}) => {
  const database = temporaryDatabase()
  const setup = liveOtp({ ...options, database })

  await setup.otp.ready()

  return { ...setup, other: rival(database) }
}

/** Sends, and locks the database before Meta's answer is stored. */
const startedLocked = async (options: Changes = {}) => {
  const { otp, meta, other } = await rivalled(options)

  meta.answers.push(() => {
    other.lock()

    return accepted(messageId(1))
  })

  const started = await startAt(otp)

  other.close()

  return { otp, meta, started }
}

describe('a locked database', () => {
  it('sends nothing when the lock never frees, and works again afterwards', async () => {
    const { otp, meta, other } = await rivalled()

    other.lock()

    await expect(startAt(otp)).rejects.toBeInstanceOf(StorageBusyError)

    await expect(statusOf(otp, hook(statusBody(ANY_MESSAGE, RECEIPT_STATUS.SENT)))).resolves.toBe(
      HTTP_STATUS.UNAVAILABLE
    )

    expect(meta.sent).toEqual([])
    other.close()
    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })

  it('still tells what Meta answered when that could not be stored', async () => {
    const log = silenced()
    const { otp, meta, started } = await startedLocked()

    expect(started).toMatchObject({ canEnterCode: true, status: DISPATCH_STATUS.ACCEPTED })
    expect(log).toHaveBeenCalledTimes(1)

    await expect(otp.check({ token: tokenOf(started), code: codeIn(meta) })).resolves.toMatchObject({
      verified: true
    })
  })
})

/** Resends, and locks the database after `meanwhile`, before Meta's answer is stored. */
const resendLocked = async (answer: Response, meanwhile: (otp: WhatsAppOtp, token: string) => Promise<unknown>) => {
  const { otp, meta, other } = await rivalled()
  const token = tokenOf(await startAt(otp))

  later(MINUTE_MS)

  meta.answers.push(async () => {
    await meanwhile(otp, token)
    other.lock()

    return answer
  })

  const resent = await otp.resend({ ...ANYBODY, token })

  other.close()

  return resent
}

describe('an answer that could not be stored', () => {
  it('does not offer a code that was cancelled meanwhile', async () => {
    const log = silenced()
    const resent = await resendLocked(accepted(messageId(2)), (otp, token) => otp.cancel({ token }))

    expect(resent).toEqual({ canEnterCode: false, status: DISPATCH_STATUS.INACTIVE })
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('still tells that Meta refused', async () => {
    const log = silenced()
    const resent = await resendLocked(refused(META_ERROR.UNDELIVERABLE), () => Promise.resolve())

    expect(resent).toMatchObject({ status: DISPATCH_STATUS.REJECTED, errorCode: String(META_ERROR.UNDELIVERABLE) })
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('tells how long the number has to wait all the same', async () => {
    const log = silenced()
    const { otp, started } = await startedLocked({ dailySendLimit: 1 })

    await otp.close()
    expect(started).toMatchObject({ retryAfterSeconds: (nextUtcDay(Date.now()) - Date.now()) / SECOND_MS })
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('offers no code field for a refused resend when no message can have arrived', async () => {
    const { otp, meta } = liveOtp()
    const log = silenced()

    meta.answers.push(
      () => refused(META_ERROR.UNDELIVERABLE),
      () => {
        vi.spyOn(Database.prototype, 'write').mockImplementationOnce(meetLock)

        return refused(META_ERROR.UNDELIVERABLE)
      }
    )

    const token = tokenOf(await startAt(otp))

    later(MINUTE_MS)

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({
      canEnterCode: false,
      status: DISPATCH_STATUS.REJECTED
    })

    expect(log).toHaveBeenCalledTimes(1)
  })
})
