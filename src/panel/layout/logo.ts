import { html } from './html.ts'

/** A message with a check mark in it. */
export const LOGO = html`
  <svg class="logo" viewBox="0 0 32 32" aria-hidden="true">
    <path class="logo-bubble" d="M16 3a13 13 0 1 1-6.2 24.4L3.5 29l1.7-6A13 13 0 0 1 16 3z" />
    <path class="logo-check" d="M10.5 16.5l3.8 3.8 7.5-8" />
  </svg>
`
