import { problemTypeOf } from '../../codes/problems.ts'
import { ARRIVED } from '../../codes/received.ts'
import { FAILURE, THROTTLED, UNDELIVERABLE } from '../../meta/vocabulary.ts'
import { DELIVERY_STATE, VERIFICATION_STATE, WITHHELD_REASONS } from '../../shared/constants.ts'
import type { DeliveryState, Dispatch, Verification, VerificationState } from '../../types.ts'
import type { View } from '../view.ts'
import { badge, html, MARK, type Html, type Mark } from './html.ts'
import { ICON } from './icons.ts'

/** A sign beside each state, so that colour is never the only difference. */
const MARK_OF = {
  [VERIFICATION_STATE.VERIFIED]: MARK.GOOD,
  [VERIFICATION_STATE.PENDING]: MARK.OPEN,
  [VERIFICATION_STATE.EXPIRED]: MARK.OVER,
  [VERIFICATION_STATE.CANCELLED]: MARK.OVER,
  [VERIFICATION_STATE.EXHAUSTED]: MARK.WARNING,
  [VERIFICATION_STATE.REPORTED]: MARK.BAD
} as const satisfies Record<VerificationState, Mark>

const SENT: ReadonlySet<DeliveryState> = new Set([DELIVERY_STATE.ACCEPTED, DELIVERY_STATE.SENT])
const NO_ANSWER: ReadonlySet<string> = new Set([FAILURE.TIMEOUT, FAILURE.UNREADABLE])
export const UNSENT: ReadonlySet<DeliveryState> = new Set([DELIVERY_STATE.REJECTED, DELIVERY_STATE.WITHHELD])

/** With these alone, nothing arrives any more. */
const HOPELESS: ReadonlySet<DeliveryState> = new Set([...UNSENT, DELIVERY_STATE.FAILED])

/** Which of several messages tells most. One without an answer may still arrive, unlike one that failed. */
const MOST_TELLING_FIRST = [
  DELIVERY_STATE.READ,
  DELIVERY_STATE.DELIVERED,
  DELIVERY_STATE.SENT,
  DELIVERY_STATE.ACCEPTED,
  DELIVERY_STATE.UNKNOWN,
  DELIVERY_STATE.FAILED
] as const

export const mayArrive = ({ delivery }: Dispatch): boolean => !HOPELESS.has(delivery)

export const hasArrived = (delivery: DeliveryState): boolean => ARRIVED.has(delivery)

/** One tick for sent, two for delivered, coloured ones for read, as everybody knows them from their own chats. */
export const deliveryTicks = (delivery: DeliveryState): Html | null => {
  if (SENT.has(delivery)) return ICON.SENT

  if (!hasArrived(delivery)) return null

  return html`
    <span class="ticks ${delivery}">${ICON.ARRIVED}</span>
  `
}

export const stateBadge = ({ t }: View, state: VerificationState): Html => badge(MARK_OF[state], t(`state.${state}`))

/** Meta's error code in words, where we know what it means, and the code itself otherwise. */
export const reasonOf = ({ t }: View, errorCode: string): string => {
  const problem = problemTypeOf(errorCode)

  if (problem !== undefined) return t(`problem.${problem}`)

  if (WITHHELD_REASONS.has(errorCode)) return t('delivery.withheld')

  if (errorCode === FAILURE.NETWORK) return t('reason.network')

  if (NO_ANSWER.has(errorCode)) return t('result.unanswered')

  if (errorCode === UNDELIVERABLE) return t('reason.undeliverable')

  if (THROTTLED.has(errorCode)) return t('reason.throttled')

  return t('reason.other', { code: errorCode })
}

/** Only where there were several. One that was held back never became a message. */
export const messageCount = ({ t }: View, { dispatches }: Verification): string => {
  const count = dispatches.filter(({ delivery }) => delivery !== DELIVERY_STATE.WITHHELD).length

  return count > 1 ? t('delivery.count', { count }) : ''
}

/** The message that tells how it went: a later one that went less far does not undo an earlier one. */
export const tellingOf = (dispatches: readonly Dispatch[]): Dispatch | undefined =>
  MOST_TELLING_FIRST.map(state => dispatches.findLast(({ delivery }) => delivery === state)).find(Boolean) ??
  dispatches.at(-1)

/** Why no message arrived. */
export const failureOf = (view: View, { verifiedAt, dispatches }: Verification): string | undefined => {
  const errorCode = verifiedAt === null ? tellingOf(dispatches)?.errorCode : undefined

  return errorCode === undefined ? undefined : reasonOf(view, errorCode)
}
