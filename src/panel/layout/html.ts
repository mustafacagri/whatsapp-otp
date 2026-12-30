import { PERCENT } from '../../shared/constants.ts'

const ESCAPES = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#39;']
])

const UNSAFE = /[&<>"']/g

/** The marks of the dashboard. */
export const MARK = {
  GOOD: { sign: '✓', tone: 'good' },
  WARNING: { sign: '!', tone: 'warning' },
  BAD: { sign: '✕', tone: 'bad' },
  OPEN: { sign: '…', tone: 'plain' },
  OVER: { sign: '–', tone: 'plain' }
} as const satisfies Record<string, Mark>

/** Marks a field whose value was refused. */
export const INVALID = 'aria-invalid="true"'

type Part = Html | number | string | readonly (Html | string)[] | null | undefined

/** A colour and a sign that go together, so that colour is never the only difference. */
export interface Mark {
  sign: string
  tone: 'bad' | 'good' | 'plain' | 'warning'
}

/** Markup that is safe to place in a page. Plain strings are escaped when they enter it. */
export class Html {
  readonly value: string

  constructor(value: string) {
    this.value = value
  }
}

const escaped = (value: string): string => value.replaceAll(UNSAFE, character => ESCAPES.get(character) ?? '')

const render = (part: Part): string => {
  if (part === null || part === undefined) return ''

  if (part instanceof Html) return part.value

  if (typeof part === 'object') return part.map(render).join('')

  return escaped(String(part))
}

export const html = (strings: TemplateStringsArray, ...parts: Part[]): Html =>
  new Html(strings.map((text, index) => text + render(parts[index])).join(''))

/** The sign repeats, for the eye only, what the text beside it says. */
export const badge = ({ sign, tone }: Mark, text: string): Html => html`
  <span class="badge ${tone}">
    <span aria-hidden="true">${sign}</span>
    ${text}
  </span>
`

/** All of it, when the whole is nothing: a part cannot be smaller than that. */
export const percentOf = (part: number, whole: number): string =>
  `${(whole === 0 ? PERCENT : (part / whole) * PERCENT).toFixed(2)}%`

/** An attribute that is there only when it is set, such as `checked`. */
export const flag = (name: string, isSet: boolean): Html | null => (isSet ? new Html(name) : null)
