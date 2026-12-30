import { html, Html } from './html.ts'

/** The parts of a bar, as the style sheet names them. */
export const PART = { VERIFIED: 'done', OPEN: 'open' } as const
const CODE_MARK = '`'

interface Fact {
  name: string
  value: Html | string
}

export const card = (title: string, body: Html, { note }: { note?: Html } = {}): Html => html`
  <section class="card">
    <div class="head">
      <h2>${title}</h2>
      ${note}
    </div>
    ${body}
  </section>
`

export const emptyNote = (title: string, hint: Html | string | null = null): Html => html`
  <div class="empty">
    <strong>${title}</strong>
    <span>${hint}</span>
  </div>
`

/** Without the room around it, so that a full stop can follow. */
const codeTag = (text: string): Html => {
  const { value } = html`
    <code>${text}</code>
  `

  return new Html(value.trim())
}

/** A text in which a word between backticks is something to type or look for. */
export const withCode = (text: string): Html => {
  const parts = text.split(CODE_MARK).map((part, index) => (index % 2 === 0 ? part : codeTag(part)))

  return html`
    <span>${parts}</span>
  `
}

export const factList = (facts: readonly Fact[]): Html => {
  const rows = facts.map(
    ({ name, value }) => html`
      <dt>${name}</dt>
      <dd>${value}</dd>
    `
  )

  return html`
    <dl class="facts">${rows}</dl>
  `
}
