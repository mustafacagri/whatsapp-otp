import {
  DELIVERY_STATE,
  DISPATCH_STATUS,
  RECEIPT_STATUS,
  RESULT,
  VERIFICATION_STATE,
  type ValueOf
} from '../../shared/constants.ts'
import type { Dispatch, Verification } from '../../types.ts'
import type { View } from '../view.ts'
import { html, type Html } from './html.ts'
import { failureOf, hasArrived, mayArrive, tellingOf, UNSENT } from './marks.ts'

/** The way from asking for a code to being verified. */
export const STEP = {
  STARTED: 'started',
  ACCEPTED: DISPATCH_STATUS.ACCEPTED,
  DELIVERED: RECEIPT_STATUS.DELIVERED,
  VERIFIED: RESULT.VERIFIED
} as const

export const STEPS = Object.values(STEP)

/** How a step went, as the style sheet names it; each also has a shape of its own. */
const NODE = { DONE: 'done', LOST: 'stop', OPEN: 'next', UNKNOWN: 'unsure', AHEAD: 'ahead' } as const
const GAP = 30
const EDGE = 8
const RADIUS = { [NODE.DONE]: 5, [NODE.OPEN]: 5, [NODE.UNKNOWN]: 5, [NODE.AHEAD]: 2.5 } as const

/** Half the size of the cross where the way ends. */
const ARM = 4

export type Step = ValueOf<typeof STEP>

type Node = ValueOf<typeof NODE>

const isAccepted = (dispatch: Dispatch): boolean =>
  dispatch.delivery !== DELIVERY_STATE.UNKNOWN && !UNSENT.has(dispatch.delivery)

const anyArrived = (dispatches: readonly Dispatch[]): boolean => dispatches.some(({ delivery }) => hasArrived(delivery))

/** How many steps are done. A right code proves the ones before it, whether Meta reported them or not. */
const doneIn = ({ verifiedAt, dispatches }: Verification): number => {
  if (verifiedAt !== null) return STEPS.length

  if (anyArrived(dispatches)) return STEPS.indexOf(STEP.DELIVERED) + 1

  return dispatches.some(isAccepted) ? STEPS.indexOf(STEP.ACCEPTED) + 1 : 1
}

/** What became of the first step that is not done. Where Meta said nothing, nobody knows. */
const nextNode = ({ state, dispatches }: Verification, done: number): Node => {
  if (!dispatches.some(mayArrive)) return NODE.LOST

  if (state === VERIFICATION_STATE.PENDING) return NODE.OPEN

  return STEPS[done] === STEP.VERIFIED ? NODE.LOST : NODE.UNKNOWN
}

const nodesOf = (item: Verification): Node[] => {
  const done = doneIn(item)

  return STEPS.map((_, index) => {
    if (index < done) return NODE.DONE

    return index === done ? nextNode(item, done) : NODE.AHEAD
  })
}

const nodeMark = (node: Node, index: number): Html => {
  const x = EDGE + index * GAP

  if (node === NODE.LOST)
    return html`
      <path class="${node}" d="M${x - ARM} ${EDGE - ARM}l${2 * ARM} ${2 * ARM}m0 -${2 * ARM}l-${2 * ARM} ${2 * ARM}" />
    `

  return html`
    <circle class="${node}" cx="${x}" cy="${EDGE}" r="${RADIUS[node]}" />
  `
}

/** The whole way in the space of a word; the text beside it says the same. */
export const track = (item: Verification): Html => {
  const nodes = nodesOf(item)
  const end = EDGE + (nodes.length - 1) * GAP
  const reached = EDGE + (nodes.filter(node => node === NODE.DONE).length - 1) * GAP

  return html`
    <svg class="track" width="${end + EDGE}" height="${2 * EDGE}" aria-hidden="true">
      <path class="${NODE.AHEAD}" d="M${EDGE} ${EDGE}H${end}" />
      <path class="${NODE.DONE}" d="M${EDGE} ${EDGE}H${reached}" />
      ${nodes.map((node, index) => nodeMark(node, index))}
    </svg>
  `
}

/** News that came after the code was typed does not tell when the step before was reached. */
const timesOf = ({ createdAt, verifiedAt, dispatches }: Verification): Record<Step, number | null> => {
  const reachedAt = (times: readonly (number | null)[]): number | null => {
    const known = times.filter(time => time !== null).filter(time => time <= (verifiedAt ?? time))

    // A later message may arrive before an earlier one.
    return known.length === 0 ? null : Math.min(...known)
  }

  return {
    [STEP.STARTED]: createdAt,
    [STEP.ACCEPTED]: reachedAt(dispatches.map(({ acceptedAt }) => acceptedAt)),
    [STEP.DELIVERED]: reachedAt(dispatches.map(({ deliveredAt }) => deliveredAt)),
    [STEP.VERIFIED]: verifiedAt
  }
}

/** Why the way ends where it does. */
const endingOf = (view: View, item: Verification): string => {
  const { state, dispatches } = item
  const telling = tellingOf(dispatches)
  const failure = failureOf(view, item)

  if (failure !== undefined) return failure

  return telling === undefined || mayArrive(telling) ? view.t(`state.${state}`) : view.t(`delivery.${telling.delivery}`)
}

/** The same way over the whole page, with the time of every step. */
export const journey = (view: View, item: Verification): Html => {
  const { t, seconds } = view
  const times = timesOf(item)
  const nodes = nodesOf(item)
  const ending = endingOf(view, item)

  const steps = STEPS.map((step, index) => {
    const node = nodes[index] ?? NODE.AHEAD
    const at = times[step]
    const time = node === NODE.DONE && at !== null ? seconds(at) : null

    return html`
      <li class="${node}">
        <strong>${t(`flow.${step}`)}</strong>
        <span class="hidden">${t(`node.${node}`)}</span>
        <span>${node === NODE.LOST ? ending : time}</span>
      </li>
    `
  })

  return html`
    <ol class="journey">
      ${steps}
    </ol>
  `
}
