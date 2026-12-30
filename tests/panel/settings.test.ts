import { describe, expect, it, vi } from 'vitest'
import { ON, SETTING, type SettingName } from '../../src/options/overrides.ts'
import { ACTION, ACTION_FIELD, beforeOf } from '../../src/panel/pages/settings.ts'
import { PARAMETER, SAVED_VALUE } from '../../src/panel/view.ts'
import {
  BLOCK_REASON,
  DELIVERY_STATE,
  DISPATCH_STATUS,
  HTTP_STATUS,
  LIMIT_REASON,
  PREVENTED_REASON,
  ROUTE
} from '../../src/shared/constants.ts'
import { HOUR_MS } from '../../src/shared/time.ts'
import { Database } from '../../src/storage/database.ts'
import {
  ACCESS_TOKEN,
  ANYBODY,
  COUNTRY_CODE,
  FOREIGN_PHONE,
  GERMAN_CODE,
  LANGUAGE,
  OTHER_PHONE,
  REQUEST,
  SECRET
} from '../helpers/fixtures.ts'
import {
  changeSettings,
  codeIn,
  CURRENCY,
  en,
  fieldsIn,
  freezeClock,
  healthPageOf,
  itemsOf,
  later,
  LIVE_DAILY_LIMIT,
  liveOtp,
  OPEN_PANEL,
  openPanel,
  panelPageOf,
  postForm,
  resetSettings,
  resumeSending,
  REUSED,
  settingsPageOf,
  startAt,
  startedPanel,
  statusOf,
  t,
  temporaryDatabases,
  tokenOf,
  WAIT_MS,
  WEBHOOK,
  WITH_PASSWORD,
  type Changes
} from '../helpers/support.ts'

const ONE_A_DAY = '1'
const NONE_A_DAY = '0'

/** The placeholder of a text that shows a setting. */
const CHANGED_MARK = 'class="changed"'
const ONE_DOLLAR = `1 ${CURRENCY}`
const NEW_LANGUAGE = 'de'
const AUSTRIAN_CODE = '+43'
const FIRST_LIMIT = '50'

freezeClock()

const temporaryDatabase = temporaryDatabases()

describe('a setting changed in the panel', () => {
  it('counts at once, and nothing else changes', async () => {
    const { otp } = openPanel()
    const response = await changeSettings(otp, ACTION.SAVE, { [SETTING.DAILY]: ONE_A_DAY })

    expect(response.status).toBe(HTTP_STATUS.SEE_OTHER)
    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })

    await expect(startAt(otp, OTHER_PHONE)).resolves.toMatchObject({
      status: DISPATCH_STATUS.LIMITED,
      reason: LIMIT_REASON.DAILY_LIMIT
    })

    const page = await settingsPageOf(otp)

    expect(page).toContain(t('settings.changed', { value: LIVE_DAILY_LIMIT }))
    expect(page.split(CHANGED_MARK)).toHaveLength(2)
  })

  it('reaches the template, the countries and the price', async () => {
    const { otp, meta } = openPanel()

    await changeSettings(otp, ACTION.SAVE, {
      [SETTING.TEMPLATE_LANGUAGE]: ` ${NEW_LANGUAGE} `,
      [SETTING.COUNTRIES]: `${GERMAN_CODE};${AUSTRIAN_CODE} ${GERMAN_CODE}`,
      [SETTING.PRICE]: '0,5 eur'
    })

    await expect(startAt(otp)).resolves.toMatchObject({ reason: BLOCK_REASON.CALLING_CODE })
    await startAt(otp, FOREIGN_PHONE)

    expect(meta.sent).toMatchObject([{ language: NEW_LANGUAGE }])

    const page = await settingsPageOf(otp)

    expect(page).toContain(`value="${GERMAN_CODE}, ${AUSTRIAN_CODE}"`)
    expect(page).toContain('value="0.5 EUR"')
  })

  it('follows the code again after a reset', async () => {
    const { otp } = openPanel()

    await changeSettings(otp, ACTION.SAVE, { [SETTING.COUNTRIES]: GERMAN_CODE })
    await changeSettings(otp, ACTION.PAUSE)
    await resetSettings(otp)

    // Going back to the code's values does not start sending again by the way.
    await expect(startAt(otp)).resolves.toMatchObject({ reason: BLOCK_REASON.PAUSED })
    await resumeSending(otp)
    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })
})

describe('a value that makes no sense', () => {
  it.each<[SettingName, string]>([
    [SETTING.PRICE, `1,200 ${CURRENCY}`],
    [SETTING.DAILY, NONE_A_DAY],
    [SETTING.DAILY, ''],
    [SETTING.PHONE_HOUR, '1.5'],
    [SETTING.RESEND_AFTER, '3601'],
    [SETTING.COUNTRIES, '90'],
    [SETTING.TEMPLATE_NAME, ' '],
    [SETTING.TEMPLATE_LANGUAGE, 'Turkish'],
    [SETTING.PRICE, '0.5'],
    [SETTING.PRICE, 'free'],
    [SETTING.PRICE, '0.5 USD EUR'],
    [SETTING.COUNTRIES, ', ;']
  ])('is refused with the rest of the form: %s = "%s"', async (name, value) => {
    const { otp } = openPanel()
    const response = await changeSettings(otp, ACTION.SAVE, { [name]: value, [SETTING.PHONE_DAY]: '7' })
    const page = await response.text()

    expect(response.status).toBe(HTTP_STATUS.BAD_REQUEST)
    expect(page.match(/aria-invalid/g)).toHaveLength(1)
    expect(page).toContain(`value="${value}"`)
    await expect(settingsPageOf(otp)).resolves.not.toContain(CHANGED_MARK)

    const again = await otp.handler(
      postForm(`${ROUTE.SETTINGS}?${PARAMETER.SAVED}=${SAVED_VALUE}`, { [ACTION_FIELD]: ACTION.SAVE, [name]: value })
    )

    await expect(again.text()).resolves.not.toContain(en['settings.saved'])
  })
})

/** Two processes on one database: `other` may run another version of the code. */
const twoProcesses = async (options: Changes = {}) => {
  const shared = { panel: OPEN_PANEL, database: temporaryDatabase() }
  const other = liveOtp({ ...shared, ...options })
  const mine = liveOtp(shared)

  const close = () => Promise.all([mine.otp.close(), other.otp.close()])

  await mine.otp.ready()

  return { mine, other, close }
}

const before = (name: SettingName, value: number | string) => ({ [beforeOf(name)]: String(value) })

describe('several people and processes', () => {
  it("see each other's changes, and an old page undoes none of them", async () => {
    const { mine, other, close } = await twoProcesses()

    await changeSettings(other.otp, ACTION.SAVE, { [SETTING.DAILY]: ONE_A_DAY })

    const saved = await changeSettings(mine.otp, ACTION.SAVE, {
      ...before(SETTING.DAILY, LIVE_DAILY_LIMIT),
      [SETTING.DAILY]: String(LIVE_DAILY_LIMIT),
      ...before(SETTING.PRICE, ''),
      [SETTING.PRICE]: ONE_DOLLAR
    })

    expect(saved.status).toBe(HTTP_STATUS.SEE_OTHER)
    await expect(settingsPageOf(other.otp)).resolves.toContain(ONE_DOLLAR)
    await startAt(mine.otp)

    await expect(startAt(mine.otp, OTHER_PHONE)).resolves.toMatchObject({
      reason: LIMIT_REASON.DAILY_LIMIT
    })

    await close()
  })

  it('keep a changed setting when the code of one of them happens to say the same', async () => {
    const { mine, other, close } = await twoProcesses({ dailySendLimit: 1 })

    await changeSettings(mine.otp, ACTION.SAVE, { [SETTING.DAILY]: ONE_A_DAY })
    await changeSettings(other.otp, ACTION.PAUSE)
    await resumeSending(other.otp)
    await expect(mine.otp.health()).resolves.toMatchObject({ sendingPaused: false, today: { limit: 1 } })
    await close()
  })

  it('share a limit even when it is what the code of one of them says', async () => {
    const { mine, other, close } = await twoProcesses({ dailySendLimit: 1 })

    await changeSettings(other.otp, ACTION.SAVE, { [SETTING.DAILY]: ONE_A_DAY })
    await expect(mine.otp.health()).resolves.toMatchObject({ today: { limit: 1 } })
    await close()
  })
})

describe('two people at one setting', () => {
  it('hear of it when they change the same setting', async () => {
    const { otp } = openPanel()

    const edit = (value: string) =>
      changeSettings(otp, ACTION.SAVE, { ...before(SETTING.DAILY, LIVE_DAILY_LIMIT), [SETTING.DAILY]: value })

    await edit(FIRST_LIMIT)

    const second = await edit('450')

    expect(second.status).toBe(HTTP_STATUS.BAD_REQUEST)
    await expect(second.text()).resolves.toContain(t('settings.conflict', { value: FIRST_LIMIT }))
    await expect(otp.health()).resolves.toMatchObject({ today: { limit: Number(FIRST_LIMIT) } })
    await expect(edit(FIRST_LIMIT)).resolves.toMatchObject({ status: HTTP_STATUS.SEE_OTHER })
  })

  it('hear of it even when they mistyped the setting first', async () => {
    const { otp } = openPanel()

    const edit = (seen: string, value: string) =>
      changeSettings(otp, ACTION.SAVE, { ...before(SETTING.COUNTRIES, seen), [SETTING.COUNTRIES]: value })

    await edit('', COUNTRY_CODE)

    const mistyped = await edit('', '49')
    const page = await mistyped.text()

    expect(page).toContain(en['settings.invalid'])
    expect(page).toContain(t('settings.conflict', { value: COUNTRY_CODE }))
  })

  it('are not shown a new baseline while a mistake is all they are told of', async () => {
    const { otp } = openPanel()

    const response = await changeSettings(otp, ACTION.SAVE, {
      ...before(SETTING.DAILY, LIVE_DAILY_LIMIT),
      [SETTING.DAILY]: NONE_A_DAY
    })

    await expect(response.text()).resolves.toContain(`name="${beforeOf(SETTING.DAILY)}" value="${LIVE_DAILY_LIMIT}"`)
  })
})

describe('a stop between the reservation and the send', () => {
  it('keeps the message, and the same request can send later', async () => {
    const { otp, meta } = openPanel({
      dailySendLimit: 1,
      // Told between the reservation and the send.
      onProblem: () => {
        const stop = vi.spyOn(Database.prototype, 'get')

        stop.mockImplementation(function paused(this: Database, sql, params) {
          stop.mockRestore()

          const row = this.get(sql, params)

          this.run(`UPDATE config SET overrides = '{"${SETTING.PAUSED}":"${ON}"}'`)

          return row
        })
      }
    })

    await expect(otp.start(REQUEST)).resolves.toMatchObject({ reason: BLOCK_REASON.PAUSED })
    expect(meta.sent).toEqual([])
    await expect(itemsOf(otp)).resolves.toMatchObject([{ dispatches: [{ delivery: DELIVERY_STATE.WITHHELD }] }])
    await expect(otp.stats()).resolves.toMatchObject({ totals: { rejected: 0, withheld: 1 }, prevented: { paused: 1 } })
    await resumeSending(otp)

    await changeSettings(otp, ACTION.SAVE, { [SETTING.DAILY]: '9' })

    later(HOUR_MS)
    await expect(otp.start(REQUEST)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })
})

describe('stored settings that make no sense', () => {
  it.each([
    '',
    '{',
    'null',
    `{"${SETTING.DAILY}":["900"]}`,
    `{"${SETTING.COUNTRIES}":"everywhere"}`,
    `{"${SETTING.PAUSED}":1}`
  ])('stop sending until somebody starts it again: %s', async stored => {
    const { otp, meta } = openPanel()
    const started = await startAt(otp)

    vi.spyOn(Database.prototype, 'write').mockImplementationOnce(function corrupt(this: Database) {
      this.run('UPDATE config SET overrides = $stored', { stored })

      return Promise.resolve({ invalid: [], conflicts: [] })
    })

    await changeSettings(otp, ACTION.SAVE)
    await expect(startAt(otp, OTHER_PHONE)).resolves.toMatchObject({ reason: BLOCK_REASON.PAUSED })

    await expect(otp.check({ token: tokenOf(started), code: codeIn(meta) })).resolves.toMatchObject({
      verified: true
    })

    await expect(settingsPageOf(otp)).resolves.toContain(en['settings.damaged'])
    await changeSettings(otp, ACTION.SAVE, { [SETTING.PRICE]: ONE_DOLLAR })

    const repaired = await settingsPageOf(otp)

    expect(fieldsIn(repaired)[SETTING.PRICE]).toBe(ONE_DOLLAR)
    expect(repaired).not.toContain(en['settings.damaged'])
    await changeSettings(otp, ACTION.RESET, fieldsIn(repaired))
    expect(fieldsIn(await settingsPageOf(otp))[SETTING.PRICE]).toBe('')
    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: true })
    await resumeSending(otp)
    await expect(startAt(otp, OTHER_PHONE)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
  })
})

describe('a template language changed between two tries of one request', () => {
  it('still answers the second with the first', async () => {
    const { otp, meta } = openPanel()
    const first = await otp.start(REQUEST)

    await changeSettings(otp, ACTION.SAVE, { [SETTING.TEMPLATE_LANGUAGE]: NEW_LANGUAGE })
    expect(tokenOf(await otp.start(REQUEST))).toBe(tokenOf(first))
    expect(meta.sent).toHaveLength(1)
    await expect(otp.start({ ...REQUEST, language: LANGUAGE })).rejects.toThrow(REUSED)
  })
})

describe('sending that somebody stopped', () => {
  it('refuses new codes and resends, counts them, and says so on the overview and the health page', async () => {
    const { otp, meta, token } = await startedPanel()

    await changeSettings(otp, ACTION.PAUSE)
    later(WAIT_MS)

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({
      status: DISPATCH_STATUS.BLOCKED,
      reason: BLOCK_REASON.PAUSED,
      canEnterCode: true
    })

    await startAt(otp, OTHER_PHONE)

    expect(meta.sent).toHaveLength(1)
    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: true })

    const { prevented } = await otp.stats()

    expect(prevented[PREVENTED_REASON.PAUSED]).toBe(2)
    await expect(panelPageOf(otp)).resolves.toContain(en['status.paused'])
    await expect(healthPageOf(otp)).resolves.toContain(en['check.sending.pausedNote'])
  })
})

describe('the settings page', () => {
  it('shows no secret', async () => {
    const page = await settingsPageOf(openPanel().otp)

    expect(page).toContain(en['settings.code'])

    for (const secret of [WEBHOOK.appSecret, WEBHOOK.verifyToken, SECRET, ACCESS_TOKEN])
      expect(page).not.toContain(secret)
  })

  it('takes no change before signing in', async () => {
    const { otp } = liveOtp(WITH_PASSWORD)
    const pause = postForm(ROUTE.SETTINGS, { [ACTION_FIELD]: ACTION.PAUSE })

    await expect(statusOf(otp, pause)).resolves.toBe(HTTP_STATUS.UNAUTHORIZED)
    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: false })
  })

  it('only shows the settings when the panel is not editable', async () => {
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, editable: false } })
    const page = await settingsPageOf(otp)
    const { status } = await changeSettings(otp, ACTION.PAUSE)

    expect(page).toContain(en['settings.readOnly'])
    expect(page).not.toContain(`name="${ACTION_FIELD}"`)
    expect(status).toBe(HTTP_STATUS.FORBIDDEN)
  })
})
