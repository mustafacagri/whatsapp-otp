import { describe, expect, it } from 'vitest'
import type { PanelOptions, WhatsAppOtp } from '../../src/index.ts'
import { MAX_FORM_BYTES, PANEL_ROUTES } from '../../src/panel/handler.ts'
import { isPageRoute } from '../../src/panel/page.ts'
import { SIGN_IN_FIELD } from '../../src/panel/pages/sign-in.ts'
import { THEME, THEME_COOKIE } from '../../src/panel/theme.ts'
import { PARAMETER, SAVED_VALUE } from '../../src/panel/view.ts'
import { HEADER, HTTP_METHOD, HTTP_STATUS, ROUTE } from '../../src/shared/constants.ts'
import { HOUR_MS } from '../../src/shared/time.ts'
import { PHONE_LAST4 } from '../helpers/fixtures.ts'
import {
  cookiePairOf,
  en,
  escapedAddress,
  freezeClock,
  get,
  later,
  liveOtp,
  NOT_A_FUNCTION,
  OPEN_PANEL,
  openPanel,
  ORIGIN,
  OTHER_SITE,
  panelPageOf,
  pathOf,
  PHRASE,
  postForm,
  SITE,
  startedOtp,
  statusOf,
  WITH_PASSWORD
} from '../helpers/support.ts'

const PLAIN_SITE = 'http://localhost'
const NEVER_PUBLIC = 'never public'
const TOO_SHORT = 'fifteen letters'
const SESSION_HOURS = 12
const LATER_PAGE = `${pathOf(ROUTE.RECORDS)}?${PARAMETER.PAGE}=2`

freezeClock()

const signIn = (
  otp: WhatsAppOtp,
  given: string,
  { wanted = '', headers }: { wanted?: string; headers?: Record<string, string> } = {}
): Promise<Response> =>
  otp.handler(postForm(ROUTE.SIGN_IN, { [SIGN_IN_FIELD.SECRET]: given, [SIGN_IN_FIELD.WANTED]: wanted }, headers))

const cookieOf = ({ headers }: Response): string => headers.get(HEADER.SET_COOKIE) ?? ''

/** The headers of a browser that has signed in. */
const signedIn = async (otp: WhatsAppOtp): Promise<Record<string, string>> => {
  const response = await signIn(otp, PHRASE)

  return { [HEADER.COOKIE]: cookiePairOf(response) }
}

describe('the sign-in page', () => {
  it('stands in place of every page and tells nothing', async () => {
    const { otp } = await startedOtp(WITH_PASSWORD)

    for (const route of PANEL_ROUTES.filter(isPageRoute)) {
      const response = await otp.handler(get(route))
      const page = await response.text()

      expect(response.status).toBe(HTTP_STATUS.UNAUTHORIZED)
      expect(page).toContain(en['signIn.button'])
      expect(page).not.toContain(PHONE_LAST4)
    }

    await expect(statusOf(otp, get(ROUTE.STYLE))).resolves.toBe(HTTP_STATUS.OK)
  })

  it('opens the page that was asked for', async () => {
    const { otp } = liveOtp(WITH_PASSWORD)
    const response = await signIn(otp, PHRASE, { wanted: LATER_PAGE })

    expect(response.status).toBe(HTTP_STATUS.SEE_OTHER)
    expect(response.headers.get(HEADER.LOCATION)).toBe(LATER_PAGE)

    const headers = { [HEADER.COOKIE]: cookiePairOf(response) }

    await expect(statusOf(otp, new Request(`${ORIGIN}${LATER_PAGE}`, { headers }))).resolves.toBe(HTTP_STATUS.OK)
  })

  it('leads back to the settings without calling a change stored', async () => {
    const settings = `${pathOf(ROUTE.SETTINGS)}?${PARAMETER.DAYS}=1`
    const wanted = `${settings}&${PARAMETER.SAVED}=${SAVED_VALUE}`
    const response = await signIn(liveOtp(WITH_PASSWORD).otp, PHRASE, { wanted })

    expect(response.headers.get(HEADER.LOCATION)).toBe(settings)
  })

  it.each(['https://evil.test/', `//evil.test${pathOf(ROUTE.PANEL)}`, '/elsewhere', '', pathOf(ROUTE.SIGN_OUT)])(
    'leads nowhere but to the panel: %s',
    async wanted => {
      const response = await signIn(liveOtp(WITH_PASSWORD).otp, PHRASE, { wanted })

      expect(response.headers.get(HEADER.LOCATION)).toBe(pathOf(ROUTE.PANEL))
    }
  )

  it('refuses a wrong password and says so', async () => {
    const { otp } = liveOtp(WITH_PASSWORD)
    const response = await signIn(otp, `${PHRASE}!`, { wanted: LATER_PAGE })

    expect(response.status).toBe(HTTP_STATUS.UNAUTHORIZED)
    expect(cookieOf(response)).toBe('')

    const page = await response.text()

    expect(page).toContain(en['signIn.wrong'])
    expect(page).toContain(LATER_PAGE)
    expect(page).not.toContain(PHRASE)

    // Another language or theme still leads to the page that was asked for.
    expect(page).toContain(escapedAddress(`${LATER_PAGE}&${PARAMETER.LOCALE}=tr`))
  })
})

describe('a session', () => {
  it('ends after a working day, with a new password, and when it was tampered with', async () => {
    const { otp } = liveOtp(WITH_PASSWORD)
    const headers = await signedIn(otp)
    const { otp: changed } = liveOtp({ panel: { password: `${PHRASE} staple` } })
    const longer = (headers[HEADER.COOKIE] ?? '').replace(/=\d/, digit => `${digit}9`)

    await expect(statusOf(changed, get(ROUTE.PANEL, headers))).resolves.toBe(HTTP_STATUS.UNAUTHORIZED)

    for (const changedCookie of [longer, `${headers[HEADER.COOKIE] ?? ''}.more`])
      await expect(statusOf(otp, get(ROUTE.PANEL, { [HEADER.COOKIE]: changedCookie }))).resolves.toBe(
        HTTP_STATUS.UNAUTHORIZED
      )

    later(SESSION_HOURS * HOUR_MS - 1)
    await expect(statusOf(otp, get(ROUTE.PANEL, headers))).resolves.toBe(HTTP_STATUS.OK)
    later(1)
    await expect(statusOf(otp, get(ROUTE.PANEL, headers))).resolves.toBe(HTTP_STATUS.UNAUTHORIZED)
  })

  it('is out of reach of scripts, and of plain HTTP where the site is encrypted', async () => {
    const { otp } = liveOtp(WITH_PASSWORD)
    const encrypted = await signIn(otp, PHRASE, { headers: { [HEADER.ORIGIN]: ORIGIN } })
    const plain = await signIn(otp, PHRASE, { headers: { [HEADER.ORIGIN]: PLAIN_SITE } })

    expect(cookieOf(encrypted)).toMatch(/; HttpOnly; SameSite=Lax; Secure$/)
    expect(cookieOf(plain)).toMatch(/; HttpOnly; SameSite=Lax$/)
    expect(cookieOf(await signIn(otp, PHRASE))).toContain('Secure')
  })

  it('is removed by signing out', async () => {
    const { otp } = liveOtp(WITH_PASSWORD)
    const headers = await signedIn(otp)
    const [name = ''] = (headers[HEADER.COOKIE] ?? '').split('=')

    await expect(panelPageOf(otp, headers)).resolves.toContain(en.signOut)

    expect(cookieOf(await otp.handler(postForm(ROUTE.SIGN_OUT)))).toMatch(
      new RegExp(`^${name}=; Path=${otp.basePath}; Max-Age=0`)
    )

    await expect(panelPageOf(openPanel().otp)).resolves.not.toContain(en.signOut)
  })
})

describe('a form', () => {
  it.each([
    ['another site', { [HEADER.FETCH_SITE]: OTHER_SITE }],
    ['a neighbour of ours', { [HEADER.FETCH_SITE]: 'same-site' }]
  ])('is refused from %s', async (_name, headers) => {
    const response = await signIn(liveOtp(WITH_PASSWORD).otp, PHRASE, { headers })

    expect(response.status).toBe(HTTP_STATUS.FORBIDDEN)
  })

  it('is known by its address where the browser says nothing else', async () => {
    const { otp } = liveOtp(WITH_PASSWORD)

    const send = (headers: Record<string, string>): Promise<number> =>
      statusOf(otp, new Request(`${SITE}${ROUTE.SIGN_OUT}`, { method: HTTP_METHOD.POST, headers }))

    await expect(send({ [HEADER.ORIGIN]: ORIGIN })).resolves.toBe(HTTP_STATUS.SEE_OTHER)
    await expect(send({ [HEADER.ORIGIN]: 'null' })).resolves.toBe(HTTP_STATUS.FORBIDDEN)
    await expect(send({ [HEADER.ORIGIN]: 'https://other.test' })).resolves.toBe(HTTP_STATUS.FORBIDDEN)
    await expect(send({})).resolves.toBe(HTTP_STATUS.FORBIDDEN)
  })

  it('may not be larger than any of ours', async () => {
    const response = await signIn(liveOtp(WITH_PASSWORD).otp, 'x'.repeat(MAX_FORM_BYTES))

    expect(response.status).toBe(HTTP_STATUS.PAYLOAD_TOO_LARGE)
  })
})

describe('who may open the panel', () => {
  it.each([
    [{}, NEVER_PUBLIC],
    [{ password: undefined }, NEVER_PUBLIC],
    [{ ...WITH_PASSWORD.panel, ...OPEN_PANEL }, NEVER_PUBLIC],
    [{ password: TOO_SHORT }, '16 to 1024'],
    [{ authorize: true }, NOT_A_FUNCTION]
  ])('refuses a panel that does not properly say who may open it: %j', (panel, message) => {
    expect(() => liveOtp({ panel: panel as unknown as PanelOptions })).toThrow(message)
  })
})

describe('the theme', () => {
  it('follows the device until the reader chooses one', async () => {
    const { otp } = openPanel()
    const response = await otp.handler(get(`${ROUTE.HEALTH}?${PARAMETER.THEME}=${THEME.DARK}`))
    const cookie = cookiePairOf(response)

    expect(response.status).toBe(HTTP_STATUS.SEE_OTHER)
    await expect(panelPageOf(otp)).resolves.toContain('data-theme=""')

    await expect(panelPageOf(otp, { [HEADER.COOKIE]: cookie })).resolves.toContain(`data-theme="${THEME.DARK}"`)
  })

  it('can be chosen before signing in', async () => {
    const response = await liveOtp(WITH_PASSWORD).otp.handler(get(`${ROUTE.PANEL}?${PARAMETER.THEME}=${THEME.LIGHT}`))

    expect(response.status).toBe(HTTP_STATUS.SEE_OTHER)
    expect(cookiePairOf(response)).toContain(`${THEME_COOKIE}=${THEME.LIGHT}`)
  })
})
