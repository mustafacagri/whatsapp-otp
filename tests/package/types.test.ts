import { describe, expectTypeOf, it } from 'vitest'
import type { CheckResult, DispatchResult, ResendResult } from '../../src/index.ts'
import type { CHECK_REASON, DISPATCH_STATUS } from '../../src/shared/constants.ts'

type Accepted = typeof DISPATCH_STATUS.ACCEPTED

describe('an answer', () => {
  it('can be picked by its status or reason', () => {
    expectTypeOf<Extract<DispatchResult, { status: Accepted }>['token']>().toEqualTypeOf<string>()
    expectTypeOf<Extract<CheckResult, { reason: typeof CHECK_REASON.EXPIRED }>['verified']>().toEqualTypeOf<false>()
  })

  it('says for certain that a code can be typed after a second message went out', () => {
    expectTypeOf<Extract<ResendResult, { status: Accepted }>['canEnterCode']>().toEqualTypeOf<true>()

    expectTypeOf<
      Extract<ResendResult, { status: typeof DISPATCH_STATUS.LIMITED }>['canEnterCode']
    >().toEqualTypeOf<boolean>()
  })
})
