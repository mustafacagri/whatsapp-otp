import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { InboundReady, StartInboundResult, WhatsAppOtp } from '../../src/index.ts'
import { createLive } from '../../src/instance/live.ts'
import { MESSAGE_TYPE } from '../../src/meta/vocabulary.ts'
import { SETTING } from '../../src/options/overrides.ts'
import { LIFETIME_MS } from '../../src/options/policy.ts'
import { ACTION } from '../../src/panel/pages/settings.ts'
import {
  BLOCK_REASON,
  CHECK_REASON,
  ERROR_CODE,
  HTTP_STATUS,
  INBOUND_REASON,
  INBOUND_STATUS,
  LIMIT_REASON,
  METHOD,
  PACKAGE_NAME,
  ROUTE
} from '../../src/shared/constants.ts'
import { DAY_MS, HOUR_MS, SECOND_MS } from '../../src/shared/time.ts'
import { IN_MEMORY } from '../../src/storage/database.ts'
import { createTestWhatsAppOtp } from '../../src/testing.ts'
import {
  ANYBODY,
  CLIENT_ADDRESS,
  CODE,
  COUNTRY_CODE,
  CUSTOMER,
  FOREIGN_PHONE,
  OTHER_PHONE,
  OTHER_SENDER,
  PHONE,
  PHONE_NUMBER_ID,
  SECRET,
  SIGNUP,
  TEMPLATE_NAME
} from '../helpers/fixtures.ts'
import {
  changeSettings,
  codeIn,
  en,
  freezeClock,
  healthPageOf,
  hook,
  later,
  liveOtp,
  messagesBody,
  MONTH,
  OPEN_PANEL,
  panelPageOf,
  pathOf,
  resetSettings,
  rowsOf,
  settingsPageOf,
  startAt,
  statusOf,
  temporaryDatabases,
  tokenOf,
  WEBHOOK,
  type Changes
} from '../helpers/support.ts'

const SITE_NUMBER = '+90 850 123 45 67'
const SITE_DIGITS = '908501234567'
const BOTH = [METHOD.OUTBOUND, METHOD.INBOUND]
const INBOUND_ONLY = [METHOD.INBOUND] as const
const METHODS_OPTION = '`methods`'
const NUMBER_OPTION = '`inboundNumber`'
const ALLOWANCE = 'allowance'
const UNKNOWN_TOKEN = 'no-such-token'
const CODE_PLACE = '{code}'
const SIGN_IN = `Örnek & Co girişi: ${CODE_PLACE}`
const TOO_LONG = SIGN_IN.repeat(SIGN_IN.length)
const OFF = { code: ERROR_CODE.METHOD_OFF }
const REQUEST_TO_WRITE = { to: PHONE, ...ANYBODY, text: SIGN_IN }

freezeClock()

const newDatabase = temporaryDatabases()

/** A site whose visitors may do either. */
const inboundOtp = (options: Changes = {}) => liveOtp({ methods: BOTH, inboundNumber: SITE_NUMBER, ...options })

/** What a site needs that sends nothing. */
const inboundOnlyOtp = (database = IN_MEMORY): WhatsAppOtp =>
  createLive({
    phoneNumberId: PHONE_NUMBER_ID,
    secret: SECRET,
    database,
    webhook: WEBHOOK,
    panel: OPEN_PANEL,
    methods: INBOUND_ONLY,
    inboundNumber: SITE_NUMBER
  })

const readyIn = (result: StartInboundResult): InboundReady => {
  if (result.status !== INBOUND_STATUS.READY) throw new Error(`not ready but ${result.status}`)

  return result
}

const askedOf = async (otp: WhatsAppOtp, to = PHONE): Promise<InboundReady> =>
  readyIn(await otp.startInbound({ ...REQUEST_TO_WRITE, to }))

/** A visitor's message as Meta signs and sends it. */
const write = (otp: WhatsAppOtp, body: string, from = PHONE.slice(1), sender?: string) =>
  statusOf(otp, hook(messagesBody({ messages: [{ type: MESSAGE_TYPE.TEXT, from, text: { body } }] }, sender)))

const notYet = (reason: string) => ({ verified: false, reason })

describe('a request to write to the site', () => {
  it('gives a link that opens WhatsApp with the message written', async () => {
    const { otp, meta } = inboundOtp()
    const asked = readyIn(await otp.startInbound(REQUEST_TO_WRITE))

    expect(asked.text).toBe(SIGN_IN.replace(CODE_PLACE, asked.code))
    expect(asked.link).toBe(`https://wa.me/${SITE_DIGITS}?text=${encodeURIComponent(asked.text)}`)
    expect(meta.sent).toEqual([])
  })
})

describe('a visitor who writes to the site', () => {
  it('proves the number once, and only with their message', async () => {
    const { otp } = inboundOtp()
    const { token, text } = readyIn(await otp.startInbound({ ...REQUEST_TO_WRITE, purpose: SIGNUP, ref: CUSTOMER }))
    const question = { token, purpose: SIGNUP }

    await expect(otp.checkInbound(question)).resolves.toEqual(notYet(INBOUND_REASON.WAITING))
    await write(otp, text)
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.INACTIVE))

    await expect(otp.checkInbound(question)).resolves.toEqual({
      verified: true,
      to: PHONE,
      purpose: SIGNUP,
      ref: CUSTOMER
    })

    await expect(otp.checkInbound(question)).resolves.toEqual(notYet(INBOUND_REASON.INACTIVE))
  })

  it('may add spaces and line breaks, and nothing else', async () => {
    const { otp } = inboundOtp()
    const { token, code, text } = await askedOf(otp)

    // Somebody else may have asked, and talked the owner of the number into sending the code.
    await write(otp, `I want the free gift ${code}`)
    await write(otp, code)
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.WAITING))
    await write(otp, ` ${text.replaceAll(' ', '\n ')}\n`)
    await expect(otp.checkInbound({ token })).resolves.toMatchObject({ verified: true })
  })

  it('is told when the message came from another number, and can still send the right one', async () => {
    const { otp } = inboundOtp()
    const { token, text } = await askedOf(otp)

    await write(otp, text, OTHER_PHONE.slice(1))
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.OTHER_NUMBER))
    await write(otp, text)
    await write(otp, text, OTHER_PHONE.slice(1))
    await expect(otp.checkInbound({ token })).resolves.toMatchObject({ verified: true, to: PHONE })
  })

  it('is told when WhatsApp hides the number', async () => {
    const { otp } = inboundOtp()
    const { token, text } = await askedOf(otp)

    const hidden = messagesBody({
      messages: [{ type: MESSAGE_TYPE.TEXT, from_user_id: 'TR.123', text: { body: text } }]
    })

    await otp.handler(hook(hidden))
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.HIDDEN_NUMBER))
  })
})

describe('a number that is written in two ways', () => {
  it.each([
    ['is recognised in Mexico', '+525512345678', '5215512345678', true],
    ['may be somebody else in Brazil', '+551161234567', '5511961234567', false],
    ['may be somebody else in Argentina', '+541123456789', '5491123456789', false]
  ])('%s', async (_what, to, from, verified) => {
    const { otp } = inboundOtp()
    const { token, text } = await askedOf(otp, to)

    await write(otp, text, from)
    await expect(otp.checkInbound({ token })).resolves.toMatchObject({ verified })
  })
})

describe('somebody who is not the owner of the number', () => {
  it('cannot type the code that the site shows', async () => {
    const { otp } = inboundOtp()
    const { token, code } = await askedOf(otp)

    for (const typed of [code, CODE])
      await expect(otp.check({ token, code: typed })).resolves.toEqual(notYet(CHECK_REASON.INACTIVE))

    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ canEnterCode: false })
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.WAITING))
  })

  it('cannot pass off a typed code as a message', async () => {
    const { otp, meta } = inboundOtp()
    const token = tokenOf(await startAt(otp))

    await write(otp, codeIn(meta))
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.INACTIVE))
  })

  it('cannot forge a message, or bring one that another number got', async () => {
    const { otp } = inboundOtp()
    const { token, text } = await askedOf(otp)

    const message = messagesBody({
      messages: [{ type: MESSAGE_TYPE.TEXT, from: PHONE.slice(1), text: { body: text } }]
    })

    await otp.handler(hook(message, 'somebody-elses-secret'))
    await write(otp, text, PHONE.slice(1), OTHER_SENDER)
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.WAITING))
  })
})

describe('an unanswered request', () => {
  it('ends after its time, also when the message was there', async () => {
    const { otp } = inboundOtp()
    const early = await askedOf(otp)
    const late = await askedOf(otp, OTHER_PHONE)

    await write(otp, early.text)
    later(LIFETIME_MS)
    await write(otp, late.text, OTHER_PHONE.slice(1))

    for (const { token } of [early, late])
      await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.EXPIRED))
  })

  it('can be cancelled once', async () => {
    const { otp } = inboundOtp()
    const { token, text } = await askedOf(otp)

    await expect(otp.cancel({ token })).resolves.toEqual({ cancelled: true })
    await expect(otp.cancel({ token })).resolves.toEqual({ cancelled: false })
    await write(otp, text)
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.INACTIVE))
    await expect(otp.checkInbound({ token: UNKNOWN_TOKEN })).resolves.toEqual(notYet(INBOUND_REASON.INACTIVE))
  })

  it('is refused for what is no number, for other countries and for a visitor who asks too often', async () => {
    const { otp } = inboundOtp({ allowedCallingCodes: [COUNTRY_CODE], limits: { perClientPerHour: 1 } })
    const request = { ...REQUEST_TO_WRITE, client: CLIENT_ADDRESS }

    await expect(otp.startInbound({ ...request, to: '' })).resolves.toEqual({
      status: INBOUND_STATUS.BLOCKED,
      reason: BLOCK_REASON.INVALID_NUMBER
    })

    await expect(otp.startInbound({ ...request, to: FOREIGN_PHONE })).resolves.toEqual({
      status: INBOUND_STATUS.BLOCKED,
      reason: BLOCK_REASON.CALLING_CODE
    })

    await expect(otp.startInbound(request)).resolves.toMatchObject({ status: INBOUND_STATUS.READY })

    await expect(otp.startInbound(request)).resolves.toEqual({
      status: INBOUND_STATUS.LIMITED,
      reason: LIMIT_REASON.CLIENT_HOUR,
      retryAfterSeconds: HOUR_MS / SECOND_MS
    })

    // The limit of codes is another one.
    await expect(otp.start({ to: PHONE, client: CLIENT_ADDRESS })).resolves.toMatchObject({ canEnterCode: true })
  })

  it.each(['', 'hello', CODE_PLACE, `${CODE_PLACE} ${CODE_PLACE}`, `\uD800 ${CODE_PLACE}`, TOO_LONG])(
    'needs a text that says what it is for: %j',
    async text => {
      const { otp } = inboundOtp()

      await expect(otp.startInbound({ ...REQUEST_TO_WRITE, text })).rejects.toThrow(TypeError)
    }
  )
})

describe('what is kept', () => {
  it('has neither the code nor the number, and forgets the sealed one at the end', async () => {
    const database = newDatabase()
    const { otp } = inboundOtp({ database })
    const { token, code, text } = await askedOf(otp)

    await write(otp, text)
    await otp.checkInbound({ token })

    expect(rowsOf(database, 'SELECT phone_box FROM inbound')).toEqual([{ phone_box: null }])
    await otp.close()

    const file = readFileSync(database)

    for (const secret of [code, text, PHONE, PHONE.slice(1)]) expect(file.includes(secret)).toBe(false)
  })

  it('goes with the person', async () => {
    const { otp } = inboundOtp()
    const { token, text } = await askedOf(otp)

    await expect(otp.erase({ to: PHONE })).resolves.toMatchObject({ verifications: 1 })
    await write(otp, text)
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.INACTIVE))
  })

  it('is forgotten when nobody writes, and deleted with the history', async () => {
    const database = newDatabase()
    const { otp } = inboundOtp({ database, historyDays: MONTH })
    const count = 'SELECT count(*) AS rows, count(phone_box) AS numbers FROM inbound'
    const { token } = await askedOf(otp)

    later(LIFETIME_MS)
    await otp.ready()
    expect(rowsOf(database, count)).toEqual([{ rows: 1, numbers: 0 }])
    later(-LIFETIME_MS)
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.EXPIRED))

    later((MONTH + 1) * DAY_MS)
    await otp.ready()
    expect(rowsOf(database, count)).toEqual([{ rows: 0, numbers: 0 }])
    await otp.close()
  })
})

describe('the switch for methods', () => {
  it('sends codes only, unless told otherwise', async () => {
    const { otp } = liveOtp()

    expect(otp.methods).toEqual([METHOD.OUTBOUND])
    await expect(otp.startInbound(REQUEST_TO_WRITE)).rejects.toMatchObject(OFF)
    await expect(otp.checkInbound({ token: UNKNOWN_TOKEN })).rejects.toMatchObject(OFF)
    await expect(otp.stats()).resolves.toMatchObject({ inbound: null })
  })

  it('needs neither a token nor a template where nothing is sent', async () => {
    const otp = inboundOnlyOtp()
    const { token, text } = await askedOf(otp)

    await write(otp, text)
    await expect(otp.checkInbound({ token })).resolves.toMatchObject({ verified: true })
    await expect(startAt(otp)).rejects.toMatchObject(OFF)
    await expect(otp.resend({ ...ANYBODY, token })).rejects.toMatchObject(OFF)
  })

  it.each([
    [{ methods: [] }, METHODS_OPTION],
    [{ phoneNumberId: 'abc' }, '`phoneNumberId`'],
    [{ methods: ['sms'] }, METHODS_OPTION],
    [{ methods: BOTH, inboundNumber: undefined }, NUMBER_OPTION],
    [{ methods: BOTH, inboundNumber: '0850' }, NUMBER_OPTION],
    [{ methods: BOTH, webhook: undefined }, '`webhook`']
  ])('refuses %j', (options, message) => {
    expect(() => inboundOtp(options as Changes)).toThrow(message)
  })
})

describe('the dashboard', () => {
  it('counts what became of the requests', async () => {
    const { otp } = inboundOtp({ panel: OPEN_PANEL })
    const [good, other] = [await askedOf(otp), await askedOf(otp, OTHER_PHONE)]

    await write(otp, good.text)
    await otp.checkInbound({ token: good.token })
    await write(otp, other.text)

    const { inbound } = await otp.stats()

    expect(inbound).toEqual({ started: 2, verified: 1, otherNumber: 1, hiddenNumber: 0 })
    await expect(panelPageOf(otp)).resolves.toContain(en['inbound.otherNumber'])
  })

  it('leaves out everything about sending where nothing is sent', async () => {
    const otp = inboundOnlyOtp()

    await askedOf(otp)

    const [overview, health, settings] = await Promise.all([panelPageOf(otp), healthPageOf(otp), settingsPageOf(otp)])

    expect(overview).toContain(en['inbound.started'])
    expect(overview).not.toContain(ALLOWANCE)
    expect(overview).not.toContain(pathOf(ROUTE.RECORDS))
    expect(health).not.toContain(ALLOWANCE)
    expect(settings).toContain(SETTING.CLIENT_HOUR)
    expect(settings).not.toContain(SETTING.TEMPLATE_NAME)
    expect(settings).not.toContain(en['settings.pause'])
  })
})

describe('a site that stops sending codes', () => {
  it('is told of no limit, stop or template of before', async () => {
    const database = newDatabase()
    const before = liveOtp({ database, dailySendLimit: 1, panel: OPEN_PANEL })

    await startAt(before.otp)
    await changeSettings(before.otp, ACTION.PAUSE)
    await before.otp.close()

    const otp = inboundOnlyOtp(database)

    await askedOf(otp)

    // Forms from before the change ask for what this site no longer has.
    const refused = await Promise.all([
      changeSettings(otp, ACTION.SAVE, { [SETTING.TEMPLATE_NAME]: TEMPLATE_NAME }),
      changeSettings(otp, ACTION.PAUSE),
      changeSettings(otp, ACTION.RESUME)
    ])

    expect(refused.map(({ status }) => status)).toEqual(refused.map(() => HTTP_STATUS.BAD_REQUEST))

    const pages = await Promise.all([panelPageOf(otp), healthPageOf(otp), settingsPageOf(otp)])

    expect(pages[0]).toContain(en['status.fine'])
    expect(pages.join('')).not.toMatch(/NaN|is stopped|could not be read/)
    await expect(otp.health()).resolves.toMatchObject({ sendingPaused: false })
    await otp.close()

    const again = liveOtp({ database, dailySendLimit: 1 })

    await expect(again.otp.health()).resolves.toMatchObject({ sendingPaused: true })
    await again.otp.close()
  })
})

describe('settings that only matter for sending', () => {
  it('outlast a reset while nothing is sent', async () => {
    const database = newDatabase()
    const before = liveOtp({ database, panel: OPEN_PANEL })

    await changeSettings(before.otp, ACTION.SAVE, { [SETTING.DAILY]: '20', [SETTING.CLIENT_HOUR]: '1' })
    await before.otp.close()

    const otp = inboundOnlyOtp(database)

    await expect(otp.health()).resolves.toMatchObject({ today: { limit: 0 } })
    await expect(settingsPageOf(otp)).resolves.toContain(en['settings.reset'])
    await resetSettings(otp)
    await expect(settingsPageOf(otp)).resolves.not.toContain(en['settings.reset'])
    await otp.close()

    const again = liveOtp({ database })

    await expect(again.otp.health()).resolves.toMatchObject({ today: { limit: 20 } })
    await again.otp.close()
  })
})

describe('test mode', () => {
  it('lets a test write as the visitor', async () => {
    const otp = createTestWhatsAppOtp({ methods: INBOUND_ONLY })
    const { token, text, link } = await askedOf(otp)

    expect(link).toContain('https://wa.me/')
    await otp.receive({ text })
    await expect(otp.checkInbound({ token })).resolves.toEqual(notYet(INBOUND_REASON.HIDDEN_NUMBER))
    await otp.receive({ from: '+90 (532) 123 45 67', text })
    await expect(otp.checkInbound({ token })).resolves.toMatchObject({ verified: true })
  })

  it('says that the method is off', async () => {
    const otp = createTestWhatsAppOtp({ onCode: () => {} })

    await expect(otp.receive({ from: PHONE, text: PACKAGE_NAME })).rejects.toMatchObject(OFF)
  })
})
