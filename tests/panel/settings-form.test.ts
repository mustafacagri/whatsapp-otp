import { describe, expect, it } from 'vitest'
import type { WhatsAppOtp } from '../../src/index.ts'
import { SETTING } from '../../src/options/overrides.ts'
import { ACTION, ACTION_FIELD, beforeOf, SEEN_AT_FIELD } from '../../src/panel/pages/settings.ts'
import { PARAMETER } from '../../src/panel/view.ts'
import { HEADER, HTTP_METHOD, HTTP_STATUS, PROTOCOL, ROUTE } from '../../src/shared/constants.ts'
import { SECOND_MS } from '../../src/shared/time.ts'
import {
  changeSettings,
  en,
  fieldsIn,
  freezeClock,
  later,
  LIVE_DAILY_LIMIT,
  MONTH,
  openPanel,
  ORIGIN,
  postForm,
  resumeSending,
  seenAtIn,
  settingsPageOf,
  SITE,
  statusOf,
  t
} from '../helpers/support.ts'

const PLAIN_ORIGIN = ORIGIN.replace(PROTOCOL.SECURE, PROTOCOL.PLAIN)
const DEFAULT_CLIENT_HOUR = '20'
const SEEN = '21'
const LOWER = '5'
const MANY_CODES = 900
const FIRST_CODE = 1100
const PERIOD = `${PARAMETER.DAYS}=${MONTH}`
const CHANGED_NOTE = en['settings.changedAt'].split('{')[0] ?? ''

freezeClock()

const limitOf = async (otp: WhatsAppOtp): Promise<number> => {
  const { today } = await otp.health()

  return today.limit
}

describe('going back to the values of the code', () => {
  it('does not undo what somebody else changed since the page was opened', async () => {
    const { otp } = openPanel()

    await changeSettings(otp, ACTION.SAVE, { [SETTING.DAILY]: SEEN })

    const old = fieldsIn(await settingsPageOf(otp))

    await changeSettings(otp, ACTION.SAVE, { [SETTING.DAILY]: LOWER })

    const answer = await changeSettings(otp, ACTION.RESET, old)

    expect(answer.status).toBe(HTTP_STATUS.BAD_REQUEST)
    await expect(limitOf(otp)).resolves.toBe(Number(LOWER))

    const page = await answer.text()

    expect(page).toContain(t('settings.resetConflict', { value: LOWER }))

    const told = fieldsIn(page)

    await changeSettings(otp, ACTION.RESET, told)
    await expect(limitOf(otp)).resolves.toBe(LIVE_DAILY_LIMIT)
  })
})

describe('a page that was left open', () => {
  it('does not reset a limit that it did not show', async () => {
    const { otp } = openPanel()

    await changeSettings(otp, ACTION.SAVE, { [SETTING.CLIENT_HOUR]: LOWER })

    const old = fieldsIn(await settingsPageOf(otp))

    delete old[beforeOf(SETTING.DAILY)]
    await changeSettings(otp, ACTION.SAVE, { [SETTING.DAILY]: LOWER })
    await changeSettings(otp, ACTION.RESET, old)

    const fields = fieldsIn(await settingsPageOf(otp))

    expect(old[SETTING.CLIENT_HOUR]).toBe(LOWER)
    expect(fields[SETTING.CLIENT_HOUR]).toBe(DEFAULT_CLIENT_HOUR)
    expect(fields[SETTING.DAILY]).toBe(LOWER)
  })

  it('does not start sending that somebody has stopped again since', async () => {
    const { otp } = openPanel()

    await changeSettings(otp, ACTION.PAUSE)

    const old = seenAtIn(await settingsPageOf(otp))

    // All in one millisecond.
    await resumeSending(otp)
    await changeSettings(otp, ACTION.PAUSE)

    const answer = await changeSettings(otp, ACTION.RESUME, { [SEEN_AT_FIELD]: old })
    const page = await answer.text()

    expect(answer.status).toBe(HTTP_STATUS.BAD_REQUEST)
    expect(page).toContain(en['settings.outdated'])
    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: true })

    await changeSettings(otp, ACTION.RESUME, { [SEEN_AT_FIELD]: seenAtIn(page) })
    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: false })
  })

  it('has nothing to complain about when sending was started already', async () => {
    const { otp } = openPanel()

    await changeSettings(otp, ACTION.PAUSE)

    const old = seenAtIn(await settingsPageOf(otp))

    await resumeSending(otp)
    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: false })

    await expect(changeSettings(otp, ACTION.RESUME, { [SEEN_AT_FIELD]: old })).resolves.toMatchObject({
      status: HTTP_STATUS.SEE_OTHER
    })

    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: false })
  })
})

describe('the settings form', () => {
  it('can be sent again with hundreds of area codes', async () => {
    const { otp } = openPanel()
    const codes = Array.from({ length: MANY_CODES }, (_, index) => `+${FIRST_CODE + index}`).join(', ')

    await changeSettings(otp, ACTION.SAVE, { [SETTING.COUNTRIES]: codes })

    const fields = fieldsIn(await settingsPageOf(otp))

    expect(fields[beforeOf(SETTING.COUNTRIES)]).toBe(codes)

    const again = await changeSettings(otp, ACTION.SAVE, fields)

    expect(again.status).toBe(HTTP_STATUS.SEE_OTHER)
  })

  it('stores nothing, not even a time, when nothing was changed', async () => {
    const { otp } = openPanel()
    const fields = fieldsIn(await settingsPageOf(otp))

    later(SECOND_MS)

    const { status } = await changeSettings(otp, ACTION.SAVE, fields)

    expect(status).toBe(HTTP_STATUS.SEE_OTHER)
    await expect(settingsPageOf(otp)).resolves.not.toContain(CHANGED_NOTE)
  })

  it('knows its own buttons only', async () => {
    const { otp } = openPanel()

    await expect(statusOf(otp, postForm(ROUTE.SETTINGS))).resolves.toBe(HTTP_STATUS.BAD_REQUEST)
  })

  it('keeps the period of the other pages', async () => {
    const { otp } = openPanel()
    const answer = await otp.handler(postForm(`${ROUTE.SETTINGS}?${PERIOD}`, { [ACTION_FIELD]: ACTION.PAUSE }))

    expect(answer.headers.get(HEADER.LOCATION)).toContain(PERIOD)
  })

  it.each([
    [ORIGIN, ORIGIN, HTTP_STATUS.SEE_OTHER],
    [ORIGIN, PLAIN_ORIGIN, HTTP_STATUS.FORBIDDEN],
    [PLAIN_ORIGIN, ORIGIN, HTTP_STATUS.SEE_OTHER]
  ])('sent to %s from %s, by a browser that names only the origin, answers %i', async (site, origin, status) => {
    const { otp } = openPanel()

    const request = new Request(`${SITE.replace(ORIGIN, site)}${ROUTE.SETTINGS}`, {
      method: HTTP_METHOD.POST,
      headers: { [HEADER.ORIGIN]: origin },
      body: new URLSearchParams({ [ACTION_FIELD]: ACTION.PAUSE })
    })

    await expect(statusOf(otp, request)).resolves.toBe(status)
  })
})
