import { FAILURE } from '../../meta/vocabulary.ts'
import { VERIFICATION_STATE } from '../../shared/constants.ts'
import type { Verification } from '../../types.ts'
import { joined, maskedNumber, NOTHING, purposeText, recordLink, type PanelQuery, type View } from '../view.ts'
import { html, type Html } from './html.ts'
import { track } from './journey.ts'
import { failureOf, messageCount, tellingOf } from './marks.ts'
import { emptyNote } from './parts.ts'

/** How a report stands beside a right code: one that came later, or was noted before. */
const REPORTED = { BEFORE: 'state.reported', AFTER: 'state.reportedLater' } as const
const COLUMNS = ['person', 'journey', 'purpose', 'took', 'time'] as const

/** What the drawing and the state do not say. */
const notesOf = (view: View, item: Verification): string => {
  const { t } = view
  const { state, reportedAt, verifiedAt, failedAttempts, dispatches } = item
  const isVerified = state === VERIFICATION_STATE.VERIFIED
  const telling = tellingOf(dispatches)

  const notes = [
    !isVerified && telling !== undefined && telling.errorCode !== FAILURE.NETWORK && t(`delivery.${telling.delivery}`),
    failureOf(view, item),
    failedAttempts > 0 && t('state.misses', { count: failedAttempts }),
    messageCount(view, item),
    isVerified && reportedAt !== null && t(reportedAt > (verifiedAt ?? 0) ? REPORTED.AFTER : REPORTED.BEFORE)
  ]

  return joined(notes)
}

const rowOf = (view: View, query: PanelQuery, item: Verification): Html => {
  const { id, last4, ref, purpose, language, state, createdAt, verifiedAt } = item

  return html`
    <tr>
      <td data-column="person">
        <a href="${recordLink(view, query, id)}">${maskedNumber(last4)}</a>
        <small>${ref}</small>
      </td>
      <td data-column="journey">
        <div class="way">
          ${track(item)}
          <div>
            ${view.t(`state.${state}`)}
            <small>${notesOf(view, item)}</small>
          </div>
        </div>
      </td>
      <td data-column="purpose">
        ${purposeText(view, purpose)}
        <small>${view.languageName(language)}</small>
      </td>
      <td data-column="took">${verifiedAt === null ? NOTHING : view.duration(verifiedAt - createdAt)}</td>
      <td data-column="time">${view.clock(createdAt)}</td>
    </tr>
  `
}

/** The rows of one day under its date, which they then need not repeat. */
const dayGroup = (view: View, query: PanelQuery, day: string, items: readonly Verification[]): Html => html`
  <tbody>
    <tr class="date">
      <th scope="rowgroup" colspan="${COLUMNS.length}">${day}</th>
    </tr>
    ${items.map(item => rowOf(view, query, item))}
  </tbody>
`

export const noneYet = ({ t }: View): Html => emptyNote(t('list.empty'), t('list.hint'))

/** Verifications in rows; each leads to its own page, which leads back to the list as `query` narrows it. */
export const recordTable = (view: View, query: PanelQuery, items: readonly Verification[]): Html => {
  const { t } = view
  const days = Map.groupBy(items, item => view.dayOf(item.createdAt))

  const headings = COLUMNS.map(
    column => html`
      <th scope="col" data-column="${column}">${t(`column.${column}`)}</th>
    `
  )

  return html`
    <table class="records">
      <thead>
        <tr>${headings}</tr>
      </thead>
      ${Array.from(days, ([day, rows]) => dayGroup(view, query, day, rows))}
    </table>
  `
}
