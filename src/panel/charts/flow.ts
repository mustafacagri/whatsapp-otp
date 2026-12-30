import { DELIVERY_STATE, PERCENT, RESULT, VERIFICATION_STATES } from '../../shared/constants.ts'
import { sumOf } from '../../shared/numbers.ts'
import type { Outcome, Stats, VerificationState } from '../../types.ts'
import { html, percentOf, type Html } from '../layout/html.ts'
import { STEP, STEPS, type Step } from '../layout/journey.ts'
import { reasonOf } from '../layout/marks.ts'
import type { View } from '../view.ts'

/** How far a request got before it ended this way. */
const LAST_STEP = {
  [RESULT.REFUSED]: STEP.STARTED,
  [RESULT.UNANSWERED]: STEP.STARTED,
  [RESULT.UNDELIVERED]: STEP.ACCEPTED,
  [RESULT.SILENT]: STEP.ACCEPTED,
  [RESULT.UNUSED]: STEP.DELIVERED,
  [RESULT.WAITING]: STEP.DELIVERED,
  [RESULT.VERIFIED]: STEP.VERIFIED
} as const satisfies Record<Outcome['result'], Step>

/** Results whose reason says how far the request got. */
const HOW_FAR: ReadonlySet<Outcome['result']> = new Set([RESULT.WAITING, RESULT.UNANSWERED])

/** Without news from Meta nobody knows who got the message, so that step is left out. */
const STEPS_WITHOUT_NEWS = STEPS.filter(step => step !== STEP.DELIVERED)

/** The drawing's own units; the page stretches it. */
const DRAWING = { WIDTH: 388, HEIGHT: 300, BAND: 190, TURN: 37, ROUND: 71, GAP: 3 } as const
const THINNEST = 4
const WIDEST = 90

/** How many reasons fit under a step. */
const MAX_REASONS = 4

/** As the style sheet names them. */
const PIECE = { KEPT: 'kept', LOST: 'fall' } as const
const PIECES_GAP = 0.6
const STATES: ReadonlySet<string | null> = new Set(VERIFICATION_STATES)

const lastStep = ({ result, reason }: Outcome): Step =>
  HOW_FAR.has(result) && reason === DELIVERY_STATE.ACCEPTED ? STEP.ACCEPTED : LAST_STEP[result]

const heightOf = (part: number, whole: number): number =>
  part === 0 ? 0 : Math.max((part / whole) * DRAWING.BAND, THINNEST)

/** Those who go no further: they leave the band at its lower edge and fall. */
const fallOf = (top: number, height: number): string => {
  const { HEIGHT, TURN, ROUND } = DRAWING
  const width = Math.min(height, WIDEST)
  const [inner, outer] = [TURN + ROUND, TURN + ROUND + width]
  const bottom = top + height

  return [
    `M0 ${top}H${TURN}`,
    `C${outer} ${top} ${outer} ${bottom} ${outer} ${HEIGHT}`,
    `H${inner}`,
    `C${inner} ${bottom + ROUND / 2} ${inner} ${bottom} ${TURN} ${bottom}H0Z`
  ].join('')
}

const drawing = (staying: number, leaving: number, whole: number): Html => {
  const { WIDTH, HEIGHT, GAP } = DRAWING
  const height = heightOf(staying, whole)

  return html`
    <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" aria-hidden="true">
      <rect class="band" width="${WIDTH - GAP}" height="${height}" />
      ${
        leaving === 0
          ? null
          : html`
              <path class="${PIECE.LOST}" d="${fallOf(height, heightOf(leaving, whole))}" />
            `
      }
    </svg>
  `
}

const isState = (reason: string | null): reason is VerificationState => STATES.has(reason)

const reasonText = (view: View, { result, reason }: Outcome): string => {
  const { t } = view

  if (result === RESULT.SILENT || result === RESULT.UNANSWERED || result === RESULT.WAITING)
    return t(`result.${result}`)

  if (isState(reason)) return t(`state.${reason}`)

  return reason === null ? t('failures.unnamed') : reasonOf(view, reason)
}

/** Without news a message may have arrived after all. */
const lossText = ({ t }: View, step: Step, lost: readonly Outcome[], count: number): string => {
  if (step === STEP.STARTED) return t('flow.started.lost', { count })

  if (step === STEP.DELIVERED) return t('flow.delivered.lost', { count })

  return lost.every(({ result }) => result === RESULT.UNDELIVERED)
    ? t('flow.accepted.lost', { count })
    : t('flow.accepted.unsure', { count })
}

const lossNote = (view: View, step: Step, lost: readonly Outcome[], count: number): Html => {
  const { number } = view

  const reasons = lost.slice(0, MAX_REASONS).map(
    item => html`
      <li>
        <b>${number(item.times)}</b>
        ${reasonText(view, item)}
      </li>
    `
  )

  return html`
    <div class="lost">
      <strong>${lossText(view, step, lost, count)}</strong>
      <ul>
        ${reasons}
      </ul>
    </div>
  `
}

const speedNote = ({ t, duration }: View, { timeToVerify }: Stats): Html | null =>
  timeToVerify &&
  html`
    <div class="speed">
      <strong>${t('speed', { time: duration(timeToVerify.median) })}</strong>
      <svg aria-hidden="true">
        <rect class="most" width="100%" height="100%" rx="4" />
        <rect class="half" width="${percentOf(timeToVerify.median, timeToVerify.nineInTen)}" height="100%" rx="4" />
      </svg>
      <p>${t('speed.most', { time: duration(timeToVerify.nineInTen) })}</p>
    </div>
  `

/** The same in one bar, for screens with no room for the drawing. */
const flowBar = (verified: number, losses: readonly number[], started: number): Html => {
  const parts = [verified, ...losses.toReversed()].filter(Boolean)

  const pieces = parts.map((part, index) => {
    const width = (part / started) * PERCENT

    return html`
      <rect
        class="${index === 0 && verified > 0 ? PIECE.KEPT : PIECE.LOST}"
        x="${percentOf(sumOf(parts.slice(0, index)), started)}"
        width="${percentOf(Math.max(width - PIECES_GAP, PIECES_GAP), PERCENT)}"
        height="100%"
        rx="3" />
    `
  })

  return html`
    <svg class="flow-bar" aria-hidden="true">${pieces}</svg>
  `
}

/** Whether Meta's news covers these requests: some message is known to have arrived, or none is without news. */
const coversDelivery = (outcomes: readonly Outcome[], hasWebhook: boolean): boolean => {
  const ends = outcomes.map(outcome => ({ ...outcome, step: lastStep(outcome) }))

  return (
    ends.some(({ step, reason }) => step === STEP.DELIVERED || reason === DELIVERY_STATE.DELIVERED) ||
    (hasWebhook && ends.every(({ step, result }) => step !== STEP.ACCEPTED || result === RESULT.UNDELIVERED))
  )
}

/** The way from asking for a code to being verified, and where people leave it. */
export const flow = (view: View, report: Stats, hasWebhook: boolean): Html => {
  const { t, number, percent } = view
  const { outcomes, totals } = report
  const losses = outcomes.filter(({ result }) => result !== RESULT.VERIFIED)
  const shownSteps = coversDelivery(outcomes, hasWebhook) ? STEPS : STEPS_WITHOUT_NEWS

  const way = shownSteps.map(step => {
    const lost = losses.filter(outcome => lastStep(outcome) === step)

    return { step, lost, leaving: sumOf(lost.map(({ times }) => times)) }
  })

  const steps = way.map(({ step, lost, leaving }, index) => {
    const arriving = totals.started - sumOf(way.slice(0, index).map(before => before.leaving))

    return html`
      <li class="${step}">
        <span>${t(`flow.${step}`)}</span>
        <strong>${number(arriving)}</strong>
        <small>${step === STEP.STARTED ? null : percent(arriving, totals.started)}</small>
        ${drawing(arriving - leaving, leaving, totals.started)}
        ${leaving > 0 ? lossNote(view, step, lost, leaving) : null}
        ${step === STEP.VERIFIED ? speedNote(view, report) : null}
      </li>
    `
  })

  return html`
    ${flowBar(
      totals.verified,
      way.map(({ leaving }) => leaving),
      totals.started
    )}
    <ol class="flow" aria-label="${t('flow')}">
      ${steps}
    </ol>
  `
}
