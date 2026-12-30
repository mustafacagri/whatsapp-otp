import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { snapshotOf, type Fields } from '../options/input.ts'
import { assertFunctions } from '../shared/assert.ts'
import { CONNECTION_CLOSE, HEADER, HTTP_METHOD, HTTP_STATUS, LOG_PREFIX, PROTOCOL, ROUTE } from '../shared/constants.ts'
import type { WhatsAppOtp } from '../types.ts'
import { emptyResponse } from './response.ts'
import { declaresTooMuch, MAX_BODY_BYTES, refuseReadBody } from './webhook.ts'

const DEFAULT_HOST = 'localhost'
const ROOT = '/'
const QUERY = '?'

/** What ends a host in an address, stands before one, or is silently dropped from it. */
const BESIDE_HOST = /[\s#/?@\\]/

/** Fields that only some requests have: Express adds the first, a TLS socket the second. */
const ORIGINAL_URL = 'originalUrl'
const ENCRYPTED = 'encrypted'
const STREAMED = 'half'
const BUFFERED_BYTES = 65_536
const OPTION_FIELDS: Fields<NodeHandlerOptions> = { rawBody: true }

/** HTTP/2 puts the method, path and host among the headers, under names that begin so. */
const PSEUDO_HEADER = ':'

/** What HTTP/2 has in place of `Host`. */
const AUTHORITY = ':authority'

/** What Node made of each request that is being answered. */
const originals = new WeakMap<Request, IncomingMessage>()

type NextFunction = (error?: unknown) => void

export interface NodeHandlerOptions {
  /** The raw bytes, when an earlier parser has read them, for example from `express.json({ verify })`. */
  rawBody?: ((request: IncomingMessage) => Uint8Array | undefined) | undefined
}

type RawBody = NodeHandlerOptions['rawBody']

export type NodeHandler = (request: IncomingMessage, response: ServerResponse, next?: NextFunction) => Promise<void>

/** Read from `headers`, which earlier middleware may have cleaned; Node's other copies keep what it removed. */
const headersOf = ({ headers }: IncomingMessage): Headers => {
  const pairs = Object.entries(headers)
    .filter(([name]) => !name.startsWith(PSEUDO_HEADER))
    .flatMap(([name, value]) => [value ?? []].flat().map((single): [string, string] => [name, single]))

  return new Headers(pairs)
}

/** The path as the client sent it: Express rewrites `url` inside a mounted router and keeps `originalUrl`. */
const pathOf = (request: IncomingMessage): string => {
  if (ORIGINAL_URL in request && typeof request.originalUrl === 'string') return request.originalUrl

  return request.url ?? ROOT
}

/** The scheme and host the client named, or `null` when its `Host` carries more than a host, such as a path or a user. */
const originOf = ({ socket, headers }: IncomingMessage): string | null => {
  const isSecure = ENCRYPTED in socket && socket.encrypted === true
  const { host = [headers[AUTHORITY]].flat()[0] ?? DEFAULT_HOST } = headers

  if (BESIDE_HOST.test(host)) return null

  return URL.parse(`${isSecure ? PROTOCOL.SECURE : PROTOCOL.PLAIN}//${host}`)?.origin ?? null
}

/** `null` when the address leads elsewhere than its path says, as `/a/../b` does. */
const urlOf = (request: IncomingMessage): URL | null => {
  const origin = originOf(request)

  if (origin === null) return null

  const target = pathOf(request)
  const [path] = target.split(QUERY)
  const url = URL.parse(`${origin}${target}`)

  // Whatever guards a path in front of this handler has judged the path as it was sent.
  return url?.pathname === path ? url : null
}

const streamOf = (request: IncomingMessage): ReadableStream =>
  Readable.toWeb(request, {
    strategy: new ByteLengthQueuingStrategy({ highWaterMark: BUFFERED_BYTES })
  })

/** The rest of a request that is still arriving is not read, so nothing can follow it on this connection. */
const closeIfIncomplete = (response: ServerResponse): void => {
  if (!response.req.complete) response.setHeader(HEADER.CONNECTION, CONNECTION_CLOSE)
}

const answer = async (response: ServerResponse, result: Response): Promise<void> => {
  const cookies = result.headers.getSetCookie()
  const body = Buffer.from(await result.arrayBuffer())

  response.statusCode = result.status

  for (const [name, value] of result.headers) {
    if (name !== HEADER.SET_COOKIE) response.setHeader(name, value)
  }

  if (cookies.length > 0) response.appendHeader(HEADER.SET_COOKIE, cookies)

  closeIfIncomplete(response)

  response.end(body)
}

const endWith = (response: ServerResponse, status: number): void => {
  closeIfIncomplete(response)
  response.writeHead(status).end()
}

const refusalOf = (status: number): Promise<Response> => Promise.resolve(emptyResponse(status))

/** Node's own request behind one that `authorize` is given, with what other middleware has added, such as a session. */
export const nodeRequestOf = (request: Request): IncomingMessage | undefined => originals.get(request)

const pass = (otp: WhatsAppOtp, request: IncomingMessage, standard: Request): Promise<Response> => {
  originals.set(standard, request)

  return otp.handler(standard)
}

const serveBody = (otp: WhatsAppOtp, request: IncomingMessage, bare: Request, rawBody: RawBody): Promise<Response> => {
  if (declaresTooMuch(bare.headers)) return refusalOf(HTTP_STATUS.PAYLOAD_TOO_LARGE)

  const raw = rawBody?.(request)

  if (raw !== undefined && raw.byteLength > MAX_BODY_BYTES) return refusalOf(HTTP_STATUS.PAYLOAD_TOO_LARGE)

  if (raw !== undefined)
    return pass(otp, request, new Request(bare, { method: HTTP_METHOD.POST, body: Uint8Array.from(raw) }))

  if (Readable.isDisturbed(request)) return Promise.resolve(refuseReadBody())

  return pass(otp, request, new Request(bare, { method: HTTP_METHOD.POST, body: streamOf(request), duplex: STREAMED }))
}

const serve = (otp: WhatsAppOtp, request: IncomingMessage, url: URL, rawBody: RawBody): Promise<Response> => {
  const { method = HTTP_METHOD.GET } = request

  // `Request` does not take TRACE, which is refused everywhere as OPTIONS is.
  const known = method === HTTP_METHOD.TRACE ? HTTP_METHOD.OPTIONS : method
  const bare = new Request(url, { method: known, headers: headersOf(request) })
  const takesBody = url.pathname === otp.webhookPath || url.pathname.startsWith(`${otp.basePath}${ROUTE.PANEL}/`)

  return takesBody && bare.method === HTTP_METHOD.POST
    ? serveBody(otp, request, bare, rawBody)
    : pass(otp, request, bare)
}

const fail = (response: ServerResponse, error: unknown, next?: NextFunction): void => {
  if (next) {
    // Anything but an error may tell the site to go on as if the request were not ours.
    next(error instanceof Error ? error : new Error('The request failed without an error', { cause: error }))

    return
  }

  console.error(LOG_PREFIX, error)

  if (response.headersSent) response.end()
  else endWith(response, HTTP_STATUS.SERVER_ERROR)
}

/**
 * `otp.handler` for Express, Connect and `node:http`. Mount it at the root, before `express.json()`; requests outside
 * `basePath` go to `next`.
 */
export const nodeHandler = (otp: WhatsAppOtp, options: NodeHandlerOptions = {}): NodeHandler => {
  const { rawBody } = snapshotOf(options, OPTION_FIELDS)

  assertFunctions({ rawBody })

  return async (request, response, next) => {
    const url = urlOf(request)

    if (!url?.pathname.startsWith(`${otp.basePath}/`)) {
      if (next) next()
      else endWith(response, HTTP_STATUS.NOT_FOUND)

      return
    }

    try {
      await answer(response, await serve(otp, request, url, rawBody))
    } catch (error) {
      fail(response, error, next)
    }
  }
}
