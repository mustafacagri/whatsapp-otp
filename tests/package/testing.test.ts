import { afterEach, describe, expect, it, vi } from 'vitest'
import { LIFETIME_MS } from '../../src/options/policy.ts'
import { CHECK_REASON, DISPATCH_STATUS, METHOD, WITHHELD } from '../../src/shared/constants.ts'
import { createTestWhatsAppOtp, type TestMessage, type TestOptions } from '../../src/testing.ts'
import { OTHER_PHONE, SECRET } from '../helpers/fixtures.ts'
import { BROKEN, DATABASE_FILE, META_ERROR, NOON, silenced, startAt } from '../helpers/support.ts'

const NODE_ENV = 'NODE_ENV'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('test mode', () => {
  it('hands the code to onCode and expires it on a clock the test holds', async () => {
    const messages: TestMessage[] = []
    let now = NOON

    const otp = createTestWhatsAppOtp({
      onCode: message => {
        messages.push(message)
      },
      now: () => now
    })

    const started = await startAt(otp)

    await startAt(otp, OTHER_PHONE)

    const [used, unused] = messages

    expect(started).toMatchObject({ status: DISPATCH_STATUS.ACCEPTED, token: used?.token })

    await expect(otp.check({ token: used?.token ?? '', code: used?.code ?? '' })).resolves.toMatchObject({
      verified: true
    })

    now += LIFETIME_MS

    await expect(otp.check({ token: unused?.token ?? '', code: unused?.code ?? '' })).resolves.toEqual({
      verified: false,
      reason: CHECK_REASON.EXPIRED
    })
  })

  it.each([
    [{ status: DISPATCH_STATUS.UNKNOWN } as const, 1, true],
    [{ status: DISPATCH_STATUS.REJECTED, errorCode: String(META_ERROR.UNDELIVERABLE) } as const, 0, false]
  ])('simulates %j', async (answer, delivered, canEnterCode) => {
    const onCode = vi.fn()
    const otp = createTestWhatsAppOtp({ onCode, simulate: () => answer })

    await expect(startAt(otp)).resolves.toMatchObject({ ...answer, canEnterCode })
    expect(onCode).toHaveBeenCalledTimes(delivered)
  })

  it('does not know what became of a code that onCode failed to take', async () => {
    const warn = silenced('warn')

    const otp = createTestWhatsAppOtp({
      onCode: () => {
        throw new Error(BROKEN)
      }
    })

    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.UNKNOWN })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('refuses to exist in production', () => {
    vi.stubEnv(NODE_ENV, 'production')
    expect(() => createTestWhatsAppOtp({ onCode: () => {} })).toThrow(NODE_ENV)
  })
})

describe('a mistake in a test', () => {
  it('refuses a simulated errorCode that the package reserves for itself', async () => {
    const otp = createTestWhatsAppOtp({
      onCode: () => {},
      simulate: () => ({ status: DISPATCH_STATUS.REJECTED, errorCode: WITHHELD.STOPPED })
    })

    await expect(startAt(otp)).rejects.toThrow(WITHHELD.STOPPED)
  })

  it.each([
    [{ secret: null }, '`secret` is required'],
    [{ inboundNumber: null }, '`inboundNumber` is required'],
    [{ database: null }, '`database` is required']
  ])('takes no `null`: %o', (nothing, complaint) => {
    const options = { methods: [METHOD.INBOUND], secret: SECRET, ...nothing } as unknown as TestOptions

    expect(() => createTestWhatsAppOtp(options)).toThrow(complaint)
  })

  it.each([undefined, null])('needs a secret for a file, which could not be opened again without it: %s', secret => {
    const options = { onCode: () => {}, database: DATABASE_FILE, secret } as unknown as TestOptions

    expect(() => createTestWhatsAppOtp(options)).toThrow('fixed `secret`')
  })
})
