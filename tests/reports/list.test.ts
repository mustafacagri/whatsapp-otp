import { describe, expect, it } from 'vitest'
import type { VerificationState } from '../../src/index.ts'
import { LAST_DIGITS, MAX_REF_LENGTH } from '../../src/options/policy.ts'
import { maskedNumber, PARAMETER } from '../../src/panel/view.ts'
import { PAGE_SIZE } from '../../src/reports/list.ts'
import { DISPATCH_KIND, HTTP_STATUS, RECEIPT_STATUS, ROUTE, VERIFICATION_STATE } from '../../src/shared/constants.ts'
import { HOUR_MS } from '../../src/shared/time.ts'
import { ANYBODY, COUNTRY_CODE, CUSTOMER, NATIONAL_PHONE, PHONE, PHONE_LAST4, phoneAt } from '../helpers/fixtures.ts'
import {
  BROKEN_TEXT,
  codeIn,
  en,
  freezeClock,
  get,
  itemsOf,
  later,
  liveOtp,
  NOON,
  openPanel,
  startAt,
  startedOtp,
  statusOf,
  tellerOf,
  textOf,
  tokenOf
} from '../helpers/support.ts'

const ROWS = 12
const PAGE_LIMIT = 5
const LAST_PAGE = 3
const LAST_ROW_DIGITS = phoneAt(ROWS - 1).slice(-LAST_DIGITS)

freezeClock()

const refOf = (index: number): string => `user-${index}`

const LAST_REF = refOf(ROWS - 1)

describe('one person in the list', () => {
  it('finds a person by their whole number, however it is written', async () => {
    const { otp } = liveOtp()

    await otp.start({ ...ANYBODY, to: PHONE, ref: CUSTOMER })
    await startAt(otp, phoneAt(1))
    await expect(itemsOf(otp, { to: `${COUNTRY_CODE} 0${NATIONAL_PHONE}` })).resolves.toMatchObject([{ ref: CUSTOMER }])
    await expect(otp.list({ to: NATIONAL_PHONE })).rejects.toThrow('full international phone number')
  })
})

describe('the list', () => {
  it('finds by last four digits, ref and state, and pages without gaps', async () => {
    const { otp } = liveOtp()

    for (let index = 0; index < ROWS; index += 1) {
      await otp.start({ ...ANYBODY, to: phoneAt(index), ref: refOf(index) })
      later(1)
    }

    const pages = await Promise.all([1, 2, LAST_PAGE, LAST_PAGE + 1].map(page => otp.list({ limit: PAGE_LIMIT, page })))
    const refs = pages.flatMap(({ items }) => items).map(({ ref }) => ref)

    expect(refs).toEqual(Array.from({ length: ROWS }, (_, index) => refOf(ROWS - 1 - index)))
    expect(pages.map(({ items }) => items.length)).toEqual([PAGE_LIMIT, PAGE_LIMIT, ROWS - 2 * PAGE_LIMIT, 0])
    expect(pages.every(({ total }) => total === ROWS)).toBe(true)
    await expect(itemsOf(otp, { search: LAST_ROW_DIGITS })).resolves.toMatchObject([{ ref: LAST_REF }])

    await expect(itemsOf(otp, { ref: LAST_REF, state: VERIFICATION_STATE.PENDING })).resolves.toMatchObject([
      { ref: LAST_REF }
    ])

    await expect(itemsOf(otp, { state: VERIFICATION_STATE.VERIFIED })).resolves.toEqual([])
  })

  it.each([0, 1 / 2, Number.NaN])('refuses page %d', async page => {
    await expect(liveOtp().otp.list({ page })).rejects.toThrow('`page`')
  })

  it('refuses a state it does not know', async () => {
    await expect(liveOtp().otp.list({ state: 'gone' as VerificationState })).rejects.toThrow('`state`')
  })

  it('keeps its pages in place when `until` is given', async () => {
    const { otp } = liveOtp()

    await otp.start({ ...ANYBODY, to: phoneAt(0), ref: CUSTOMER })

    const until = Date.now()

    later(1)
    await startAt(otp, phoneAt(1))
    await expect(itemsOf(otp, { until })).resolves.toMatchObject([{ ref: CUSTOMER }])
    await expect(itemsOf(otp)).resolves.toHaveLength(2)
  })

  it('counts every state, whichever one is asked for', async () => {
    const { otp, meta } = liveOtp()
    const token = tokenOf(await startAt(otp, phoneAt(0)))

    await startAt(otp, phoneAt(1))
    await otp.check({ token, code: codeIn(meta) })

    const { items, total, states } = await otp.list({ state: VERIFICATION_STATE.VERIFIED })

    expect(items).toHaveLength(1)
    expect(total).toBe(1)
    expect(states).toEqual({ pending: 1, verified: 1, expired: 0, exhausted: 0, cancelled: 0, reported: 0 })
  })

  it('starts where it is asked to', async () => {
    const { otp } = await startedOtp()

    later(HOUR_MS)
    await expect(itemsOf(otp, { since: Date.now() })).resolves.toEqual([])
    await expect(itemsOf(otp, { since: Date.now() - HOUR_MS })).resolves.toHaveLength(1)
  })
})

describe('a row of the list', () => {
  it('finds one row, and the others of its number', async () => {
    const { otp } = liveOtp()

    await otp.start({ ...ANYBODY, to: PHONE, ref: CUSTOMER })
    later(HOUR_MS)
    await startAt(otp)
    await startAt(otp, phoneAt(1))

    const [first] = await itemsOf(otp, { ref: CUSTOMER })
    const id = first?.id ?? ''

    await expect(itemsOf(otp, { id })).resolves.toEqual([first])
    await expect(itemsOf(otp, { sameNumberAs: id })).resolves.toHaveLength(2)
    await expect(itemsOf(otp, { sameNumberAs: 'nobody' })).resolves.toEqual([])
  })

  it('tells when each step of a message was reported', async () => {
    const { otp } = await startedOtp()
    const tell = tellerOf(otp)

    later(HOUR_MS)
    await tell(RECEIPT_STATUS.DELIVERED)
    later(HOUR_MS)
    await tell(RECEIPT_STATUS.READ)

    const [item] = await itemsOf(otp)

    expect(item?.dispatches).toMatchObject([
      {
        kind: DISPATCH_KIND.START,
        acceptedAt: NOON,
        deliveredAt: NOON + HOUR_MS,
        readAt: NOON + 2 * HOUR_MS,
        failedAt: null
      }
    ])
  })
})

describe('the limits of the list', () => {
  it.each([0, PAGE_SIZE.MAX + 1])('refuses a page of %i rows', async limit => {
    await expect(liveOtp().otp.list({ limit })).rejects.toThrow(`1 to ${PAGE_SIZE.MAX}`)
  })
})

describe('a search for a ref', () => {
  it('finds only that ref, and refuses a search it cannot read', async () => {
    const { otp } = openPanel()
    const ref = 'r'.repeat(MAX_REF_LENGTH)

    await otp.start({ ...ANYBODY, to: PHONE, ref })

    const searchFor = (search: string) => textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.SEARCH}=${search}`))

    await expect(searchFor(ref)).resolves.toContain(maskedNumber(PHONE_LAST4))
    await expect(searchFor(`${ref}r`)).resolves.toContain(en['list.noMatchHere'])
    await expect(otp.list({ search: '\uD800' })).rejects.toThrow(BROKEN_TEXT)
    await expect(statusOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.SEARCH}=%00`))).resolves.toBe(HTTP_STATUS.BAD_REQUEST)
  })
})
