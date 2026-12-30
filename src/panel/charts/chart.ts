import { DECIMAL, ROUTE } from '../../shared/constants.ts'
import type { Stats } from '../../types.ts'
import { html, percentOf, type Html } from '../layout/html.ts'
import { card, emptyNote, PART } from '../layout/parts.ts'
import { listLink, NO_FILTERS, pageLink, type View } from '../view.ts'
import { bucketsOf, unitFor, type Bucket } from './buckets.ts'

const MIN_CEILING = 2

/** How many dates fit under the bars. */
const MAX_DATES = 7

/** Dates that a phone has no room for side by side. */
const DENSE = 'dense'

/** How many bars leave room for numbers. */
const MAX_WITH_TEXT = 13

/** The least share of the chart's height a bar needs to have its rate written on it. */
const ROOM_FOR_TEXT = 0.12

/** What the two parts of a bar are called. */
const PART_TEXT = { VERIFIED: 'flow.verified', OPEN: 'chart.open' } as const
const BAR = { WHOLE: 'bar', UNFINISHED: 'bar unfinished' } as const

/** The top of the scale: a power of ten or an even multiple of one, so the line in the middle is a round number too. */
const ceilingOf = (max: number): number => {
  const power = DECIMAL ** Math.floor(Math.log10(Math.max(max, 1)))
  const step = max === power ? 1 : Math.ceil(max / power / 2) * 2

  return Math.max(MIN_CEILING, step * power)
}

/** One part of a bar. All of them stand on the ground, and a later one covers what is behind it. */
const segment = (part: string, value: number, ceiling: number): Html | null => {
  if (value === 0) return null

  return html`
    <rect
      class="${part}"
      width="100%"
      height="${percentOf(value, ceiling)}"
      y="${percentOf(ceiling - value, ceiling)}"
      rx="7" />
  `
}

const rateText = ({ percent }: View, { started, verified }: Bucket['counts'], ceiling: number): Html | null =>
  verified / ceiling < ROOM_FOR_TEXT
    ? null
    : html`
        <text class="rate" x="50%" y="100%" dy="-10">${percent(verified, started)}</text>
      `

/** A day leads to its verifications, a longer time to its own overview. */
const linkOf = (view: View, { period, isDay }: Bucket): string =>
  isDay ? listLink(view, NO_FILTERS, { period }) : pageLink(view, ROUTE.PANEL, { period })

const spanText = (view: View, { period, isDay, text }: Bucket): string =>
  isDay ? text : view.dates(period.from, period.to)

/** The table under the chart says the same to those who cannot point. */
const column = (view: View, bucket: Bucket, ceiling: number, hasTexts: boolean): Html => {
  const { t, number, percent } = view
  const { counts } = bucket
  const { started, verified } = counts

  const top = html`
    <text class="total" x="50%" y="${percentOf(ceiling - started, ceiling)}" dy="-7">${number(started)}</text>
  `

  const unfinished = html`
    <span>${t('chart.today')}</span>
  `

  return html`
    <a class="day" href="${linkOf(view, bucket)}" tabindex="-1">
      <svg class="${bucket.isUnfinished ? BAR.UNFINISHED : BAR.WHOLE}">
        ${segment(PART.OPEN, started, ceiling)}${segment(PART.VERIFIED, verified, ceiling)}
        ${
          hasTexts && started > 0
            ? html`
                ${top}${rateText(view, counts, ceiling)}
              `
            : null
        }
      </svg>
      <span class="tip">
        <strong>${spanText(view, bucket)}</strong>
        ${bucket.isUnfinished && bucket.isDay ? unfinished : null}
        <span>${t(PART_TEXT.VERIFIED)}: ${number(verified)} (${percent(verified, started)})</span>
        <span>${t(PART_TEXT.OPEN)}: ${number(started - verified)}</span>
      </span>
    </a>
  `
}

const hasRoomForText = (buckets: readonly Bucket[]): boolean => buckets.length <= MAX_WITH_TEXT

const labels = (buckets: readonly Bucket[]): Html[] => {
  const every = hasRoomForText(buckets) ? 1 : Math.ceil(buckets.length / MAX_DATES)

  return buckets.map(
    ({ text }, index) => html`
      <span>${(buckets.length - 1 - index) % every === 0 ? text : null}</span>
    `
  )
}

const legend = ({ t }: View): Html => html`
  <div class="legend">
    <span class="key ${PART.VERIFIED}">${t(PART_TEXT.VERIFIED)}</span>
    <span class="key ${PART.OPEN}">${t(PART_TEXT.OPEN)}</span>
  </div>
`

/** The same numbers for those who cannot see or point at the bars. */
const dataTable = (view: View, buckets: readonly Bucket[]): Html => {
  const { t, number } = view

  const rows = buckets.map(bucket => {
    const { started, verified, accepted } = bucket.counts

    return html`
      <tr>
        <th scope="row"><a href="${linkOf(view, bucket)}">${spanText(view, bucket)}</a></th>
        <td>${number(started)}</td>
        <td>${number(verified)}</td>
        <td>${number(accepted)}</td>
      </tr>
    `
  })

  return html`
    <details>
      <summary>${t('chart.table')}</summary>
      <div class="scroll" tabindex="0" role="region" aria-label="${t('chart.table')}">
        <table>
          <thead>
            <tr>
              <th scope="col">${t('period')}</th>
              <th scope="col">${t('flow.started')}</th>
              <th scope="col">${t(PART_TEXT.VERIFIED)}</th>
              <th scope="col">${t('figure.sent')}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </details>
  `
}

const bars = (view: View, buckets: readonly Bucket[]): Html => {
  const { number } = view
  const ceiling = ceilingOf(Math.max(...buckets.map(({ counts }) => counts.started)))
  const hasTexts = hasRoomForText(buckets)

  return html`
    <div class="chart" aria-hidden="true">
      <div class="scale">
        <span>${number(ceiling)}</span>
        <span>${number(ceiling / 2)}</span>
        <span>${number(0)}</span>
      </div>
      <div class="days">${buckets.map(bucket => column(view, bucket, ceiling, hasTexts))}</div>
      <div class="dates ${buckets.length > MAX_DATES && hasTexts ? DENSE : null}">${labels(buckets)}</div>
    </div>
    ${dataTable(view, buckets)}
  `
}

/** Requests, not messages: every verified one is also a requested one, so the parts of a bar add up. */
export const chartCard = (view: View, { days, totals }: Stats): Html => {
  const { t } = view
  const title = t(`chart.${unitFor(days.length)}`)

  if (totals.started === 0) return card(title, emptyNote(t('chart.empty'), t('list.hint')))

  return card(title, bars(view, bucketsOf(view, days)), { note: legend(view) })
}
