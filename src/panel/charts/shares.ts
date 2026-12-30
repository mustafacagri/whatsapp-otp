import { DEFAULT_PURPOSE } from '../../options/settings.ts'
import type { Share, Stats } from '../../types.ts'
import { html, percentOf, type Html } from '../layout/html.ts'
import { emptyNote, PART, withCode } from '../layout/parts.ts'
import { listLink, NO_FILTERS, purposeText, type PanelQuery, type View } from '../view.ts'

/** The share of the usual rate below which a purpose or language stands out. */
const CLEARLY_WORSE = 0.85

interface NamedLink {
  label: string
  href: string
}

/** Whether one purpose or language does clearly worse than all of them together. */
const isBehind = ({ verified, started }: Share, { totals }: Stats): boolean =>
  verified / started < (totals.verified / totals.started) * CLEARLY_WORSE

/** As long as it is frequent, and filled as far as it succeeds. */
const shareBar = ({ started, verified }: Share, most: number): Html => html`
  <svg class="share-bar" aria-hidden="true">
    <rect class="${PART.OPEN}" width="${percentOf(started, most)}" height="100%" rx="6" />
    <rect class="${PART.VERIFIED}" width="${percentOf(verified, most)}" height="100%" rx="6" />
  </svg>
`

const shareRows = (
  { t, percent }: View,
  report: Stats,
  shares: readonly Share[],
  nameOf: (name: string) => NamedLink
): Html => {
  const most = Math.max(...shares.map(({ started }) => started))

  const behind = html`
    <em>${t('shares.behind')}</em>
  `

  const rows = shares.map(share => {
    const { name, started, verified } = share
    const { label, href } = nameOf(name)

    return html`
      <li>
        <a href="${href}">${label}</a>
        <strong>${percent(verified, started)}</strong>
        ${shareBar(share, most)}
        <small>${t('headline.note', { verified, started })} ${isBehind(share, report) ? behind : null}</small>
      </li>
    `
  })

  return html`
    <ul class="shares">
      ${rows}
    </ul>
  `
}

/** How well each purpose does, or what a purpose is when the app has not named any. */
const purposesPart = (view: View, query: PanelQuery, report: Stats): Html => {
  const { t } = view
  const { purposes } = report
  const isNamed = purposes.some(({ name }) => name !== DEFAULT_PURPOSE)

  const nameOf = (purpose: string): NamedLink => ({
    label: purposeText(view, purpose),
    href: listLink(view, NO_FILTERS, { period: query.period, purpose })
  })

  return html`
    <div>
      <h2>${t('purposes')}</h2>
      ${isNamed ? shareRows(view, report, purposes, nameOf) : null}
      <p class="small">${withCode(isNamed ? t('purposes.note') : t('purposes.hint'))}</p>
    </div>
  `
}

const languagesPart = (view: View, query: PanelQuery, report: Stats): Html => {
  const { t, languageName } = view

  const nameOf = (language: string): NamedLink => ({
    label: languageName(language),
    href: listLink(view, NO_FILTERS, { period: query.period, language })
  })

  return html`
    <div>
      <h2>${t('languages')}</h2>
      ${report.languages.length === 0 ? emptyNote(t('chart.empty')) : shareRows(view, report, report.languages, nameOf)}
    </div>
  `
}

export const sharesCard = (view: View, query: PanelQuery, report: Stats): Html => html`
  <section class="card halves">${purposesPart(view, query, report)}${languagesPart(view, query, report)}</section>
`
