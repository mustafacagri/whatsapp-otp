import { describe, expect, it, vi } from 'vitest'
import { createWhatsAppOtp, type ListOptions, type WhatsAppOtpOptions } from '../../src/index.ts'
import { DEFAULT_API_VERSION } from '../../src/meta/vocabulary.ts'
import { createSender } from '../../src/send.ts'
import { DISPATCH_STATUS, METHOD } from '../../src/shared/constants.ts'
import { SECOND_MS } from '../../src/shared/time.ts'
import { IN_MEMORY } from '../../src/storage/database.ts'
import { createTestWhatsAppOtp, type SimulatedResult } from '../../src/testing.ts'
import { COUNTRY_CODE, LANGUAGE, MESSAGE, PHONE, REQUEST, SENDER_OPTIONS, TEMPLATE_NAME } from '../helpers/fixtures.ts'
import {
  BROKEN,
  CURRENCY,
  DATABASE_FILE,
  LIVE_OPTIONS,
  liveOtp,
  NOON,
  NOT_A_FUNCTION,
  OPEN_PANEL,
  OWN_TITLE,
  panelPageOf,
  PHRASE,
  QUICK_RESEND,
  startAt,
  WEBHOOK,
  type Changes
} from '../helpers/support.ts'

const EDITABLE_FIELD = 'editable'
const YES = 'yes'
const ON = 'on'
const TOO_MANY = 1001
const NOT_TEXT = 7

/** An object whose property is another value each time it is read. */
const changing = <Shape extends object>(shape: Shape, name: keyof Shape, values: unknown[]): Shape =>
  Object.defineProperty({ ...shape }, name, { enumerable: true, get: () => values.shift() })

describe('an option that changes while it is read', () => {
  it('is used as it was checked, which takes one look', () => {
    const values = [DATABASE_FILE, IN_MEMORY]

    createWhatsAppOtp(changing({ ...LIVE_OPTIONS, database: '' }, 'database', values))
    expect(values).toEqual([IN_MEMORY])
  })

  it('is sent as it was checked', async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json({})))
    const sender = createSender({ ...SENDER_OPTIONS, fetch: fetcher })

    await sender.send(changing(MESSAGE, 'to', [PHONE, 'wrong']))
    expect(fetcher.mock.calls[0]?.[1]?.body).toContain(PHONE)
  })
})

const withMessages = (messages: unknown) => ({ panel: { ...OPEN_PANEL, messages } })

describe('an option of the wrong type', () => {
  it.each<[string, object]>([
    ['must be a list', { allowedCallingCodes: null }],
    ['must look like', { allowedCallingCodes: Object.assign([], { length: 1 }) }],
    ['at most', { allowedCallingCodes: Array.from({ length: TOO_MANY }, () => COUNTRY_CODE) }],
    ['language', { template: { name: TEMPLATE_NAME, language: [LANGUAGE] } }],
    ['template name', { template: { name: 'Login Code', language: LANGUAGE } }],
    ['pricePerMessage', { pricePerMessage: { amount: 1, currency: [CURRENCY] } }],
    [EDITABLE_FIELD, { panel: { ...OPEN_PANEL, editable: 'false' } }],
    [EDITABLE_FIELD, { panel: { ...OPEN_PANEL, editable: null } }],
    ['one line', { panel: { password: `${PHRASE}\n` } }],
    ['fetch', { fetch: 123 }],
    ['`database` is required', { database: '' }]
  ])('is refused: %s', (message, options) => {
    expect(() => liveOtp(options as Changes)).toThrow(message)
  })

  it.each([
    [{ webhook: { ...WEBHOOK, wabaId: 123 } }, '`wabaId`'],
    [{ webhook: { ...WEBHOOK, wabaId: `${WEBHOOK.wabaId} ` } }, 'digits only'],
    [{ basePath: ['/otp'] }, '`basePath`'],
    [{ onProblem: YES }, '`onProblem`'],
    [{ panel: { ...OPEN_PANEL, messages: { 'en-us': {}, 'en-US': {} } } }, 'a language twice']
  ])('is refused at once: %j', (option, complaint) => {
    expect(() => liveOtp(option as object)).toThrow(complaint)
  })

  it('is refused although nothing is sent', () => {
    const options = { methods: [METHOD.INBOUND], inboundNumber: PHONE, webhook: WEBHOOK, template: false }

    expect(() => createWhatsAppOtp({ ...LIVE_OPTIONS, ...options } as unknown as WhatsAppOtpOptions)).toThrow(
      '`template` must be a plain object'
    )
  })

  it.each([
    { limits: JSON.stringify({ perPhonePerHour: 1 }) },
    { limits: false },
    { limits: { perPhoneAnHour: 1 } },
    { allowedCallingCode: [COUNTRY_CODE] },
    { webhook: ON },
    { pricePerMessage: 1 },
    { panel: 0 },
    { panel: ON },
    { apiVersion: [DEFAULT_API_VERSION] },
    { timeZone: ['UTC'] },
    withMessages(OWN_TITLE),
    withMessages({ en: 1 })
  ])('is refused instead of ignored: %j', options => {
    expect(() => createWhatsAppOtp({ ...LIVE_OPTIONS, ...options } as unknown as WhatsAppOtpOptions)).toThrow(TypeError)
  })
})

describe('texts for the dashboard', () => {
  it('shows the very texts that were checked', async () => {
    const read = vi.fn().mockReturnValueOnce(OWN_TITLE).mockReturnValue(1)
    const own = Object.defineProperty({}, 'title', { enumerable: true, get: read })
    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, messages: { en: own } } })

    await expect(panelPageOf(otp)).resolves.toContain(OWN_TITLE)
    expect(read).toHaveBeenCalledOnce()
  })
})

describe('an input of the wrong type', () => {
  it.each([{ code: 123_456 }, { code: {} }, { template: ['login'] }])('is not sent: %j', async input => {
    const fetcher = vi.fn<typeof fetch>()
    const sender = createSender({ ...SENDER_OPTIONS, fetch: fetcher })

    await expect(sender.send({ ...MESSAGE, ...input } as unknown as typeof MESSAGE)).rejects.toThrow(TypeError)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([BigInt(NOT_TEXT), NOT_TEXT, ''])('is refused as callback data: %s', async callbackData => {
    const fetcher = vi.fn<typeof fetch>()
    const sender = createSender({ ...SENDER_OPTIONS, fetch: fetcher })

    await expect(sender.send({ ...MESSAGE, callbackData } as unknown as typeof MESSAGE)).rejects.toThrow(
      '`callbackData`'
    )

    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([undefined, { status: 'reject' }, { status: DISPATCH_STATUS.REJECTED }])(
    'is refused as an answer of simulate: %j',
    async answer => {
      const onCode = vi.fn<() => void>()
      const otp = createTestWhatsAppOtp({ onCode, simulate: () => answer as SimulatedResult })

      await expect(startAt(otp)).rejects.toThrow(TypeError)
      expect(onCode).not.toHaveBeenCalled()
    }
  )

  it('is refused by the list too', async () => {
    await expect(liveOtp().otp.list('all' as unknown as ListOptions)).rejects.toThrow('`input` must be a plain object')
  })
})

describe('a test instance', () => {
  it.each([{}, { onCode: () => {}, now: 1 }, { onCode: () => {}, simulate: YES }])('needs functions: %j', options => {
    expect(() => createTestWhatsAppOtp(options as unknown as { onCode: () => void })).toThrow(NOT_A_FUNCTION)
  })

  it('sends for a request again whose simulation broke, once its number may have another code', async () => {
    let time = NOON
    const simulate = vi.fn(() => ({ status: DISPATCH_STATUS.ACCEPTED }))
    const otp = createTestWhatsAppOtp({ onCode: () => {}, simulate, limits: QUICK_RESEND, now: () => time })

    simulate.mockImplementationOnce(() => {
      throw new Error(BROKEN)
    })

    await expect(otp.start(REQUEST)).rejects.toThrow(BROKEN)
    await expect(otp.start(REQUEST)).resolves.toMatchObject({ status: DISPATCH_STATUS.LIMITED })
    time += SECOND_MS
    await expect(otp.start(REQUEST)).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
    expect(simulate).toHaveBeenCalledTimes(2)
  })

  it('goes by what `simulate` answered, whatever becomes of that object', async () => {
    const result: { status: SimulatedResult['status'] } = { status: DISPATCH_STATUS.UNKNOWN }

    const otp = createTestWhatsAppOtp({
      simulate: () => result as SimulatedResult,
      onCode: () => {
        result.status = DISPATCH_STATUS.ACCEPTED
      }
    })

    await expect(startAt(otp)).resolves.toMatchObject({ status: DISPATCH_STATUS.UNKNOWN })
  })
})
