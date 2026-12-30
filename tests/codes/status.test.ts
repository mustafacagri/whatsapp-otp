import { describe, expect, it } from 'vitest'
import { LIFETIME_MS } from '../../src/options/policy.ts'
import { DELIVERY_STATE, DISPATCH_STATUS, RECEIPT_STATUS, VERIFICATION_STATE } from '../../src/shared/constants.ts'
import { MINUTE_MS } from '../../src/shared/time.ts'
import { ANYBODY } from '../helpers/fixtures.ts'
import {
  codeIn,
  freezeClock,
  later,
  META_ERROR,
  NOON,
  refused,
  startedOtp,
  tellerOf,
  UNDELIVERED
} from '../helpers/support.ts'

const EXPIRES_AT = NOON + LIFETIME_MS

freezeClock()

describe('status', () => {
  it("tells the visitor's page that WhatsApp could not deliver", async () => {
    const { otp, token } = await startedOtp()

    await expect(otp.status({ token })).resolves.toEqual({
      state: VERIFICATION_STATE.PENDING,
      delivery: DELIVERY_STATE.ACCEPTED,
      expiresAt: EXPIRES_AT
    })

    await tellerOf(otp)(RECEIPT_STATUS.FAILED, UNDELIVERED)

    await expect(otp.status({ token })).resolves.toEqual({
      state: VERIFICATION_STATE.PENDING,
      delivery: DELIVERY_STATE.FAILED,
      errorCode: String(META_ERROR.UNDELIVERABLE),
      expiresAt: EXPIRES_AT
    })
  })

  it('speaks of the latest message', async () => {
    const { otp, meta, token } = await startedOtp()

    later(MINUTE_MS)
    meta.answers.push(() => refused(META_ERROR.PAYMENT))
    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ status: DISPATCH_STATUS.REJECTED })
    await expect(otp.status({ token })).resolves.toMatchObject({ delivery: DELIVERY_STATE.REJECTED })
  })

  it('follows the code, and knows nothing of another purpose or id', async () => {
    const { otp, meta, token } = await startedOtp()

    await otp.check({ token, code: codeIn(meta) })
    await expect(otp.status({ token })).resolves.toMatchObject({ state: VERIFICATION_STATE.VERIFIED })
    await expect(otp.status({ token, purpose: 'other' })).resolves.toBeNull()
    await expect(otp.status({ token: 'not-an-id' })).resolves.toBeNull()
  })
})
