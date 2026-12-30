import {
  DEFAULT_API_VERSION,
  DEFAULT_TIMEOUT_MS,
  explanationIn,
  GRAPH_HOST,
  graphUrl,
  jsonHeaders,
  jsonOf,
  NO_REDIRECT,
  TIMEOUT_ERROR
} from '../meta/vocabulary.ts'
import { HTTP_METHOD, HTTP_STATUS } from '../shared/constants.ts'
import { causeCodeOf, isRecord, text, type Json } from '../shared/guards.ts'

/** What only a `fetch` of your own answers with. */
const NO_STATUS = 0
const PAGE_SIZE = '100'

/** More pages than any account has; it only stops a cursor that never ends. */
const MAX_PAGES = 50

interface Answered {
  ok: true
  body: Json
}

export interface Unanswered {
  ok: false
  reason: string
  /** Meta's error code, when it gave a reason. */
  code?: string
  /** `false` when Meta clearly refused; `true` when the request may still have worked. */
  uncertain: boolean
}

type Reply = Answered | Unanswered

interface Listed {
  ok: true
  items: Json[]
}

const uncertain = (reason: string): Unanswered => ({ ok: false, reason, uncertain: true })

const unreadable = (): Unanswered => uncertain('Meta answered with something unreadable')

const replyOf = (body: unknown, response: Response): Reply => {
  if (response.ok) return isRecord(body) ? { ok: true, body } : unreadable()

  if (response.status === NO_STATUS) return unreadable()

  if (response.status < HTTP_STATUS.BAD_REQUEST) return uncertain('Meta sent the request elsewhere')

  const { code, message = 'no explanation' } = explanationIn(body, response.status)

  return { ok: false, reason: `${message} (${code})`, code, uncertain: response.status >= HTTP_STATUS.SERVER_ERROR }
}

/** A list that cannot be trusted to be whole: what it lacks may exist all the same. */
export const incomplete = (): Unanswered => uncertain('Meta returned an incomplete list')

/** Where the next page starts: `''` after the last one, `null` when that cannot be told. */
const nextPageOf = (paging: unknown): string | null => {
  if (paging === undefined) return ''

  if (!isRecord(paging)) return null

  const { cursors = {}, next } = paging

  if (!isRecord(cursors)) return null

  const { after = '' } = cursors

  if (typeof after !== 'string') return null

  if (next === undefined) return ''

  return text(next) === undefined || after === '' ? null : after
}

/** ` (ENOTFOUND)`, when the machine says why. */
const causeOf = (error: unknown): string => {
  const code = error instanceof Error ? causeCodeOf(error) : undefined

  return code === undefined ? '' : ` (${code})`
}

/** The management side of Meta's API, for the command line only. The running package never calls it. */
export class Graph {
  readonly #token: string
  readonly #fetch: typeof fetch

  constructor(token: string, fetcher: typeof fetch) {
    this.#token = token
    this.#fetch = fetcher
  }

  async #call(path: string, init: RequestInit): Promise<Reply> {
    try {
      const response = await this.#fetch(graphUrl(DEFAULT_API_VERSION, path), {
        ...init,
        headers: jsonHeaders(this.#token),
        redirect: NO_REDIRECT,
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS)
      })

      const body = await jsonOf(response)

      return replyOf(body, response)
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === TIMEOUT_ERROR

      return uncertain(`${GRAPH_HOST} did not answer${isTimeout ? ' in time' : causeOf(error)}`)
    }
  }

  get(path: string, query: Record<string, string>): Promise<Reply> {
    return this.#call(`${path}?${new URLSearchParams(query).toString()}`, { method: HTTP_METHOD.GET })
  }

  post(path: string, body: object): Promise<Reply> {
    return this.#call(path, { method: HTTP_METHOD.POST, body: JSON.stringify(body) })
  }

  /** Every page of a list, or a failure: a partial list would make existing things look missing. */
  async list(path: string, query: Record<string, string> = {}): Promise<Listed | Unanswered> {
    const items: Json[] = []
    const visited = new Set<string>()
    let after = ''

    while (visited.size < MAX_PAGES && !visited.has(after)) {
      visited.add(after)

      const reply = await this.get(path, { ...query, limit: PAGE_SIZE, ...(after && { after }) })

      if (!reply.ok) return reply

      const { data } = reply.body

      if (!Array.isArray(data) || !data.every(isRecord)) break

      items.push(...data)

      const next = nextPageOf(reply.body.paging)

      if (next === '') return { ok: true, items }

      if (next === null) break

      after = next
    }

    return incomplete()
  }
}
