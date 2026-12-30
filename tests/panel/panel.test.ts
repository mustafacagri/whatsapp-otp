import { describe, expect, it, vi } from 'vitest'
import type { WhatsAppOtpOptions } from '../../src/index.ts'
import { PANEL_ROUTES } from '../../src/panel/handler.ts'
import { maskedNumber, PARAMETER } from '../../src/panel/view.ts'
import { HEADER, HTTP_METHOD, HTTP_STATUS, RECEIPT_STATUS, ROUTE } from '../../src/shared/constants.ts'
import { WEEKDAYS } from '../../src/shared/time.ts'
import { Database } from '../../src/storage/database.ts'
import { createTestWhatsAppOtp } from '../../src/testing.ts'
import { ANYBODY, NATIONAL_PHONE, PHONE, PHONE_LAST4 } from '../helpers/fixtures.ts'
import {
  codeIn,
  CURRENCY,
  en,
  get,
  liveOtp,
  meetLock,
  MONTH,
  OPEN_PANEL,
  openPanel,
  ORIGIN,
  OWN_TITLE,
  panelPageOf,
  pathOf,
  silenced,
  startedPanel,
  statusOf,
  tellerOf,
  textOf,
  tr
} from '../helpers/support.ts'

const DAYS_TEXT = 'period.last'
const ANY_TEXT = 'x'
const NEEDS_HYPHEN = 'hyphen'
const UNTRANSLATED = 'fr'
const NO_TEXTS = 'no texts'
const FOUND = 302
const LIST_TITLE = 'Kod kayıtları'

/** A mistake that types do not stop in plain JavaScript. */
const sayYes = () => 'yes' as unknown as boolean

describe('who sees the page', () => {
  it('asks authorize for the page and its style sheet, and passes its answer on', async () => {
    const { otp } = liveOtp({ panel: { authorize: () => false } })

    const redirecting = liveOtp({
      panel: { authorize: () => Response.redirect(`${ORIGIN}/login`) }
    })

    for (const route of PANEL_ROUTES) await expect(statusOf(otp, get(route))).resolves.toBe(HTTP_STATUS.FORBIDDEN)

    const { status, headers } = await redirecting.otp.handler(get(ROUTE.PANEL))

    expect([status, headers.get(HEADER.LOCATION)]).toEqual([FOUND, `${ORIGIN}/login`])
  })

  it('does not exist unless it is asked for, and takes no form on a page without one', async () => {
    const post = new Request(get(ROUTE.PANEL), { method: HTTP_METHOD.POST })

    await expect(statusOf(liveOtp().otp, get(ROUTE.PANEL))).resolves.toBe(HTTP_STATUS.NOT_FOUND)
    await expect(statusOf(liveOtp().otp, get(`${ROUTE.PANEL}/`))).resolves.toBe(HTTP_STATUS.NOT_FOUND)
    await expect(statusOf(openPanel().otp, post)).resolves.toBe(HTTP_STATUS.METHOD_NOT_ALLOWED)
  })

  it('is found with a slash at the end, too', async () => {
    const { headers, status } = await openPanel().otp.handler(get(`${ROUTE.PANEL}/?${PARAMETER.DAYS}=${MONTH}`))

    expect(status).toBe(HTTP_STATUS.PERMANENT_REDIRECT)
    expect(headers.get(HEADER.LOCATION)).toBe(`${pathOf(ROUTE.PANEL)}?${PARAMETER.DAYS}=${MONTH}`)
  })

  it('opens for nothing but true', async () => {
    const { otp } = liveOtp({ panel: { authorize: sayYes } })

    await expect(statusOf(otp, get(ROUTE.PANEL))).resolves.toBe(HTTP_STATUS.FORBIDDEN)
  })
})

describe('the safety of the page', () => {
  it('shows masked rows, escapes what the application stored, and runs no script', async () => {
    const { otp, meta } = liveOtp({ panel: { ...OPEN_PANEL, locale: 'tr' } })

    await otp.start({ ...ANYBODY, to: PHONE, ref: '<script>alert(1)</script>' })

    const response = await otp.handler(
      get(`${ROUTE.RECORDS}?${PARAMETER.SEARCH}=%22%3E%3Cimg%3E&${PARAMETER.DAYS}=${WEEKDAYS}`)
    )

    const all = await panelPageOf(otp)
    const searched = await response.text()
    const both = all + searched

    expect(response.headers.get(HEADER.CACHE_CONTROL)).toBe('no-store')
    expect(all).toContain(maskedNumber(PHONE_LAST4))
    expect(all).toContain('&lt;script&gt;')
    expect(both).not.toMatch(/<script|<img|style=/)
    expect(both).not.toContain(NATIONAL_PHONE)
    expect(all).not.toContain(codeIn(meta))
  })

  it('lets no text leave its place', async () => {
    const { otp } = openPanel()

    await otp.start({ ...ANYBODY, to: PHONE, ref: "o'neil" })

    const page = await textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.SEARCH}=${encodeURIComponent('" autofocus x="')}`))

    expect(page).toContain('&quot; autofocus x=&quot;')
    expect(page).not.toContain('" autofocus')
    await expect(panelPageOf(otp)).resolves.toContain('o&#39;neil')
  })

  it('allows the browser its style sheet and font and nothing else', async () => {
    const { otp } = openPanel()
    const { headers } = await otp.handler(get(ROUTE.PANEL))

    expect(headers.get(HEADER.CONTENT_SECURITY_POLICY)).toBe(
      "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    )
  })
})

describe('the page', () => {
  it('says that it is in test mode', async () => {
    const otp = createTestWhatsAppOtp({ onCode: () => {}, panel: OPEN_PANEL })

    await expect(panelPageOf(otp)).resolves.toContain(en.testMode)
  })

  it('has the numbers of the chart as a table', async () => {
    const { otp } = await startedPanel()
    const page = await textOf(otp, get(`${ROUTE.PANEL}?${PARAMETER.DAYS}=${WEEKDAYS}`))
    const [, table = ''] = /<details>(.*?)<\/details>/s.exec(page) ?? []

    expect(table.match(/<th scope="row">/g)).toHaveLength(WEEKDAYS)
    expect(table).toContain('<td>1</td>')
  })

  it('tells an empty list from filters that match nothing, and offers the way back', async () => {
    const { otp } = openPanel()
    const empty = await textOf(otp, get(ROUTE.RECORDS))
    const filtered = await textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.PURPOSE}=none`))

    expect(empty).toContain(en['list.empty'])
    expect(empty).not.toContain(en['filter.clear'])

    const olderPage = await textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.PAGE}=9`))

    expect(olderPage).not.toContain(en['filter.clear'])
    expect(filtered).toContain(en['list.noMatchHere'])
    expect(filtered).toContain(en['filter.clear'])
    expect(filtered).not.toContain(en['list.hint'])
  })

  it('shows a cost below one cent', async () => {
    const pricePerMessage = { amount: 0.0009, currency: CURRENCY }
    const { otp } = await startedPanel({ pricePerMessage })

    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
    await expect(panelPageOf(otp)).resolves.toContain('$0.0009')
  })
})

describe('a text of the panel', () => {
  it('can be changed one by one, over a built-in language', async () => {
    const messages = { tr: { list: LIST_TITLE, [DAYS_TEXT]: 'şu son {days} gün' } }
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, locale: 'tr-TR', messages } })
    const page = await panelPageOf(otp)

    expect(page).toContain(LIST_TITLE)
    expect(page).toContain(`şu son ${MONTH} gün`)
    expect(page).toContain(tr.recent)
  })

  it.each([
    [{ messages: { de: { [DAYS_TEXT]: '{count} Tage' } } }, '{count}'],
    [{ messages: { de: { [DAYS_TEXT]: '{{days}} Tage' } } }, 'brace'],
    [{ messages: { de: { title: 1 } } }, 'must be a text or a function'],
    [{ messages: { title: ANY_TEXT } }, 'title'],
    [{ messages: { de_DE: {} } }, 'by language'],
    [{ locale: 'en_US' }, NEEDS_HYPHEN],
    [{ locale: 123 }, NEEDS_HYPHEN],
    [{ locale: UNTRANSLATED }, NO_TEXTS],
    [{ locale: 'pt-BR', messages: { 'pt-PT': { title: 'Códigos' } } }, NO_TEXTS],
    [{ locale: UNTRANSLATED, messages: { fr: { constructor: ANY_TEXT } } }, NO_TEXTS]
  ])('is checked at the start: %j', (texts, message) => {
    const panel = { ...OPEN_PANEL, ...texts } as NonNullable<WhatsAppOtpOptions['panel']>

    expect(() => liveOtp({ panel })).toThrow(message)
  })

  it('may be in a regional form of a language that has texts', () => {
    expect(() => liveOtp({ panel: { ...OPEN_PANEL, locale: 'en-GB' } })).not.toThrow()
  })

  it('may still name a text that a new version no longer has', async () => {
    const warn = silenced('warn')
    const messages = { en: { titel: ANY_TEXT, list: OWN_TITLE } }
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, messages } })

    expect(warn.mock.calls.join(',')).toContain('titel')
    await expect(panelPageOf(otp)).resolves.toContain(OWN_TITLE)
  })

  it('counts as left out when it is undefined', async () => {
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, messages: { en: { list: undefined } } } })

    await expect(panelPageOf(otp)).resolves.toContain(en.list)
  })

  it('is escaped too', async () => {
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, messages: { en: { title: '<b>x</b>' } } } })
    const page = await panelPageOf(otp)

    expect(page).toContain('&lt;b&gt;x')
    expect(page).not.toContain('<b>')
  })
})

describe('a page while another process holds the database', () => {
  it('asks to come back in a moment', async () => {
    const { otp } = openPanel()

    await otp.ready()
    vi.spyOn(Database.prototype, 'get').mockImplementationOnce(meetLock)

    const { status, headers } = await otp.handler(get(ROUTE.PANEL))

    expect(status).toBe(HTTP_STATUS.UNAVAILABLE)
    expect(Number(headers.get(HEADER.RETRY_AFTER))).toBeGreaterThan(0)
  })
})
