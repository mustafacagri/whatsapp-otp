import { describe, expect, it } from 'vitest'
import { LANGUAGE_COOKIE } from '../../src/panel/language.ts'
import { PARAMETER } from '../../src/panel/view.ts'
import { HEADER, HTTP_STATUS, MIME, PACKAGE_NAME, ROUTE } from '../../src/shared/constants.ts'
import { cookiePairOf, en, get, liveOtp, OPEN_PANEL, openPanel, panelPageOf, tr } from '../helpers/support.ts'

const GERMAN_TITLE = 'Prüfungen'
const BRITISH_TAG = 'en-GB'
const AMERICAN_TAG = 'en-US'
const AMERICAN = 'American'
const BRITISH = 'British'
const SIMPLIFIED = '验证'
const TRADITIONAL = '驗證'
const TURKISH_FIRST = 'tr-TR,tr;q=0.9, en;q=0.8'
const IN_TURKISH = `${ROUTE.RECORDS}?${PARAMETER.LOCALE}=tr&${PARAMETER.PAGE}=2`

describe('the language of the dashboard', () => {
  it('is what the browser asks for, or English', async () => {
    const { otp } = openPanel()

    const pageFor = (languages: string): Promise<string> => panelPageOf(otp, { [HEADER.ACCEPT_LANGUAGE]: languages })

    await expect(pageFor(TURKISH_FIRST)).resolves.toContain(tr.recent)
    await expect(pageFor('fi, *;q=0.5')).resolves.toContain(en.recent)
    await expect(pageFor('tr;q=0, en')).resolves.toContain(en.recent)
    await expect(pageFor('en;q=0.2, tr;q=0.7')).resolves.toContain(tr.recent)
    await expect(pageFor('not a language')).resolves.toContain(en.recent)

    // What is no weight counts for nothing.
    for (const wrong of ['tr;q=2, en', 'tr;x=1, en', 'tr;q=, en'])
      await expect(pageFor(wrong)).resolves.toContain(en.recent)
  })

  it('is yours when you set one, until the reader chooses another', async () => {
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, locale: 'en' } })
    const asked = { [HEADER.ACCEPT_LANGUAGE]: TURKISH_FIRST }

    await expect(panelPageOf(otp, asked)).resolves.toContain(en.recent)

    const answer = await otp.handler(get(IN_TURKISH))
    const { status, headers } = answer
    const cookie = cookiePairOf(answer)

    expect(status).toBe(HTTP_STATUS.SEE_OTHER)
    expect(headers.get(HEADER.LOCATION)).toMatch(/\/panel\/verifications\?page=2$/)
    await expect(panelPageOf(otp, { [HEADER.COOKIE]: `other=1; ${cookie}` })).resolves.toContain(tr.recent)
  })

  it('can be one you add, beside the built-in ones', async () => {
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, messages: { de: { recent: GERMAN_TITLE } } } })
    const page = await panelPageOf(otp, { [HEADER.ACCEPT_LANGUAGE]: 'de-AT' })

    expect(page).toContain('<html lang="de"')
    expect(page).toContain(GERMAN_TITLE)
    expect(page).toContain(en.list)

    for (const name of ['Deutsch', 'English', 'Türkçe']) expect(page).toContain(name)
  })

  it('is the one in the script that the browser asks for', async () => {
    const messages = { 'zh-Hans': { title: SIMPLIFIED }, 'zh-Hant': { title: TRADITIONAL } }
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, messages } })

    await expect(panelPageOf(otp, { [HEADER.ACCEPT_LANGUAGE]: 'zh-HK' })).resolves.toContain(TRADITIONAL)
    await expect(panelPageOf(otp, { [HEADER.ACCEPT_LANGUAGE]: 'zh-SG' })).resolves.toContain(SIMPLIFIED)
  })

  it('is not taken from an unknown one', async () => {
    const { otp } = openPanel()
    const { status, headers } = await otp.handler(get(`${ROUTE.PANEL}?${PARAMETER.LOCALE}=xx`))

    expect(status).toBe(HTTP_STATUS.OK)
    expect(headers.get(HEADER.SET_COOKIE)).toBeNull()
  })
})

describe('the font', () => {
  it('comes from the package and may be kept', async () => {
    const { otp } = openPanel()
    const response = await otp.handler(get(ROUTE.FONT))

    expect(response.headers.get(HEADER.CONTENT_TYPE)).toBe(MIME.FONT)
    expect(response.headers.get(HEADER.CACHE_CONTROL)).toContain('immutable')
    expect(Buffer.from(await response.arrayBuffer()).toString('latin1')).toMatch(/^wOF2/)
  })
})

describe('one language in two spellings', () => {
  it('is one choice, and the one the browser means', async () => {
    const { otp } = liveOtp({
      panel: {
        ...OPEN_PANEL,
        messages: { [BRITISH_TAG]: { title: BRITISH }, [AMERICAN_TAG.toLowerCase()]: { title: AMERICAN } }
      }
    })

    await expect(panelPageOf(otp, { [HEADER.ACCEPT_LANGUAGE]: AMERICAN_TAG.toUpperCase() })).resolves.toContain(
      AMERICAN
    )
  })

  it('is the one a cookie remembers', async () => {
    const { otp } = liveOtp({
      panel: { ...OPEN_PANEL, messages: { [BRITISH_TAG]: { title: BRITISH }, [AMERICAN_TAG]: { title: AMERICAN } } }
    })

    await expect(
      panelPageOf(otp, { [HEADER.COOKIE]: `${PACKAGE_NAME}-${LANGUAGE_COOKIE}=${AMERICAN_TAG.toLowerCase()}` })
    ).resolves.toContain(AMERICAN)
  })

  it('falls back to the English there is', async () => {
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, messages: { [BRITISH_TAG]: { title: BRITISH } } } })

    await expect(panelPageOf(otp)).resolves.toContain(BRITISH)
  })
})
