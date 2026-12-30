import { describe, expect, it } from 'vitest'
import { CHECK_REASON, DISPATCH_STATUS } from '../../src/shared/constants.ts'
import { SECOND_MS } from '../../src/shared/time.ts'
import { ANYBODY, messageId, REQUEST } from '../helpers/fixtures.ts'
import {
  accepted,
  codeIn,
  freezeClock,
  heldSend,
  later,
  liveOtp,
  META_ERROR,
  QUICK_RESEND,
  refused,
  tokenOf
} from '../helpers/support.ts'

freezeClock()

/** Starts a code whose message stays on its way until it is answered, and a resend that begins meanwhile. */
const overlapping = async () => {
  const setup = liveOtp({ limits: QUICK_RESEND })
  const { otp } = setup
  const started = await heldSend(setup, () => otp.start(REQUEST))
  const token = tokenOf(await otp.start(REQUEST))

  later(QUICK_RESEND.resendAfterSeconds * SECOND_MS)

  const resent = await heldSend(setup, () => otp.resend({ ...ANYBODY, token }))

  return { ...setup, token, started, resent }
}

describe('two messages on their way at once', () => {
  it('close the code field when Meta refuses both', async () => {
    const { otp, meta, token, started, resent } = await overlapping()

    started.answer(refused(META_ERROR.UNDELIVERABLE))
    await started.sending
    resent.answer(refused(META_ERROR.UNDELIVERABLE))

    await expect(resent.sending).resolves.toMatchObject({ canEnterCode: false, status: DISPATCH_STATUS.REJECTED })
    await expect(otp.check({ token, code: codeIn(meta) })).resolves.toMatchObject({ reason: CHECK_REASON.INACTIVE })
  })

  it('keep it open when the first one arrived', async () => {
    const { started, resent } = await overlapping()

    started.answer(accepted(messageId(1)))
    await started.sending
    resent.answer(refused(META_ERROR.UNDELIVERABLE))

    await expect(resent.sending).resolves.toMatchObject({ canEnterCode: true, status: DISPATCH_STATUS.REJECTED })
  })
})
