import { FIRST_PAGE, hiddenFields, listLink, PARAMETER, SIZES, untilOf, type PanelQuery, type View } from '../view.ts'
import { flag, html, type Html } from './html.ts'
import { ICON } from './icons.ts'
import { CURRENT } from './menu.ts'

/** Up to this many pages are all shown; more are shortened to as many places, so that the row keeps its width. */
const PLACES = 7

/** While the current page is this close to an end, that end is shown without a gap. */
const EDGE = 4
const GAP = '…'

interface Paging {
  view: View
  query: PanelQuery
  total: number
  /** The number of the last page. */
  last: number
  /** Rows after this moment are left out of every page but the first. */
  until: number
  linkTo: (page: number) => string
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, index) => from + index)

/** The pages to link to. `null` stands for the pages between, of which there are always at least two. */
const placesOf = (current: number, last: number): (number | null)[] => {
  if (last <= PLACES) return range(FIRST_PAGE, last)

  if (current <= EDGE) return [...range(FIRST_PAGE, EDGE + 1), null, last]

  if (current > last - EDGE) return [FIRST_PAGE, null, ...range(last - EDGE, last)]

  return [FIRST_PAGE, null, ...range(current - 1, current + 1), null, last]
}

export const pagingOf = (view: View, query: PanelQuery, total: number): Paging => {
  const until = untilOf(view, query)

  return {
    view,
    query,
    total,
    last: Math.max(Math.ceil(total / query.size), FIRST_PAGE),
    until,
    // The first page is always up to date; the others keep the rows they had when it was opened.
    linkTo: page => listLink(view, query, page === FIRST_PAGE ? {} : { page, until })
  }
}

const step = ({ last, linkTo }: Paging, page: number, icon: Html, label: string): Html =>
  page < FIRST_PAGE || page > last
    ? html`
        <span class="step" aria-hidden="true">${icon}</span>
      `
    : html`
        <a class="step" href="${linkTo(page)}" aria-label="${label}">${icon}</a>
      `

const previousStep = (paging: Paging): Html =>
  step(paging, Math.min(paging.query.page - 1, paging.last), ICON.BACK, paging.view.t('pages.previous'))

const nextStep = (paging: Paging): Html =>
  step(paging, paging.query.page + 1, ICON.FORWARD, paging.view.t('pages.next'))

/** Where the reader is and the way on, above the rows, so that nobody has to scroll for it. */
export const shortPager = (paging: Paging): Html => {
  const { view, query, total } = paging
  const { t } = view
  const first = (query.page - FIRST_PAGE) * query.size

  return html`
    <div class="short-pager">
      <span>
        ${
          first < total
            ? t('pages.range', {
                from: first + 1,
                to: Math.min(first + query.size, total),
                total
              })
            : null
        }
      </span>
      ${previousStep(paging)}${nextStep(paging)}
    </div>
  `
}

const placeLinks = ({ view, query, last, linkTo }: Paging): Html[] =>
  placesOf(query.page, last).map(page =>
    page === null
      ? html`
          <span>${GAP}</span>
        `
      : html`
          <a
            href="${linkTo(page)}"
            aria-label="${view.t('pages.page', { page })}"
            ${flag(CURRENT, page === query.page)}>
            ${view.number(page)}
          </a>
        `
  )

/** Only where not every page has a link. */
const jumpForm = ({ view, query, last, until }: Paging): Html | null => {
  if (last <= PLACES) return null

  return html`
    <form method="get" class="jump">
      ${hiddenFields({ ...query, until }, [PARAMETER.PAGE])}
      <label>
        ${view.t('pages.jump')}
        <input
          type="number"
          name="${PARAMETER.PAGE}"
          min="${FIRST_PAGE}"
          max="${last}"
          value="${Math.min(query.page, last)}"
          required />
      </label>
      <button type="submit">${view.t('pages.go')}</button>
    </form>
  `
}

const sizeLinks = ({ view, query }: Paging): Html => {
  const links = SIZES.map(
    size => html`
      <a href="${listLink(view, query, { size })}" ${flag(CURRENT, size === query.size)}>${view.number(size)}</a>
    `
  )

  return html`
    <nav class="sizes" aria-label="${view.t('pages.size')}">
      <span>${view.t('pages.size')}</span>
      ${links}
    </nav>
  `
}

export const pagination = (paging: Paging): Html => html`
  <div class="pagination">
    <nav class="pages" aria-label="${paging.view.t('pages')}">
      ${previousStep(paging)}${placeLinks(paging)}${nextStep(paging)}
    </nav>
    ${jumpForm(paging)}${sizeLinks(paging)}
  </div>
`

/** Says that newer rows are left out, and leads to them. */
export const heldNote = ({ view, query, linkTo }: Paging): Html | null => {
  if (query.until === undefined) return null

  return html`
    <p class="held">
      ${view.t('pages.held', { time: view.time(query.until) })}
      <a href="${linkTo(FIRST_PAGE)}">${view.t('pages.newest')}</a>
    </p>
  `
}
