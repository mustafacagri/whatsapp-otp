import { LAST_DIGITS, MAX_REF_LENGTH } from '../../options/policy.ts'
import { frozenAt, type CurrentContext } from '../../options/settings.ts'
import { choicesIn, list } from '../../reports/list.ts'
import { calendarOf, isEverything, WHOLE_HISTORY, wholeRange, type Period } from '../../reports/period.ts'
import { VERIFICATION_STATES } from '../../shared/constants.ts'
import { sumOf } from '../../shared/numbers.ts'
import type { Range } from '../../shared/time.ts'
import type { ListOptions, VerificationPage } from '../../types.ts'
import { flag, html, type Html } from '../layout/html.ts'
import { CURRENT } from '../layout/menu.ts'
import { heldNote, pagination, pagingOf, shortPager } from '../layout/pagination.ts'
import { emptyNote } from '../layout/parts.ts'
import { noneYet, recordTable } from '../layout/table.ts'
import {
  CHECKED,
  FIRST_PAGE,
  hiddenFields,
  listLink,
  maskedNumber,
  NO_FILTERS,
  PARAMETER,
  purposeText,
  untilOf,
  type PanelQuery,
  type View
} from '../view.ts'
import { findRecord } from './record.ts'

const CHECKED_ATTRIBUTE = 'checked'
const SELECTED_ATTRIBUTE = 'selected'

const ASKED = [
  PARAMETER.SEARCH,
  PARAMETER.PURPOSE,
  PARAMETER.LANGUAGE,
  PARAMETER.REPORTED,
  PARAMETER.PAGE,
  PARAMETER.UNTIL
]

interface Filter {
  name: string
  label: string
  chosen: string
  values: readonly string[]
  textOf: (value: string) => string
}

interface Choices extends ReturnType<typeof choicesIn> {
  /** The last digits of the number that a link has led to. */
  last4: string
}

/** The list's filters, as `list()` takes them. The state is not among them: each has its own tab. */
const filtersOf = ({ search, ref, sameNumberAs, purpose, language, reported }: PanelQuery): ListOptions => ({
  ...(search && { search }),
  ...(ref && { ref }),
  ...(sameNumberAs && { sameNumberAs }),
  ...(purpose && { purpose }),
  ...(language && { language }),
  ...(reported && { reported })
})

const stateTabs = (view: View, query: PanelQuery, states: VerificationPage['states']): Html => {
  const { t, number } = view

  const tab = (state: PanelQuery['state'], text: string, times: number): Html => html`
    <a href="${listLink(view, query, { state })}" ${flag(CURRENT, state === query.state)}>
      ${text}
      <span>${number(times)}</span>
    </a>
  `

  // A state nobody is in would only take room, unless it is the one being looked at.
  const shown = VERIFICATION_STATES.filter(state => states[state] > 0 || state === query.state)

  return html`
    <nav class="tabs" aria-label="${t('column.state')}">
      ${tab(undefined, t('filter.all'), sumOf(Object.values(states)))}${shown.map(state => tab(state, t(`state.${state}`), states[state]))}
    </nav>
  `
}

/** Offers what there is to choose from, and nothing where there is no choice. */
const choice = ({ t }: View, { name, label, chosen, values, textOf }: Filter): Html | null => {
  const all = new Set(values)

  if (chosen !== '') all.add(chosen)

  if (all.size < 2 && chosen === '') return null

  const options = Array.from(
    all,
    value => html`
      <option value="${value}" ${flag(SELECTED_ATTRIBUTE, value === chosen)}>${textOf(value)}</option>
    `
  )

  return html`
    <label class="field">
      ${label}
      <select name="${name}">
        <option value="">${t('filter.all')}</option>
        ${options}
      </select>
    </label>
  `
}

/** What a link has led to, which stays until the reader wants any. */
const chosenOne = (label: string, value: string, href: string, clear: string): Html => html`
  <div class="field main">
    ${label}
    <p class="chosen">
      <b>${value}</b>
      <a href="${href}">${clear}</a>
    </p>
  </div>
`

/** By last digits or ref; or the one ref or number a link has led to. */
const searchFilter = (view: View, query: PanelQuery, last4: string): Html => {
  const { t } = view
  const { search, ref, sameNumberAs } = query

  if (sameNumberAs !== '')
    return chosenOne(
      t('column.person'),
      maskedNumber(last4),
      listLink(view, query, { sameNumberAs: '' }),
      t('filter.anyNumber')
    )

  if (ref !== '') return chosenOne(t('column.ref'), ref, listLink(view, query, { ref: '' }), t('filter.anyRef'))

  return html`
    <label class="field main">
      ${t('filter.search', { digits: LAST_DIGITS })}
      <input name="${PARAMETER.SEARCH}" type="search" maxlength="${MAX_REF_LENGTH}" value="${search}" />
    </label>
  `
}

const filterForm = (view: View, query: PanelQuery, choices: Choices, clear: Html | null): Html => {
  const { t } = view
  const { purpose, language, reported } = query

  const purposeFilter: Filter = {
    name: PARAMETER.PURPOSE,
    label: t('column.purpose'),
    chosen: purpose,
    values: choices.purposes,
    textOf: value => purposeText(view, value)
  }

  const languageFilter: Filter = {
    name: PARAMETER.LANGUAGE,
    label: t('column.language'),
    chosen: language,
    values: choices.languages,
    textOf: view.languageName
  }

  return html`
    <form method="get">
      ${hiddenFields(query, ASKED)}
      ${searchFilter(view, query, choices.last4)}${choice(view, purposeFilter)}${choice(view, languageFilter)}
      <label class="check">
        <input type="checkbox" name="${PARAMETER.REPORTED}" value="${CHECKED}" ${flag(CHECKED_ATTRIBUTE, reported)} />
        ${t('filter.reported')}
      </label>
      <button type="submit">${t('filter.apply')}</button>
      ${clear}
    </form>
  `
}

/** Why there is nothing to list: past the last page, no match, or nothing yet. */
const reasonForNone = (view: View, query: PanelQuery, isFiltered: boolean): Html => {
  const { t } = view
  const { page, period } = query

  if (page > FIRST_PAGE) return emptyNote(t('list.end'))

  if (!isFiltered) return noneYet(view)

  if (isEverything(period)) return emptyNote(t('list.noMatch'))

  return emptyNote(
    t('list.noMatchHere'),
    html`
      <a href="${listLink(view, query, { period: WHOLE_HISTORY })}">${t('list.searchAll')}</a>
    `
  )
}

const choicesFor = (context: CurrentContext, { sameNumberAs }: PanelQuery, range: Range): Choices => {
  const chosen = sameNumberAs === '' ? undefined : findRecord(context, sameNumberAs)

  return { ...choicesIn(context, range), last4: chosen?.last4 ?? '' }
}

/** Back to the whole list, for whoever has narrowed it. */
const clearLink = (view: View, { period, size }: PanelQuery): Html => html`
  <a class="quiet" href="${listLink(view, NO_FILTERS, { period, size })}">${view.t('filter.clear')}</a>
`

/** The whole history also has what is older than its first day and not deleted yet. */
const listedRange = (context: CurrentContext, period: Period): Range => {
  const range = wholeRange(calendarOf(context, period), context.now())

  return isEverything(period) ? { ...range, from: 0 } : range
}

export const records = (context: CurrentContext, view: View, query: PanelQuery): Html => {
  const { state, page, size: limit } = query
  const until = untilOf(view, query)

  // Later pages keep the days of the first one, even past midnight.
  const { from, to } = listedRange(frozenAt(context, until), query.period)
  const range = { from, to: Math.min(to, until + 1) }
  const filters = filtersOf(query)
  const isFiltered = state !== undefined || Object.keys(filters).length > 0

  const { items, total, states } = list(context, {
    ...filters,
    state,
    page,
    limit,
    since: range.from,
    until: range.to - 1
  })

  const hasRows = items.length > 0
  const paging = pagingOf(view, query, total)
  const held = heldNote(paging)

  const above = html`
    <div class="above">${held}${hasRows ? shortPager(paging) : null}</div>
  `

  return html`
    <section class="card list">
      ${stateTabs(view, query, states)}
      ${filterForm(view, query, choicesFor(context, query, range), isFiltered ? clearLink(view, query) : null)}
      ${hasRows || held !== null ? above : null}
      ${hasRows ? recordTable(view, query, items) : reasonForNone(view, query, isFiltered)}
      ${hasRows || page > FIRST_PAGE ? pagination(paging) : null}
    </section>
  `
}
