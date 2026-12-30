import { HOURS_PER_DAY } from '../../shared/time.ts'
import type { Stats } from '../../types.ts'
import { html, type Html } from '../layout/html.ts'
import { card, emptyNote } from '../layout/parts.ts'
import type { View } from '../view.ts'

/** As the style sheet names them. */
const DOT = { NONE: 'none', SOME: 'some', MOST: 'some most' } as const
const CELL = 20
const ROW = 34
const LARGEST = 9
const SMALLEST = 2.5
const EMPTY = 1
const PALEST = 0.35
const HOURS_BETWEEN_LABELS = 6
const HOURS = Array.from({ length: HOURS_PER_DAY }, (_, hour) => hour)

/** Both size and strength grow with the number, so the busy hours stand out from the usual ones. */
const between = (least: number, greatest: number, part: number): string =>
  (least + part * (greatest - least)).toFixed(2)

const dotClass = (times: number, most: number): string => {
  if (times === 0) return DOT.NONE

  return times === most ? DOT.MOST : DOT.SOME
}

const dotOf = (view: View, times: number, most: number, weekday: number, hour: number): Html => html`
  <circle
    class="${dotClass(times, most)}"
    fill-opacity="${times === 0 ? 1 : between(PALEST, 1, times / most)}"
    cx="${hour * CELL + CELL / 2}"
    cy="${weekday * ROW + ROW / 2}"
    r="${times === 0 ? EMPTY : between(SMALLEST, LARGEST, times / most)}">
    <title>${view.weekday(weekday)} ${view.hour(hour)} · ${view.number(times)}</title>
  </circle>
`

/** The same for those who cannot see the picture. */
const numbersTable = ({ t, weekday, hour, number }: View, byHour: Stats['byHour']): Html => {
  const headings = HOURS.map(
    at => html`
      <th scope="col">${hour(at)}</th>
    `
  )

  const rows = byHour.map(
    (row, day) => html`
      <tr>
        <th scope="row">${weekday(day)}</th>
        ${row.map(
          times => html`
            <td>${number(times)}</td>
          `
        )}
      </tr>
    `
  )

  return html`
    <div class="hidden">
      <table>
        <caption>${t('rhythm')}</caption>
        <thead>
          <tr>
            <td></td>
            ${headings}
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `
}

/** When people ask for codes: the time to watch, and the time to leave alone when changing something. */
export const rhythmCard = (view: View, { byHour }: Stats): Html => {
  const { t, weekday, hour } = view
  const most = Math.max(...byHour.flat())

  if (most === 0) return card(t('rhythm'), emptyNote(t('chart.empty')))

  const busiestDay = byHour.findIndex(hours => hours.includes(most))
  const busiestHour = byHour[busiestDay]?.indexOf(most) ?? 0
  const labels = HOURS.filter(at => at % HOURS_BETWEEN_LABELS === 0)

  return card(
    t('rhythm'),
    html`
      <p class="small">${t('rhythm.busiest', { day: weekday(busiestDay), hour: hour(busiestHour) })}</p>
      <div class="rhythm" aria-hidden="true">
        <div class="weekdays">
          ${byHour.map(
            (_, day) => html`
              <span>${weekday(day)}</span>
            `
          )}
        </div>
        <svg viewBox="0 0 ${HOURS_PER_DAY * CELL} ${byHour.length * ROW}">
          ${byHour.flatMap((row, day) => row.map((times, at) => dotOf(view, times, most, day, at)))}
        </svg>
        <div class="hours">
          ${labels.map(
            at => html`
              <span>${hour(at)}</span>
            `
          )}
        </div>
      </div>
      ${numbersTable(view, byHour)}
    `
  )
}
