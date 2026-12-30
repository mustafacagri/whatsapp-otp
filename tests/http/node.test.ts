import { once } from 'node:events'
import http, { type IncomingMessage, type RequestListener } from 'node:http'
import { text } from 'node:stream/consumers'
import { inspect } from 'node:util'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { GET_AND_POST } from '../../src/http/response.ts'
import { MAX_BODY_BYTES } from '../../src/http/webhook.ts'
import { NO_REDIRECT } from '../../src/meta/vocabulary.ts'
import { nodeHandler, nodeRequestOf, type NodeHandler, type NodeHandlerOptions } from '../../src/node.ts'
import { LANGUAGE_COOKIE } from '../../src/panel/language.ts'
import { ACTION, ACTION_FIELD } from '../../src/panel/pages/settings.ts'
import { PARAMETER } from '../../src/panel/view.ts'
import {
  CONNECTION_CLOSE,
  DELIVERY_STATE,
  HEADER,
  HTTP_METHOD,
  HTTP_STATUS,
  LOG_PREFIX,
  PROTOCOL,
  RECEIPT_STATUS,
  ROUTE,
  SITE_NAME
} from '../../src/shared/constants.ts'
import { SECOND_MS } from '../../src/shared/time.ts'
import { createTestWhatsAppOtp } from '../../src/testing.ts'
import { messageId } from '../helpers/fixtures.ts'
import {
  BROKEN,
  deliveriesOf,
  en,
  hook,
  liveOtp,
  OPEN_PANEL,
  openPanel,
  pathOf,
  postForm,
  silenced,
  startAt,
  statusBody
} from '../helpers/support.ts'

const RESPONSE_EVENT = 'response'
const ERROR_EVENT = 'error'
const PUBLIC_PATH = '/public'
const ANY_HOST = 'x'
const servers: ReturnType<typeof http.createServer>[] = []
const LOOPBACK = '127.0.0.1'
const USER_HEADER = 'x-user'
const ADMIN = 'admin'
const PANEL_PATH = pathOf(ROUTE.PANEL)
const OWN_COOKIE = 'cart=1'
const USER_IN_HOST = 'user@x'
const SITE_ANSWER = 'site'

/** More than waits in memory for a reader, and less than would be refused for its size. */
const UNREAD_BYTES = 200_000
const EMPTY_POST = { method: HTTP_METHOD.POST, body: '{}' }

afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

const serve = async (listener: RequestListener): Promise<string> => {
  const server = http.createServer(listener)

  servers.push(server)
  server.listen(0, LOOPBACK)
  await once(server, 'listening')

  const address = server.address()

  if (address === null || typeof address === 'string') throw new Error('The server has no port')

  return `http://${LOOPBACK}:${address.port}/${SITE_NAME}`
}

/** A site that is nothing but our handler. */
const alone =
  (handler: NodeHandler): RequestListener =>
  (incoming, response) =>
    void handler(incoming, response)

/** A site where something reads the body before our handler. */
const readFirst =
  (handler: NodeHandler): RequestListener =>
  (incoming, response) => {
    incoming.resume()
    incoming.on('end', () => void handler(incoming, response))
  }

/** A site that answers whatever our handler passes on, and tells of an error. */
const beforeSite =
  (handler: NodeHandler): RequestListener =>
  (incoming, response) => {
    const next = (...errors: unknown[]) => {
      const [error] = errors

      if (error instanceof Error) response.end(inspect(error))
      else response.end(errors.length === 0 ? SITE_ANSWER : 'not an error')
    }

    void handler(incoming, response, next)
  }

describe('the Node handler', () => {
  it('serves the webhook byte for byte and the panel, and passes other paths on', async () => {
    const { otp } = openPanel()
    const handler = nodeHandler(otp)
    const site = await serve(beforeSite(handler))
    const signed = hook(statusBody(messageId(1), RECEIPT_STATUS.DELIVERED))

    await startAt(otp)

    const posted = await fetch(`${site}${ROUTE.WEBHOOK}`, {
      method: HTTP_METHOD.POST,
      headers: signed.headers,
      body: await signed.text()
    })

    const panel = await fetch(`${site}${ROUTE.PANEL}`)
    const other = await fetch(`${site}-other`)

    expect(posted.status).toBe(HTTP_STATUS.OK)
    await expect(deliveriesOf(otp)).resolves.toEqual([DELIVERY_STATE.DELIVERED])
    await expect(panel.text()).resolves.toContain(en.list)
    await expect(other.text()).resolves.toBe(SITE_ANSWER)
  })

  it('shows authorize only the headers that earlier middleware left', async () => {
    const { otp } = liveOtp({ panel: { authorize: ({ headers }) => headers.get(USER_HEADER) === ADMIN } })
    const handler = nodeHandler(otp)

    const site = await serve((incoming, response) => {
      delete incoming.headers[USER_HEADER]
      void handler(incoming, response)
    })

    const answer = await fetch(`${site}${ROUTE.PANEL}`, { headers: { [USER_HEADER]: ADMIN } })

    expect(answer.status).toBe(HTTP_STATUS.FORBIDDEN)

    const untouched = await serve(beforeSite(handler))
    const allowed = await fetch(`${untouched}${ROUTE.PANEL}`, { headers: { [USER_HEADER]: ADMIN } })

    expect(allowed.status).toBe(HTTP_STATUS.OK)
  })

  it('keeps the cookies the site has set before', async () => {
    const { otp } = openPanel()
    const handler = nodeHandler(otp)

    const site = await serve((incoming, response) => {
      response.setHeader(HEADER.SET_COOKIE, OWN_COOKIE)
      void handler(incoming, response)
    })

    const answer = await fetch(`${site}${ROUTE.PANEL}?${PARAMETER.LOCALE}=tr`, { redirect: NO_REDIRECT })

    expect(answer.headers.getSetCookie()).toEqual([OWN_COOKIE, expect.stringContaining(LANGUAGE_COOKIE)])
  })
})

/** Sends the request as written; `fetch` would tidy it first. */
const rawAnswer = async (address: string, options: http.RequestOptions) => {
  const { hostname, port } = new URL(address)
  const outgoing = http.request({ hostname, port, ...options }).end()
  const [response] = (await once(outgoing, RESPONSE_EVENT)) as [IncomingMessage]

  return { statusCode: response.statusCode, headers: response.headers, body: await text(response) }
}

describe('an address that says two things', () => {
  it.each([
    ['a path hidden in Host', PUBLIC_PATH, `x${PANEL_PATH}?`],
    ['a path ended by Host', PUBLIC_PATH, `x${PANEL_PATH}#`],
    ['a user inside Host', PANEL_PATH, USER_IN_HOST],
    ['a slash after Host', PANEL_PATH, 'x/'],
    ['a tab inside Host', PANEL_PATH, 'x\ty'],
    ['an empty user in Host', PANEL_PATH, '@x'],
    ['a query inside Host', PANEL_PATH, 'x?a='],
    ['dot segments', `/public/..${PANEL_PATH}`, ANY_HOST],
    ['escaped dot segments', `/public/%2e%2e${PANEL_PATH}`, ANY_HOST]
  ])('is passed on: %s', async (_name, sentPath, host) => {
    const { otp } = openPanel()
    const address = await serve(beforeSite(nodeHandler(otp)))
    const { body } = await rawAnswer(address, { path: sentPath, headers: { host } })

    expect(body).toBe(SITE_ANSWER)
  })

  it('is not found where there is no site', async () => {
    const address = await serve(alone(nodeHandler(openPanel().otp)))
    const { statusCode } = await rawAnswer(address, { path: PANEL_PATH, headers: { host: USER_IN_HOST } })

    expect(statusCode).toBe(HTTP_STATUS.NOT_FOUND)
  })

  it('serves an address with dot segments in its query', async () => {
    const { otp } = openPanel()
    const address = await serve(alone(nodeHandler(otp)))
    const { statusCode } = await rawAnswer(address, { path: `${PANEL_PATH}?${PARAMETER.SEARCH}=a/../b` })

    expect(statusCode).toBe(HTTP_STATUS.OK)
  })
})

describe('a method we do not serve', () => {
  it.each([
    [HTTP_METHOD.TRACE, PANEL_PATH, HTTP_METHOD.GET],
    [HTTP_METHOD.TRACE, pathOf(ROUTE.HEALTH), HTTP_METHOD.GET],
    [HTTP_METHOD.POST, PANEL_PATH, HTTP_METHOD.GET],
    ['PUT', pathOf(ROUTE.WEBHOOK), GET_AND_POST]
  ])('%s %s is refused, with what is allowed', async (method, sentPath, allow) => {
    const { otp } = openPanel()
    const address = await serve(alone(nodeHandler(otp)))
    const { statusCode, headers } = await rawAnswer(address, { method, path: sentPath })

    expect(statusCode).toBe(HTTP_STATUS.METHOD_NOT_ALLOWED)
    expect(headers.allow).toBe(allow)
  })
})

describe('a body that was already read', () => {
  it('is explained, and its raw bytes are taken instead', async () => {
    const log = silenced()
    const { otp } = liveOtp()
    const signed = hook(statusBody(messageId(1), RECEIPT_STATUS.SENT))
    const body = await signed.text()
    const without = await serve(readFirst(nodeHandler(otp)))
    const withRaw = await serve(readFirst(nodeHandler(otp, { rawBody: () => Buffer.from(body) })))
    const post = { method: HTTP_METHOD.POST, body, headers: signed.headers }
    const refused = await fetch(`${without}${ROUTE.WEBHOOK}`, post)
    const taken = await fetch(`${withRaw}${ROUTE.WEBHOOK}`, post)

    expect(refused.status).toBe(HTTP_STATUS.SERVER_ERROR)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('before express.json()'))
    expect(taken.status).toBe(HTTP_STATUS.OK)
  })

  it('is refused when its raw bytes are too many', async () => {
    const { otp } = liveOtp()
    const handle = vi.spyOn(otp, 'handler')
    const site = await serve(readFirst(nodeHandler(otp, { rawBody: () => Buffer.alloc(MAX_BODY_BYTES + 1) })))
    const answer = await fetch(`${site}${ROUTE.WEBHOOK}`, EMPTY_POST)

    expect(answer.status).toBe(HTTP_STATUS.PAYLOAD_TOO_LARGE)
    expect(handle).not.toHaveBeenCalled()
  })

  it('is not even looked for on a site without the webhook', async () => {
    const otp = createTestWhatsAppOtp({ onCode: () => {} })
    const rawBody = vi.fn(() => Buffer.from(''))
    const site = await serve(readFirst(nodeHandler(otp, { rawBody })))
    const answer = await fetch(`${site}${ROUTE.WEBHOOK}`, EMPTY_POST)

    expect(answer.status).toBe(HTTP_STATUS.NOT_FOUND)
    expect(rawBody).not.toHaveBeenCalled()
  })
})

describe('a large body of unknown length', () => {
  const unread = [Buffer.alloc(UNREAD_BYTES)]

  /** Refused at its last byte, because macOS fails a client that still writes when the server hangs up. */
  const tooLarge = [Buffer.alloc(MAX_BODY_BYTES + 1)]
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })

  afterAll(() => {
    agent.destroy()
  })

  /** Asks over one kept connection, so what a refused body leaves behind would block the next request. */
  const ask = async (url: string, method: string, body: Buffer[] = []): Promise<number | undefined> => {
    const outgoing = http.request(url, { agent, method })

    // A server may close the connection while the rest is still being written.
    outgoing.on(ERROR_EVENT, () => {})

    for (const chunk of body) outgoing.write(chunk)

    outgoing.end()

    const [incoming] = (await once(outgoing, RESPONSE_EVENT)) as [IncomingMessage]

    incoming.on(ERROR_EVENT, () => {})
    incoming.resume()

    return incoming.statusCode
  }

  it('is not waited for where nobody reads it, and the next request is served', async () => {
    const site = await serve(alone(nodeHandler(openPanel().otp)))

    await expect(ask(`${site}${ROUTE.SETTINGS}`, HTTP_METHOD.POST, unread)).resolves.toBe(HTTP_STATUS.FORBIDDEN)
    await expect(ask(`${site}${ROUTE.PANEL}`, HTTP_METHOD.GET)).resolves.toBe(HTTP_STATUS.OK)
  })

  it('ends the connection, whatever an answer of the site says', async () => {
    const headers = { [HEADER.CONNECTION]: 'keep-alive', [USER_HEADER]: ADMIN }

    const authorize = () => new Response(null, { status: HTTP_STATUS.FORBIDDEN, headers })

    const site = await serve(alone(nodeHandler(liveOtp({ panel: { authorize } }).otp)))
    const outgoing = http.request(`${site}${ROUTE.SETTINGS}`, { method: HTTP_METHOD.POST })

    outgoing.on(ERROR_EVENT, () => {})
    outgoing.write(Buffer.alloc(1))

    const signal = AbortSignal.timeout(SECOND_MS)

    const [incoming] = (await once(outgoing, RESPONSE_EVENT, { signal }).finally(() => outgoing.destroy())) as [
      IncomingMessage
    ]

    expect(incoming.headers).toMatchObject({ connection: CONNECTION_CLOSE, [USER_HEADER]: ADMIN })
  })

  it.each([
    ['with the webhook', () => openPanel().otp, tooLarge, HTTP_STATUS.PAYLOAD_TOO_LARGE],
    ['without it', () => createTestWhatsAppOtp({ panel: OPEN_PANEL, onCode: () => {} }), unread, HTTP_STATUS.NOT_FOUND]
  ])('is refused %s, and the next request is served', async (_name, create, body, status) => {
    const site = await serve(beforeSite(nodeHandler(create())))

    await expect(ask(`${site}${ROUTE.WEBHOOK}`, HTTP_METHOD.POST, body)).resolves.toBe(status)
    await expect(ask(`${site}${ROUTE.PANEL}`, HTTP_METHOD.GET)).resolves.toBe(HTTP_STATUS.OK)
  })
})

const failing = () => ({ ...liveOtp().otp, handler: () => Promise.reject(new Error(BROKEN)) })

describe('a handler that fails', () => {
  it('hands the error to the site', async () => {
    const site = await serve(beforeSite(nodeHandler(failing())))
    const answer = await fetch(`${site}${ROUTE.PANEL}`)

    await expect(answer.text()).resolves.toContain(BROKEN)
  })

  it.each([null, false, 'route'])('is not taken for a request of the site when it rejects with %s', async reason => {
    const otp = { ...liveOtp().otp, handler: vi.fn().mockRejectedValue(reason) }
    const site = await serve(beforeSite(nodeHandler(otp)))
    const answer = await fetch(`${site}${ROUTE.PANEL}`)

    await expect(answer.text()).resolves.toContain(`[cause]: ${inspect(reason)}`)
  })

  it('logs it and answers where there is no site', async () => {
    const log = silenced()
    const site = await serve(alone(nodeHandler(failing())))
    const { status } = await fetch(`${site}${ROUTE.PANEL}`)

    expect(status).toBe(HTTP_STATUS.SERVER_ERROR)
    expect(log).toHaveBeenCalledWith(LOG_PREFIX, new Error(BROKEN))
  })
})

describe('the request of the site', () => {
  it('reaches authorize, with what middleware has added', async () => {
    const authorize = (standard: Request): boolean => {
      const own = nodeRequestOf(standard) as { user?: string } | undefined

      return own?.user === ADMIN
    }

    const handler = nodeHandler(liveOtp({ panel: { authorize } }).otp)

    const site = await serve((incoming, response) => {
      const user = incoming.headers[USER_HEADER]

      void handler(Object.assign(incoming, { user }), response)
    })

    const visitor = await fetch(`${site}${ROUTE.PANEL}`)
    const admin = await fetch(`${site}${ROUTE.PANEL}`, { headers: { [USER_HEADER]: ADMIN } })

    const saved = await fetch(
      postForm(ROUTE.SETTINGS, { [ACTION_FIELD]: ACTION.PAUSE }, { [USER_HEADER]: ADMIN }, site),
      { redirect: NO_REDIRECT }
    )

    expect(visitor.status).toBe(HTTP_STATUS.FORBIDDEN)
    expect(admin.status).toBe(HTTP_STATUS.OK)
    expect(saved.status).toBe(HTTP_STATUS.SEE_OTHER)
  })
})

describe('the address of a request', () => {
  it('is the one Express was asked for, over the connection it came by', async () => {
    const seen: string[] = []

    const { otp } = liveOtp({
      panel: {
        authorize: ({ url }) => {
          seen.push(url)

          return true
        }
      }
    })

    const handler = nodeHandler(otp)

    const site = await serve((incoming, response) => {
      Object.assign(incoming, { originalUrl: incoming.url, url: ROUTE.PANEL })
      Object.assign(incoming.socket, { encrypted: true })
      void handler(incoming, response)
    })

    await fetch(`${site}${ROUTE.PANEL}`)
    expect(seen).toEqual([`${site.replace(PROTOCOL.PLAIN, PROTOCOL.SECURE)}${ROUTE.PANEL}`])
  })

  it('is read from what HTTP/2 has in place of Host', async () => {
    const authorize = vi.fn((_request: Request) => true)
    const { otp } = liveOtp({ panel: { authorize } })
    const handler = nodeHandler(otp)

    const site = await serve((incoming, response) => {
      delete incoming.headers.host
      Object.assign(incoming.headers, { ':authority': 'own.test', ':path': PANEL_PATH })
      void handler(incoming, response)
    })

    await expect(fetch(`${site}${ROUTE.PANEL}`)).resolves.toMatchObject({ status: HTTP_STATUS.OK })
    expect(authorize.mock.lastCall?.[0].url).toBe(`${PROTOCOL.PLAIN}//own.test${PANEL_PATH}`)
  })
})

describe('the options of the handler', () => {
  it('are refused at the start when one is misspelled or useless', () => {
    const { otp } = liveOtp()

    expect(() => nodeHandler(otp, { rawbody: () => {} } as NodeHandlerOptions)).toThrow('`rawbody`')
    expect(() => nodeHandler(otp, { rawBody: true } as unknown as NodeHandlerOptions)).toThrow('`rawBody`')
  })
})
