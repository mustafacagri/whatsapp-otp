import { html, type Html } from './html.ts'

const icon = (shape: Html): Html => html`
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${shape}</svg>
`

/** Drawn as lines, in the colour of the text beside them. */
export const ICON = {
  ARRIVED: icon(html`
    <path d="M1 13l4 4L15 7M10 16l1 1L21 7" />
  `),
  BACK: icon(html`
    <path d="M15 5l-7 7 7 7" />
  `),
  CALENDAR: icon(html`
    <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
  `),
  FORWARD: icon(html`
    <path d="M9 5l7 7-7 7" />
  `),
  HEALTH: icon(html`
    <path d="M2 12h5l3-8 4 16 3-8h5" />
  `),
  LANGUAGE: icon(html`
    <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
  `),
  LEAVE: icon(html`
    <path d="M14 4h5v16h-5M4 12h11M11 8l4 4-4 4" />
  `),
  MOON: icon(html`
    <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
  `),
  OPEN: icon(html`
    <path d="M7 10l5 5 5-5" />
  `),
  OVERVIEW: icon(html`
    <path d="M4 20V11M10 20V4M16 20v-6M22 20H2" />
  `),
  PAUSE: icon(html`
    <path d="M8 5v14M16 5v14" />
  `),
  RECORDS: icon(html`
    <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
  `),
  REFRESH: icon(html`
    <path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7" />
  `),
  SENT: icon(html`
    <path d="M5 13l4 4L19 7" />
  `),
  SETTINGS: icon(html`
    <path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4" />
  `),
  SUN: icon(html`
    <path
      d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  `)
} as const
