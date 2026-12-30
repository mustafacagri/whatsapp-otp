import { bodyUpTo } from '../http/body.ts'
import { cookieFor } from '../http/cookies.ts'
import { isFromOwnPage } from '../http/origin.ts'
import { GET_AND_POST, methodNotAllowed, PAGE_HEADERS } from '../http/response.ts'
import { readCurrent } from '../options/overrides.ts'
import type { Context, Panel } from '../options/settings.ts'
import { NUL } from '../shared/assert.ts'
import {
  BUSY_RETRY_SECONDS,
  HEADER,
  HTTP_METHOD,
  HTTP_STATUS,
  MIME,
  PROTOCOL,
  ROUTE,
  type ValueOf
} from '../shared/constants.ts'
import { StorageBusyError } from '../shared/errors.ts'
import { YEAR_SECONDS } from '../shared/time.ts'
import { LANGUAGE_COOKIE, languageFor, languagesOf } from './language.ts'
import { withParameter } from './layout/tools.ts'
import { isPageRoute, panelPage, type PageRequest } from './page.ts'
import { changeIn, storeChange } from './pages/settings.ts'
import { SIGN_IN_FIELD, signInPage } from './pages/sign-in.ts'
import { endedSessionCookie, isPassword, isSignedIn, sessionCookie } from './session.ts'
import { FONT } from './styles/font.ts'
import { STYLE } from './styles/style.ts'
import { THEME_COOKIE, themeFor, THEMES } from './theme.ts'
import { PARAMETER, pathIn, SAVED_VALUE } from './view.ts'

const CHARSET = 'charset=utf-8'

/** Room for the settings with as many calling codes as they take, twice: as they are and as they were. */
export const MAX_FORM_BYTES = 65_536
const FOR_A_YEAR = `private, max-age=${YEAR_SECONDS}, immutable`
const FORM_ROUTES: ReadonlySet<string> = new Set([ROUTE.SETTINGS, ROUTE.SIGN_IN, ROUTE.SIGN_OUT])

export const PANEL_ROUTES = [
  ROUTE.PANEL,
  ROUTE.RECORDS,
  ROUTE.RECORD,
  ROUTE.HEALTH,
  ROUTE.SETTINGS,
  ROUTE.SIGN_IN,
  ROUTE.SIGN_OUT,
  ROUTE.STYLE,
  ROUTE.FONT
] as const

/** One request to the panel, and what it is answered with. */
interface Call {
  context: Context
  panel: Panel
  request: Request
  url: URL
  route: (typeof PANEL_ROUTES)[number]
}

const respond = (body: string | null, status: number, type: ValueOf<typeof MIME> = MIME.TEXT): Response =>
  new Response(body, { status, headers: { ...PAGE_HEADERS, [HEADER.CONTENT_TYPE]: `${type}; ${CHARSET}` } })

const withHeader = (response: Response, name: string, value: string): Response => {
  response.headers.set(name, value)

  return response
}

const redirect = (address: string): Response =>
  withHeader(respond(null, HTTP_STATUS.SEE_OTHER), HEADER.LOCATION, address)

const busy = (): Response =>
  withHeader(respond('Busy, try again', HTTP_STATUS.UNAVAILABLE), HEADER.RETRY_AFTER, String(BUSY_RETRY_SECONDS))

const forbidden = (): Response => respond('Not allowed', HTTP_STATUS.FORBIDDEN)

const notFound = (what: string): Response => respond(what, HTTP_STATUS.NOT_FOUND)

const noPage = (): Response => notFound('No such page')

const wrongMethod = (allowed: string): Response => methodNotAllowed(allowed, PAGE_HEADERS)

const pathTo = ({ context }: Call, route: ValueOf<typeof ROUTE>): string => pathIn(context.settings.basePath, route)

/** The one answer that may be kept: it is the same for everybody and never changes. */
const serveFont = (): Response =>
  new Response(FONT, {
    headers: { ...PAGE_HEADERS, [HEADER.CONTENT_TYPE]: MIME.FONT, [HEADER.CACHE_CONTROL]: FOR_A_YEAR }
  })

const assetFor = ({ route }: Call): Response | null => {
  if (route === ROUTE.STYLE) return respond(STYLE, HTTP_STATUS.OK, MIME.CSS)

  return route === ROUTE.FONT ? serveFont() : null
}

/** Remembers a language or a theme and opens the same page with it. `null` when the address asks for neither. */
const switchLook = ({ context, panel, url }: Call): Response | null => {
  const switches = [
    { parameter: PARAMETER.LOCALE, cookie: LANGUAGE_COOKIE, choices: languagesOf(panel) },
    { parameter: PARAMETER.THEME, cookie: THEME_COOKIE, choices: THEMES }
  ]

  for (const { parameter, cookie, choices } of switches) {
    const value = choices.find(choice => choice === url.searchParams.get(parameter))

    if (value === undefined) continue

    const address = new URLSearchParams(url.searchParams)

    address.delete(parameter)

    const query = address.size === 0 ? '' : `?${address.toString()}`

    return withHeader(
      redirect(`${url.pathname}${query}`),
      HEADER.SET_COOKIE,
      cookieFor(context.settings.basePath, cookie, { value, maxAgeSeconds: YEAR_SECONDS })
    )
  }

  return null
}

/** What the reader sees the page with. */
const lookOf = ({ panel, request, url }: Call): Pick<PageRequest, 'address' | 'language' | 'panel' | 'theme'> => ({
  panel,
  theme: themeFor(request.headers),
  address: url,
  language: languageFor(panel, request.headers)
})

/** `null` when it is larger than any form of ours. */
const formOf = async (request: Request): Promise<URLSearchParams | null> => {
  const bytes = await bodyUpTo(MAX_FORM_BYTES, request)

  return bytes && new URLSearchParams(bytes.toString())
}

/** Where to go after signing in: the page that was asked for, if it is one of ours. */
const wantedPage = (call: Call, address: string): string => {
  const { url } = call
  const target = URL.parse(address, url.origin)

  const isOurs =
    target?.origin === url.origin &&
    PANEL_ROUTES.some(route => isPageRoute(route) && pathTo(call, route) === target.pathname)

  if (!isOurs) return pathTo(call, ROUTE.PANEL)

  // A change that arrived after the session had ended was not stored.
  target.searchParams.delete(PARAMETER.SAVED)

  return `${target.pathname}${target.search}`
}

/** Every link on it leads to the wanted page, which asks for the password again. */
const askToSignIn = (call: Call, wanted: string, isWrong = false): Response => {
  const page = signInPage(call.context, { ...lookOf(call), address: new URL(wanted, call.url), wanted, isWrong })

  return respond(page, HTTP_STATUS.UNAUTHORIZED, MIME.HTML)
}

const signIn = (call: Call, password: string, form: URLSearchParams): Response => {
  const { context, request } = call
  const wanted = wantedPage(call, form.get(SIGN_IN_FIELD.WANTED) ?? '')

  if (!isPassword(context, password, form.get(SIGN_IN_FIELD.SECRET) ?? '')) return askToSignIn(call, wanted, true)

  // Behind a proxy only the browser knows whether the visitor's side is encrypted, and it may be kept from telling.
  const isSecure = !(request.headers.get(HEADER.ORIGIN) ?? '').startsWith(PROTOCOL.PLAIN)

  return withHeader(redirect(wanted), HEADER.SET_COOKIE, sessionCookie(context, password, isSecure))
}

const signOut = (call: Call): Response =>
  withHeader(redirect(pathTo(call, ROUTE.PANEL)), HEADER.SET_COOKIE, endedSessionCookie(call.context))

/** Runs work on the open database. */
const withDatabase = async (
  { context }: Call,
  work: (current: Context) => Promise<Response> | Response
): Promise<Response> => {
  try {
    await context.db.open()

    return await work(context)
  } catch (error) {
    if (error instanceof StorageBusyError) return busy()

    throw error
  }
}

const servePage = (
  call: Call,
  rejected: PageRequest['rejected'] = null,
  status: number = HTTP_STATUS.OK
): Promise<Response> => {
  const { route, url } = call

  if (!isPageRoute(route)) return Promise.resolve(noPage())

  // No stored text holds a NUL, so nobody looks for one in earnest.
  if ([...url.searchParams.values()].some(value => value.includes(NUL)))
    return Promise.resolve(respond('Not a valid search', HTTP_STATUS.BAD_REQUEST))

  return withDatabase(call, current => {
    const page = readCurrent(current, still => panelPage(still, { ...lookOf(call), route, rejected }))

    return page === null ? notFound('No such verification') : respond(page, status, MIME.HTML)
  })
}

/** Stores a change and shows the settings again, or the same form with what is wrong in it. */
const saveSettings = (call: Call, form: URLSearchParams): Promise<Response> => {
  if (!call.panel.isEditable) return Promise.resolve(forbidden())

  const change = changeIn(call.context.settings, form)

  if (change === undefined) return Promise.resolve(respond('No such action', HTTP_STATUS.BAD_REQUEST))

  return withDatabase(call, async current => {
    const rejected = await storeChange(current, change)

    if (rejected !== null) return servePage(call, rejected, HTTP_STATUS.BAD_REQUEST)

    // The period of the other pages stays in the address.
    return redirect(withParameter(call.url, PARAMETER.SAVED, SAVED_VALUE))
  })
}

/** Your own sign-in decides. `null` lets the request through. */
const refusedByOwner = async ({ panel, request }: Call): Promise<Response | null> => {
  if (panel.authorize === undefined) return null

  const answer: unknown = await panel.authorize(request)

  if (answer instanceof Response) return answer

  return answer === true ? null : forbidden()
}

const show = (call: Call, isKnown: boolean): Promise<Response> | Response => {
  const { route, url } = call
  const open = assetFor(call) ?? switchLook(call)

  if (open !== null) return open

  if (route === ROUTE.SIGN_IN || route === ROUTE.SIGN_OUT) return redirect(pathTo(call, ROUTE.PANEL))

  return isKnown ? servePage(call) : askToSignIn(call, `${url.pathname}${url.search}`)
}

const take = async (call: Call, isKnown: boolean): Promise<Response> => {
  const { panel, request, url, route } = call

  if (!FORM_ROUTES.has(route)) return wrongMethod(HTTP_METHOD.GET)

  if (!isFromOwnPage(request, url)) return forbidden()

  const form = await formOf(request)

  if (form === null) return respond(null, HTTP_STATUS.PAYLOAD_TOO_LARGE)

  if (panel.password !== undefined) {
    if (route === ROUTE.SIGN_IN) return signIn(call, panel.password, form)

    if (route === ROUTE.SIGN_OUT) return signOut(call)
  }

  if (!isKnown) return askToSignIn(call, `${url.pathname}${url.search}`)

  return route === ROUTE.SETTINGS ? saveSettings(call, form) : noPage()
}

/** Nothing is read from the database before the password or `authorize` agrees. */
export const handlePanel = async (call: Call): Promise<Response> => {
  const { context, panel, request } = call
  const refused = await refusedByOwner(call)

  if (refused !== null) return refused

  const isKnown = panel.password === undefined || isSignedIn(context, panel.password, request.headers)

  if (request.method === HTTP_METHOD.GET) return show(call, isKnown)

  if (request.method === HTTP_METHOD.POST) return take(call, isKnown)

  return wrongMethod(FORM_ROUTES.has(call.route) ? GET_AND_POST : HTTP_METHOD.GET)
}
