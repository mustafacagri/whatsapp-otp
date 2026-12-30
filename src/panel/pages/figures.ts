import { leftOf, thresholdOf } from '../../codes/quota.ts'
import { PREVENTED_REASONS } from '../../shared/constants.ts'
import { sumOf } from '../../shared/numbers.ts'
import type { Stats } from '../../types.ts'
import { html, MARK, type Html } from '../layout/html.ts'
import { joined, NOTHING, outOf, type View } from '../view.ts'

const MAX_REASONS = 3

interface Figure {
  label: string
  value: string
  note: Html | string
}

const figure = ({ label, value, note }: Figure): Html => html`
  <div>
    <h2>${label}</h2>
    <strong>${value}</strong>
    <div class="small">${note}</div>
  </div>
`

/** What the messages cost, or how many there were when nobody gave a price. */
const costFigure = ({ t, money, number }: View, { estimatedCost, totals }: Stats): Figure => {
  const { accepted, rejected, withheld, unknown, delivered, verified } = totals

  if (estimatedCost === undefined)
    return {
      label: t('figure.sent'),
      value: number(accepted),
      note: joined([
        t('figure.sent.note', { count: rejected + withheld }),
        unknown > 0 && t('figure.sent.unanswered', { count: unknown })
      ])
    }

  const label = t('figure.cost')

  if (estimatedCost === null) return { label, value: NOTHING, note: t('figure.cost.missing') }

  const { amount, currency } = estimatedCost
  const each = verified > 0 && t('figure.cost.each', { price: money(amount / verified, currency) })

  return {
    label,
    value: money(amount, currency),
    note: joined([t('figure.cost.note', { delivered }), each])
  }
}

const allowanceFigure = (view: View, { today }: Stats): Figure => {
  const { t, clock } = view
  const { used, limit, resetsAt } = today
  const max = Math.max(limit, 1)

  return {
    label: t('allowance'),
    value: outOf(view, used, limit),
    note: html`
      <meter
        class="${thresholdOf(today) === null ? null : MARK.WARNING.tone}"
        min="0"
        max="${max}"
        value="${Math.min(used, max)}"
        aria-hidden="true"></meter>
      ${joined([t('allowance.left', { count: leftOf(used, limit) }), t('allowance.resets', { time: clock(resetsAt) })])}
    `
  }
}

/** Who asked and got no message, so that a limit that is too tight does not go unnoticed. */
const preventedFigure = ({ t, number }: View, { prevented }: Stats): Figure => {
  const reasons = PREVENTED_REASONS.filter(reason => prevented[reason] > 0)
    .toSorted((one, other) => prevented[other] - prevented[one])
    .slice(0, MAX_REASONS)
    .map(reason => [t(`prevented.${reason}`), number(prevented[reason])].join(': '))

  return {
    label: t('prevented'),
    value: number(sumOf(Object.values(prevented))),
    note: reasons.length === 0 ? t('prevented.none') : joined(reasons)
  }
}

export const figures = (view: View, report: Stats): Html => {
  const all = [costFigure(view, report), allowanceFigure(view, report), preventedFigure(view, report)]

  return html`
    <section class="card figures" aria-label="${view.t('figures')}">${all.map(figure)}</section>
  `
}
