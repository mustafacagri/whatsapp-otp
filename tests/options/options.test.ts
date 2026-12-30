import { describe, expect, it } from 'vitest'
import { createWhatsAppOtp } from '../../src/index.ts'
import { SIGN_IN_FIELD } from '../../src/panel/pages/sign-in.ts'
import { HEADER, HTTP_STATUS, PACKAGE_NAME, ROUTE, SECRET_COMMAND } from '../../src/shared/constants.ts'
import { IN_MEMORY } from '../../src/storage/database.ts'
import { createTestWhatsAppOtp } from '../../src/testing.ts'
import { SECRET } from '../helpers/fixtures.ts'
import {
  cookiePairOf,
  get,
  hook,
  LIVE_OPTIONS,
  liveOtp,
  OPEN_PANEL,
  ORIGIN,
  PHRASE,
  postForm,
  statusOf,
  textOf,
  WEBHOOK,
  WITH_PASSWORD
} from '../helpers/support.ts'

const BASE_PATH_FIELD = 'basePath'

describe('the options', () => {
  it.each([
    [{ secret: SECRET.slice(2) }, SECRET_COMMAND],
    [{ dailySendLimit: 0 }, 'dailySendLimit'],
    [{ allowedCallingCodes: [] }, 'refuse every number'],
    [{ timeZone: 'Mars/Base' }, 'IANA'],
    [{ limits: { resendAfterSeconds: 7200 } }, 'at most 3600'],
    [{ basePath: 'otp' }, BASE_PATH_FIELD],
    [{ basePath: '/otp/..' }, BASE_PATH_FIELD],
    [{ template: { name: 'x', language: 'Turkish' } }, 'language']
  ])('refuses %j at once', (options, message) => {
    expect(() => liveOtp(options)).toThrow(message)
  })

  it('takes a limit or panel option set to undefined as left out', () => {
    const limits = { perPhonePerDay: undefined }

    expect(() => liveOtp({ limits, panel: { ...OPEN_PANEL, locale: undefined } })).not.toThrow()
  })

  it('refuses limits that would vanish with the process', () => {
    const options = { ...LIVE_OPTIONS, dailySendLimit: 1, database: IN_MEMORY }

    expect(() => createWhatsAppOtp(options)).toThrow('must be a file')
  })
})

describe('an instance', () => {
  it('keeps the settings it was checked with when the object changes later', async () => {
    const panel = { authorize: () => false }
    const webhook = { ...WEBHOOK }
    const { otp } = liveOtp({ panel, webhook })

    panel.authorize = () => true
    webhook.appSecret = 'another'

    await expect(statusOf(otp, get(ROUTE.PANEL))).resolves.toBe(HTTP_STATUS.FORBIDDEN)
    await expect(statusOf(otp, hook({}))).resolves.toBe(HTTP_STATUS.OK)
  })
})

describe('a `basePath` of your own', () => {
  const basePath = '/admin/otp'
  const site = `${ORIGIN}${basePath}`

  const at = (route: string) => `${site}${route}`

  it('leads to the dashboard and the webhook, and back', async () => {
    const { otp } = liveOtp({ basePath, ...WITH_PASSWORD })
    const signIn = await otp.handler(postForm(ROUTE.SIGN_IN, { [SIGN_IN_FIELD.SECRET]: PHRASE }, {}, site))
    const page = await textOf(otp, new Request(at(ROUTE.PANEL), { headers: { [HEADER.COOKIE]: cookiePairOf(signIn) } }))

    expect(otp.webhookPath).toBe(`${basePath}${ROUTE.WEBHOOK}`)
    expect(signIn.headers.get(HEADER.LOCATION)).toBe(`${basePath}${ROUTE.PANEL}`)
    expect(signIn.headers.get(HEADER.SET_COOKIE)).toContain(`Path=${basePath}`)
    expect(page).toContain(`href="${basePath}${ROUTE.SETTINGS}`)
    expect(page).not.toContain(`"/${PACKAGE_NAME}/`)
    await expect(statusOf(otp, get(ROUTE.PANEL))).resolves.toBe(HTTP_STATUS.NOT_FOUND)
    await expect(statusOf(otp, new Request(at(ROUTE.WEBHOOK)))).resolves.toBe(HTTP_STATUS.FORBIDDEN)
  })
})

describe('a dashboard that is switched off', () => {
  it.each([
    ['the package', () => createWhatsAppOtp({ ...LIVE_OPTIONS, panel: false })],
    ['test mode', () => createTestWhatsAppOtp({ onCode: () => {}, panel: false })]
  ])('is not there in %s', async (_name, create) => {
    await expect(statusOf(create(), get(ROUTE.PANEL))).resolves.toBe(HTTP_STATUS.NOT_FOUND)
  })
})
