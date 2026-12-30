import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  createWhatsAppOtp,
  type CheckInput,
  type EraseInput,
  type Limits,
  type ListOptions,
  type PanelOptions,
  type StartInput,
  type StatsOptions,
  type WhatsAppOtpOptions
} from '../../src/index.ts'
import { BLOCK_REASON, HTTP_STATUS, ROUTE } from '../../src/shared/constants.ts'
import { createTestWhatsAppOtp } from '../../src/testing.ts'
import {
  ANYBODY,
  CODE,
  CUSTOMER,
  OTHER_CUSTOMER,
  OTHER_PHONE,
  PHONE,
  REQUEST,
  REQUEST_ID
} from '../helpers/fixtures.ts'
import {
  BROKEN_TEXT,
  codeIn,
  freezeClock,
  get,
  itemsOf,
  LIVE_OPTIONS,
  liveOtp,
  startedOtp,
  statusOf,
  tokenOf
} from '../helpers/support.ts'

const NOT_PLAIN_OBJECT = 'must be a plain object'
const DAYS_FIELD = '`days`'
const FROM_FIELD = '`from`'

/** A period is given in one of two ways. */
const ONE_KIND = 'either'
const MISSPELLED_LIMIT = 'perPhoneAnHour'
const MISSPELLED_REF = 'reff'
const SOME_DAY = '2026-12-01'

const unknownName = (name: string): string => `no option named \`${name}\``

freezeClock()

describe('an input', () => {
  it('is taken as it was when the call was made', async () => {
    const { otp, meta } = liveOtp()
    const input = { ...ANYBODY, to: PHONE, ref: CUSTOMER }
    const started = otp.start(input)

    input.to = OTHER_PHONE
    input.ref = OTHER_CUSTOMER
    await started
    expect(meta.sent[0]?.to).toBe(PHONE)
    await expect(itemsOf(otp, { ref: CUSTOMER })).resolves.toHaveLength(1)
  })

  it.each([
    [{ code: CODE }, '`token` must be a text'],
    [{ token: 'some-token', code: Number(CODE) }, '`code` must be a text']
  ])('says which field is not a text %#', async (input, message) => {
    const { otp } = liveOtp()

    await expect(otp.check(input as unknown as CheckInput)).rejects.toThrow(message)
  })

  it.each([
    [{ days: 0 }, DAYS_FIELD],
    [{ days: 1 / 2 }, DAYS_FIELD],
    [{ from: '2026-02-30' }, FROM_FIELD],
    [{ from: '27.12.2026' }, FROM_FIELD],
    [{ from: '2026-12-02', to: SOME_DAY }, 'in order'],
    [{ from: '9998-01-01' }, 'to come'],
    [{ from: '1998-01-01', to: '1998-12-31' }, 'deleted'],
    [{ to: SOME_DAY }, ONE_KIND],
    [{ days: 1, from: SOME_DAY }, ONE_KIND]
  ])('refuses a period that cannot be reported: %j', async (period, message) => {
    await expect(liveOtp().otp.stats(period)).rejects.toThrow(message)
  })
})

describe('a text the database would change', () => {
  it.each(['customer\uD800', 'customer\uDC00', '\0customer'])(
    'refuses a ref the database could not keep apart %#',
    async ref => {
      const { otp } = liveOtp()

      await otp.start({ ...ANYBODY, to: PHONE, ref: 'customer\uFFFD' })

      await expect(otp.start({ ...ANYBODY, to: OTHER_PHONE, ref })).rejects.toThrow(BROKEN_TEXT)
      await expect(otp.erase({ ref })).rejects.toThrow(BROKEN_TEXT)
      await expect(itemsOf(otp)).resolves.toHaveLength(1)
    }
  )

  it('refuses a client or request id that would pass for another one', async () => {
    const { otp } = liveOtp()

    await otp.start({ ...REQUEST, client: 'client\uFFFD' })

    await expect(otp.start({ ...REQUEST, client: 'client\uD800' })).rejects.toThrow('`client`')
    await expect(otp.start({ ...REQUEST, requestId: `${REQUEST_ID}\uD800` })).rejects.toThrow('`requestId`')
  })

  it('gives back any whole text as the ref', async () => {
    const { otp, meta } = liveOtp()
    const ref = 'müşteri-😀'
    const token = tokenOf(await otp.start({ ...ANYBODY, to: PHONE, ref }))

    await expect(otp.check({ token, code: codeIn(meta) })).resolves.toMatchObject({ ref })
  })
})

/** Its constructor descends from it, as `Object` does, but never made it. */
const posing = (): object => {
  const parent = Object.assign(Object.create(null) as object, { [MISSPELLED_LIMIT]: 1 })

  return Object.assign(parent, {
    constructor: Object.setPrototypeOf(() => {}, Object.create(parent) as object) as unknown
  })
}

/** Fields of these could be missed, so none is guessed at. */
const NOT_PLAIN = {
  'an instance of a class': new (class {
    get perPhonePerHour() {
      return 1
    }
  })(),
  'an instance of a class without a parent': Object.create(
    class extends (null as unknown as ObjectConstructor) {
      get [MISSPELLED_LIMIT]() {
        return 1
      }
    }.prototype
  ) as object,
  'an object that poses as the topmost one': Object.create(posing()) as object,
  'a map': new Map([['perPhonePerHour', 1]]),
  'a promise': Promise.resolve({ perPhonePerHour: 1 }),
  'a list': [1],
  'an object above which another one holds fields': Object.create(
    Object.assign(Object.create(null) as object, { [MISSPELLED_LIMIT]: 1, constructor: 'x' })
  ) as object
}

describe('what is no plain object', () => {
  it.each(Object.entries(NOT_PLAIN))('is refused: %s', async (_name, value) => {
    const { otp } = liveOtp()

    expect(() => createWhatsAppOtp({ ...LIVE_OPTIONS, limits: value as unknown as Limits })).toThrow(NOT_PLAIN_OBJECT)
    expect(() => createWhatsAppOtp(value as unknown as WhatsAppOtpOptions)).toThrow(NOT_PLAIN_OBJECT)
    await expect(otp.start(value as unknown as StartInput)).rejects.toThrow(NOT_PLAIN_OBJECT)
  })

  it('is not one from another realm, or one without a prototype', async () => {
    const { otp } = liveOtp()
    const foreign = runInNewContext('({ client: null })') as Pick<StartInput, 'client'>

    await expect(otp.start(Object.assign(foreign, { to: PHONE }))).resolves.toMatchObject({ canEnterCode: true })
    await expect(otp.stats(Object.assign(Object.create(null) as StatsOptions, { days: 1 }))).resolves.toBeDefined()
  })
})

const hide = <Shown extends object>(shown: Shown, name: string): Shown =>
  Object.defineProperty(shown, name, { get: () => 1 })

describe('a hidden field with a misspelled name', () => {
  it('is refused in the options', () => {
    const limits = hide({}, MISSPELLED_LIMIT)

    expect(() => createWhatsAppOtp({ ...LIVE_OPTIONS, limits })).toThrow(unknownName(`limits.${MISSPELLED_LIMIT}`))
  })

  it('erases nothing', async () => {
    const { otp } = await startedOtp()

    await expect(otp.erase(hide({ to: PHONE }, MISSPELLED_REF))).rejects.toThrow(unknownName(MISSPELLED_REF))
    await expect(itemsOf(otp)).resolves.toHaveLength(1)
  })
})

describe('a callback that is a method', () => {
  it('keeps the object it belongs to', async () => {
    const codes: unknown[] = []

    const options = {
      dailySendLimit: 1,
      onCode() {
        codes.push(this.dailySendLimit)
      }
    }

    await createTestWhatsAppOtp(options).start({ ...ANYBODY, to: PHONE })
    expect(codes).toEqual([1])
  })

  it('decides about the dashboard by what is in force, whatever becomes of the options', async () => {
    const panel: PanelOptions = {
      authorize() {
        return this.editable === false
      }
    }

    const { otp } = liveOtp({ panel })

    panel.editable = false

    await expect(statusOf(otp, get(ROUTE.SETTINGS))).resolves.toBe(HTTP_STATUS.FORBIDDEN)
    await expect(statusOf(liveOtp({ panel }).otp, get(ROUTE.PANEL))).resolves.toBe(HTTP_STATUS.OK)
  })
})

describe('a name it does not know', () => {
  it('is refused by every call', async () => {
    const { otp } = liveOtp()
    const problem = unknownName('phone')

    await expect(otp.erase({ ref: CUSTOMER, phone: PHONE } as EraseInput)).rejects.toThrow(problem)
    await expect(otp.list({ phone: PHONE } as ListOptions)).rejects.toThrow(problem)
    await expect(otp.stats({ phone: PHONE } as StatsOptions)).rejects.toThrow(problem)

    // This one would send twice.
    await expect(otp.start({ ...ANYBODY, to: PHONE, requestID: REQUEST_ID } as StartInput)).rejects.toThrow(
      unknownName('requestID')
    )
  })
})

describe('a field that a visitor left empty', () => {
  it('is an answer, and no error', async () => {
    await expect(liveOtp().otp.start({ ...ANYBODY, to: '' })).resolves.toMatchObject({
      reason: BLOCK_REASON.INVALID_NUMBER
    })
  })
})

describe('a number where a text belongs', () => {
  it('is not called missing', async () => {
    const { otp } = liveOtp()

    await expect(otp.start({ ...ANYBODY, to: Number(PHONE) } as unknown as StartInput)).rejects.toThrow(
      '`to` must be a text'
    )
  })
})
