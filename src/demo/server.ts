import { once } from 'node:events'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { promisify } from 'node:util'
import { bytesUpTo } from '../http/body.ts'
import { GET_AND_POST, PAGE_HEADERS } from '../http/response.ts'
import { createInstance } from '../instance/instance.ts'
import { nodeHandler } from '../node.ts'
import {
  CONNECTION_CLOSE,
  HEADER,
  HTTP_METHOD,
  HTTP_STATUS,
  LOG_PREFIX,
  MIME,
  PACKAGE_NAME,
  PROTOCOL,
  ROUTE,
  SAME_ORIGIN
} from '../shared/constants.ts'
import { isRecord } from '../shared/guards.ts'
import { IN_MEMORY } from '../storage/database.ts'
import { newSecret } from '../storage/keys.ts'
import type { WhatsAppOtp } from '../types.ts'
import { playHistory } from './history.ts'
import { DemoMeta, SENDER, WEBHOOK } from './meta.ts'
import { demoPage } from './page.ts'
import { NEW_SESSION, nextSession, SCREEN, withDelivery, type DemoSession } from './session.ts'
import { DEMO_SITE_STYLE } from './style.ts'
import { dashboardTexts, demoTranslator, type DemoLanguage } from './texts.ts'

/** Only this computer can reach the demo. */
const HOST = '127.0.0.1'

/** A form of the demo has two short fields. */
const MAX_FORM_BYTES = 4096

/** Printed and shown on the sign-in page: it only guards made-up data on this computer. */
const DEMO_PHRASE = `${PACKAGE_NAME}-demo`
const HOME = '/'

/** Lets the system choose a free one. */
const ANY_PORT = 0
const STYLE_PATH = '/demo.css'
const PORT_TAKEN = 'EADDRINUSE'
const LISTENING = 'listening'
const DAILY_LIMIT = 60
const PRICE = { amount: 0.0009, currency: 'USD' }
const TEMPLATE = { name: 'login_code', language: 'tr' }

/** Wide, so that a visitor can try their own number, but without +882, which the history shows as blocked. */
const COUNTRIES = ['+1', '+2', '+3', '+4', '+5', '+6', '+7', '+81', '+82', '+84', '+85', '+86', '+880', '+886', '+9']

export interface Demo {
  url: string
  panelUrl: string
  /** Opens the dashboard. */
  phrase: string
  close: () => Promise<void>
}

/** The package as it runs in production, except for Meta behind it and a clock that first replays the history. */
const createScene = async (language: DemoLanguage): Promise<{ otp: WhatsAppOtp; meta: DemoMeta }> => {
  let replayedTime: number | null = null

  const now = (): number => replayedTime ?? Date.now()

  const meta = new DemoMeta(now)

  const otp = createInstance(
    {
      phoneNumberId: SENDER,
      secret: newSecret(),
      template: TEMPLATE,
      dailySendLimit: DAILY_LIMIT,
      allowedCallingCodes: COUNTRIES,
      database: IN_MEMORY,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      pricePerMessage: PRICE,
      webhook: WEBHOOK,
      onProblem: () => {},
      panel: {
        password: DEMO_PHRASE,
        locale: language,
        messages: dashboardTexts(DEMO_PHRASE)
      }
    },
    { now, deliver: meta.deliver, isTesting: true }
  )

  meta.site = otp

  const clock = {
    set: (at: number) => {
      replayedTime = at
    },
    pass: (milliseconds: number) => {
      replayedTime = now() + milliseconds
    }
  }

  await playHistory({ otp, meta, clock }, Date.now())
  replayedTime = null
  meta.lastMessage = null

  return { otp, meta }
}

const createSite = async (language: DemoLanguage) => {
  const { otp, meta } = await createScene(language)
  const t = demoTranslator(language)
  const panelPath = `${otp.basePath}${ROUTE.PANEL}`
  let session: DemoSession = NEW_SESSION

  const show = async (response: ServerResponse): Promise<void> => {
    const shown = await withDelivery(otp, t, session)
    const received = shown.screen === SCREEN.PHONE ? null : (meta.lastMessage?.code ?? null)

    const page = demoPage({
      language,
      t,
      session: shown,
      received,
      panelPath,
      stylePath: STYLE_PATH
    })

    response.writeHead(HTTP_STATUS.OK, { ...PAGE_HEADERS, [HEADER.CONTENT_TYPE]: MIME.HTML }).end(page)
  }

  const act = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const body = await bytesUpTo(MAX_FORM_BYTES, request)

    if (body === null) {
      response.writeHead(HTTP_STATUS.PAYLOAD_TOO_LARGE, { [HEADER.CONNECTION]: CONNECTION_CLOSE }).end()

      return
    }

    const form = new URLSearchParams(body.toString())

    session = await nextSession({ otp, t, language, session, form })

    if (session.screen === SCREEN.DONE) await meta.read()

    response.writeHead(HTTP_STATUS.SEE_OTHER, { [HEADER.LOCATION]: HOME }).end()
  }

  const serve = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (request.url === STYLE_PATH) {
      response.writeHead(HTTP_STATUS.OK, { [HEADER.CONTENT_TYPE]: MIME.CSS }).end(DEMO_SITE_STYLE)

      return
    }

    if (request.url !== HOME) {
      response.writeHead(HTTP_STATUS.NOT_FOUND).end()

      return
    }

    if (request.method === HTTP_METHOD.POST) await act(request, response)
    else if (request.method === HTTP_METHOD.GET) await show(response)
    else response.writeHead(HTTP_STATUS.METHOD_NOT_ALLOWED, { [HEADER.ALLOW]: GET_AND_POST }).end()
  }

  return { otp, serve, panelPath }
}

/**
 * Whether a request came from the demo's own pages. Any site can send a browser here: under its own name, when that is
 * made to lead to this computer, or with a form.
 */
const isFromDemo = ({ headers, method, socket }: IncomingMessage): boolean => {
  if (headers.host !== `${HOST}:${socket.localPort ?? ''}`) return false

  return method !== HTTP_METHOD.POST || headers[HEADER.FETCH_SITE] === SAME_ORIGIN
}

const listen = async (server: Server, port: number): Promise<number> => {
  server.listen(port, HOST)
  await once(server, LISTENING)

  const address = server.address()

  return typeof address === 'object' && address !== null ? address.port : port
}

/** On `port`, or on any free one when somebody else has it. */
const listenSomewhere = async (server: Server, port: number): Promise<number> => {
  try {
    return await listen(server, port)
  } catch (error) {
    if (isRecord(error) && error.code === PORT_TAKEN) return listen(server, ANY_PORT)

    throw error
  }
}

export const startDemo = async (language: DemoLanguage, port: number): Promise<Demo> => {
  const { otp, serve, panelPath } = await createSite(language)
  const handlePanel = nodeHandler(otp)

  const server = createServer((request, response) => {
    if (!isFromDemo(request)) {
      response.writeHead(HTTP_STATUS.FORBIDDEN).end()

      return
    }

    const giveUp = (error: unknown): void => {
      console.error(LOG_PREFIX, error)
      response.destroy()
    }

    void handlePanel(request, response, failure => {
      if (failure === undefined) serve(request, response).catch(giveUp)
      else giveUp(failure)
    })
  })

  const close = async (): Promise<void> => {
    server.closeAllConnections()

    if (server.listening) await promisify(server.close.bind(server))()

    await otp.close()
  }

  const boundPort = await listenSomewhere(server, port).catch(async (error: unknown) => {
    await close()

    throw error
  })

  const url = `${PROTOCOL.PLAIN}//${HOST}:${boundPort}`

  return {
    url,
    panelUrl: `${url}${panelPath}`,
    phrase: DEMO_PHRASE,
    close
  }
}
