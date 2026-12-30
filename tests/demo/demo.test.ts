import http from 'node:http'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EXIT, runCommand } from '../../src/cli/commands.ts'
import { WITHOUT_WHATSAPP } from '../../src/demo/meta.ts'
import { startDemo, type Demo } from '../../src/demo/server.ts'
import { ACTION, FIELD } from '../../src/demo/session.ts'
import { DEMO_TEXTS, demoTranslator } from '../../src/demo/texts.ts'
import { NO_REDIRECT } from '../../src/meta/vocabulary.ts'
import { CODE_DIGITS, LIFETIME_MS, MAX_MISSES } from '../../src/options/policy.ts'
import * as settingsForm from '../../src/panel/pages/settings.ts'
import { SIGN_IN_FIELD } from '../../src/panel/pages/sign-in.ts'
import { maskedNumber } from '../../src/panel/view.ts'
import { COMMAND, HEADER, HTTP_METHOD, HTTP_STATUS, ROUTE, SAME_ORIGIN } from '../../src/shared/constants.ts'
import { MINUTE_MS, SECOND_MS } from '../../src/shared/time.ts'
import { OTHER_PHONE, PHONE, PHONE_LAST4, phoneAt } from '../helpers/fixtures.ts'
import { cookiePairOf, fakeDate, later, OTHER_SITE, postForm, releaseClock, seenAtIn } from '../helpers/support.ts'

const DEMO_LANGUAGE = 'en'
const { en, tr } = DEMO_TEXTS
const say = demoTranslator(DEMO_LANGUAGE)
const CODE_ON_PHONE = new RegExp(String.raw`<strong>(\d{${CODE_DIGITS}})</strong>`)
const TOO_LARGE = 5000

/** A demo sends months of codes before it opens, which takes long on a busy machine. */
const START_LIMIT_MS = MINUTE_MS
let demo: Demo

const withoutWhatsApp = (phone: string): string => `${phone.slice(0, -WITHOUT_WHATSAPP.length)}${WITHOUT_WHATSAPP}`

beforeAll(async () => {
  demo = await startDemo(DEMO_LANGUAGE, 0)
}, START_LIMIT_MS)

afterAll(() => demo.close())

const pageAt = async (url: string): Promise<string> => {
  const response = await fetch(url)

  return response.text()
}

const addressOf = (route: string): string => demo.panelUrl.replace(ROUTE.PANEL, route)

/** Signs in to the dashboard, as a browser would. */
const panelCookie = async (): Promise<string> => {
  const form = postForm(ROUTE.SIGN_IN, { [SIGN_IN_FIELD.SECRET]: demo.phrase }, {}, addressOf(''))
  const response = await fetch(form, { redirect: NO_REDIRECT })

  return cookiePairOf(response)
}

/** Changes a setting in the dashboard, signed in. */
const inPanel = async (action: string): Promise<void> => {
  const headers = { [HEADER.COOKIE]: await panelCookie() }
  const page = await fetch(addressOf(ROUTE.SETTINGS), { headers })

  const fields = {
    [settingsForm.ACTION_FIELD]: action,
    [settingsForm.SEEN_AT_FIELD]: seenAtIn(await page.text())
  }

  const { status } = await fetch(postForm(ROUTE.SETTINGS, fields, headers, addressOf('')), { redirect: NO_REDIRECT })

  expect(status).toBe(HTTP_STATUS.SEE_OTHER)
}

/** Presses a button of the site and reads the page that follows. */
const press = async (action: string, fields: Record<string, string> = {}): Promise<string> => {
  const response = await fetch(postForm('', { [FIELD.ACTION]: action, ...fields }, {}, demo.url))

  return response.text()
}

describe('the demo', () => {
  beforeEach(() => {
    fakeDate()
  })

  afterEach(releaseClock)

  it('signs a visitor in with the code on the phone, and shows it in the dashboard', async () => {
    const asked = await press(ACTION.START, { [FIELD.PHONE]: PHONE })
    const [, code = ''] = CODE_ON_PHONE.exec(asked) ?? []

    await expect(press(ACTION.CHECK, { [FIELD.CODE]: 'abc' })).resolves.toContain(
      say('code.wrong', { count: MAX_MISSES })
    )

    await expect(press(ACTION.RESEND)).resolves.toContain(say('code.wait', { time: '1 minute' }))
    await expect(press(ACTION.CHECK, { [FIELD.CODE]: code })).resolves.toContain(en['done.title'])

    const signIn = await pageAt(demo.panelUrl)

    expect(signIn).toContain(demo.phrase)
    expect(signIn).not.toContain(PHONE_LAST4)

    const opened = await fetch(demo.panelUrl, { headers: { [HEADER.COOKIE]: await panelCookie() } })
    const panel = await opened.text()

    expect(panel).toContain(maskedNumber(PHONE_LAST4))
    expect(panel).toContain(en.demo)
  })

  it('says that a number is not on WhatsApp, and lets the visitor change it', async () => {
    await expect(press(ACTION.START, { [FIELD.PHONE]: withoutWhatsApp(PHONE) })).resolves.toContain(
      en['code.undelivered']
    )

    await expect(press(ACTION.CHANGE)).resolves.toContain(en['phone.title'])
  })

  it('does not claim a second message when it failed or was never sent', async () => {
    await press(ACTION.START, {
      [FIELD.PHONE]: withoutWhatsApp(OTHER_PHONE)
    })

    later(MINUTE_MS)
    await expect(press(ACTION.RESEND)).resolves.toContain(en['code.undelivered'])
    later(LIFETIME_MS - MINUTE_MS - SECOND_MS)
    await expect(press(ACTION.RESEND)).resolves.toContain(en['code.tooLate'])
  })

  it('does not claim a second message when sending was stopped', async () => {
    await press(ACTION.START, { [FIELD.PHONE]: phoneAt(1) })
    await inPanel(settingsForm.ACTION.PAUSE)

    try {
      await expect(press(ACTION.RESEND)).resolves.toContain(en['phone.refused'])
    } finally {
      await inPanel(settingsForm.ACTION.RESUME)
    }
  })
})

describe('the demo server', () => {
  it('answers its own pages only', async () => {
    const { host: own, port } = new URL(demo.url)

    const status = (host: string, method: string, site: string) =>
      new Promise<number | undefined>((resolve, reject) => {
        const headers = { host, [HEADER.FETCH_SITE]: site }

        http
          .request(demo.url, { method, headers }, response => {
            response.resume()
            resolve(response.statusCode)
          })
          .on('error', reject)
          .end()
      })

    await expect(status(own, HTTP_METHOD.GET, OTHER_SITE)).resolves.toBe(HTTP_STATUS.OK)
    await expect(status(own, HTTP_METHOD.OPTIONS, OTHER_SITE)).resolves.toBe(HTTP_STATUS.METHOD_NOT_ALLOWED)
    await expect(status(own, HTTP_METHOD.POST, OTHER_SITE)).resolves.toBe(HTTP_STATUS.FORBIDDEN)
    await expect(status(`other.test:${port}`, HTTP_METHOD.GET, OTHER_SITE)).resolves.toBe(HTTP_STATUS.FORBIDDEN)
  })

  it('refuses a form that does not say where it comes from', async () => {
    const response = await fetch(demo.url, { method: HTTP_METHOD.POST })

    expect(response.status).toBe(HTTP_STATUS.FORBIDDEN)
  })

  it('refuses a form that is too large', async () => {
    const response = await fetch(demo.url, {
      method: HTTP_METHOD.POST,
      headers: { [HEADER.FETCH_SITE]: SAME_ORIGIN },
      body: 'x'.repeat(TOO_LARGE)
    })

    expect(response.status).toBe(HTTP_STATUS.PAYLOAD_TOO_LARGE)
  })

  it('runs no script and serves nothing else', async () => {
    const home = await fetch(demo.url)
    const other = await fetch(`${demo.url}/other`)

    expect(home.headers.get(HEADER.CONTENT_SECURITY_POLICY)).toContain("default-src 'none'")
    await expect(home.text()).resolves.not.toContain('<script')
    expect(other.status).toBe(HTTP_STATUS.NOT_FOUND)
  })
})

describe('the demo command', () => {
  it(
    'prints both addresses, speaks Turkish and ends when it is stopped',
    async () => {
      const lines: string[] = []
      let page = ''

      const terminal = {
        env: {},
        fetch,
        print: (line: string) => lines.push(line),
        confirm: () => Promise.resolve(false),
        untilStopped: async () => {
          const [url = ''] = /http\S+/.exec(lines[0] ?? '') ?? []

          page = await pageAt(url)
        }
      }

      await expect(runCommand(COMMAND.DEMO, ['tr'], terminal)).resolves.toBe(EXIT.OK)
      expect(page).toContain(tr['phone.title'])
      expect(lines.join(' ')).toContain(ROUTE.PANEL)
      await expect(runCommand(COMMAND.DEMO, ['xx'], terminal)).rejects.toThrow('en and tr')
    },
    START_LIMIT_MS
  )
})
