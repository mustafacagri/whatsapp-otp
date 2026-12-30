import { describe, expect, it } from 'vitest'
import { FAILURE } from '../../src/meta/vocabulary.ts'
import { HISTORY_DAYS, LAST_DIGITS, MAX_MISSES } from '../../src/options/policy.ts'
import { maskedNumber, PARAMETER } from '../../src/panel/view.ts'
import { PAGE_SIZE } from '../../src/reports/list.ts'
import { DISPATCH_STATUS, RECEIPT_STATUS, ROUTE } from '../../src/shared/constants.ts'
import { DAY_MS, HOUR_MS, MINUTE_MS, nextUtcDay, SECOND_MS, utcDay } from '../../src/shared/time.ts'
import { createTestWhatsAppOtp } from '../../src/testing.ts'
import { ANYBODY, messageId, OTHER_PHONE, PHONE_LAST4, phoneAt } from '../helpers/fixtures.ts'
import {
  between,
  BROKEN,
  codeIn,
  echoOf,
  en,
  fakeDate,
  freezeClock,
  get,
  hook,
  journeyIn,
  later,
  META_ERROR,
  NOON,
  OPEN_PANEL,
  openPanel,
  ORIGIN,
  panelPageOf,
  recordPageOf,
  refused,
  reportBody,
  startAt,
  startedPanel,
  t,
  tellerOf,
  textOf,
  timesOut,
  tokenOf,
  unescapedAddress,
  unreachable,
  WAIT_MS,
  wrongCode
} from '../helpers/support.ts'

const ONCE = '1'
const ALL_TIME = 'all'
const OVERVIEW = `${ROUTE.PANEL}?${PARAMETER.DAYS}=1`
const MIDNIGHT = nextUtcDay(NOON)
const YESTERDAY = utcDay(NOON)
const OLDEST_DAY = '2026-11-27'
const HELD_DAY = '2026-11-01'
const NAMESAKE = phoneAt(1)
const JUST_UNDER_HALF_PAST_TWO_MS = 2 * MINUTE_MS + MINUTE_MS / 2 - 1

freezeClock()

describe('the way from asking to verified', () => {
  it('counts a message that arrived after midnight for the request of the day before', async () => {
    fakeDate(MIDNIGHT - MINUTE_MS)

    const { otp, token } = await startedPanel()

    later(WAIT_MS)
    await otp.resend({ ...ANYBODY, token })
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, {}, messageId(2))

    const page = await textOf(otp, get(`${ROUTE.PANEL}?${between(YESTERDAY)}`))

    expect(page).toContain(en['flow.delivered'])
  })

  it('keeps the step a message has reached when its code is typed', async () => {
    const { otp, meta, token } = await startedPanel()

    await startAt(otp, OTHER_PHONE)
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
    await expect(textOf(otp, get(OVERVIEW))).resolves.toContain(en['flow.delivered'])
    await otp.check({ token, code: codeIn(meta) })
    await expect(textOf(otp, get(OVERVIEW))).resolves.toContain(en['flow.delivered'])
  })

  it('rounds the time it took only once', async () => {
    const { otp, meta, token } = await startedPanel()

    later(JUST_UNDER_HALF_PAST_TWO_MS)
    await otp.check({ token, code: codeIn(meta) })
    await expect(textOf(otp, get(OVERVIEW))).resolves.toMatch(/\b2 min/)
  })

  it('draws a code that was typed at once', async () => {
    const { otp, meta, token } = await startedPanel()

    await otp.check({ token, code: codeIn(meta) })
    await expect(textOf(otp, get(OVERVIEW))).resolves.not.toContain('NaN')
  })
})

describe('the page of a code that arrived and expired', () => {
  it('does not blame a second message that was refused', async () => {
    const { otp, meta, token } = await startedPanel()

    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
    later(WAIT_MS)
    meta.answers.push(() => refused(META_ERROR.TOKEN))
    await otp.resend({ ...ANYBODY, token })
    later(HOUR_MS)

    const journey = journeyIn(await recordPageOf(otp))

    expect(journey).toContain(en['state.expired'])
    expect(journey).not.toContain(en['problem.token_expired'])
  })
})

describe('the page of a code that Meta took and then did not answer for', () => {
  it('tells of the message that Meta took', async () => {
    const { otp, meta, token } = await startedPanel()

    later(WAIT_MS)
    meta.answers.push(timesOut)
    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ status: DISPATCH_STATUS.UNKNOWN })
    later(HOUR_MS)

    const list = await textOf(otp, get(ROUTE.RECORDS))

    expect(list).toContain(en['delivery.accepted'])
    expect(list).not.toContain(en['delivery.unknown'])
  })
})

describe('the row of a code that was sent twice', () => {
  it.each([
    [RECEIPT_STATUS.READ, RECEIPT_STATUS.DELIVERED, RECEIPT_STATUS.READ],
    [RECEIPT_STATUS.DELIVERED, RECEIPT_STATUS.READ, RECEIPT_STATUS.READ],
    [RECEIPT_STATUS.SENT, null, RECEIPT_STATUS.SENT]
  ])('tells how far the better one got: %s and %s', async (first, second, best) => {
    const { otp, token } = await startedPanel()
    const tell = tellerOf(otp)

    later(WAIT_MS)
    await expect(otp.resend({ ...ANYBODY, token })).resolves.toMatchObject({ status: DISPATCH_STATUS.ACCEPTED })
    await tell(first)

    if (second !== null) await tell(second, {}, messageId(2))

    await expect(textOf(otp, get(ROUTE.RECORDS))).resolves.toContain(en[`delivery.${best}`])
  })
})

describe('a message that never left this server', () => {
  it('is not said to be sent, or refused by Meta', async () => {
    const { otp, meta } = openPanel()

    meta.answers.push(unreachable)

    await expect(startAt(otp)).resolves.toMatchObject({
      status: DISPATCH_STATUS.REJECTED,
      errorCode: FAILURE.NETWORK
    })

    const page = await recordPageOf(otp)

    expect(page).toContain(en['event.notSent'])
    expect(page).toContain(en['reason.network'])
    expect(page).not.toContain(en['event.sent'])
    expect(page).not.toContain(en['event.refused'])
  })
})

describe('a message Meta did not answer', () => {
  it('is not said to be sent', async () => {
    const { otp, meta } = openPanel()

    meta.answers.push(timesOut)
    await startAt(otp)

    const page = await recordPageOf(otp)

    expect(page).toContain(en['event.tried'])
    expect(page).not.toContain(en['event.sent'])
  })

  it('is counted beside those it took', async () => {
    const { otp, meta } = openPanel()

    meta.answers.push(timesOut)
    await startAt(otp)
    await expect(panelPageOf(otp)).resolves.toContain(t('figure.sent.unanswered', { count: ONCE }))
  })
})

describe('a message held back by the package', () => {
  it('is among those not sent', async () => {
    const otp = createTestWhatsAppOtp({
      onCode: () => {},
      panel: OPEN_PANEL,
      simulate: () => {
        throw new Error(BROKEN)
      }
    })

    await expect(startAt(otp)).rejects.toThrow(BROKEN)
    await expect(textOf(otp, get(OVERVIEW))).resolves.toContain(t('figure.sent.note', { count: ONCE }))
  })
})

describe('wrong codes in the conversation', () => {
  it('come before the cancellation, however late the owner reports the message', async () => {
    const { otp, meta, token } = await startedPanel()

    later(SECOND_MS)
    await otp.check({ token, code: wrongCode(codeIn(meta)) })
    later(SECOND_MS)
    await otp.cancel({ token })
    later(DAY_MS)
    await otp.handler(hook(reportBody(messageId(1))))

    const page = await recordPageOf(otp)
    const once = t('state.misses', { count: ONCE })

    expect(page).toContain(once)
    expect(page.lastIndexOf(once)).toBeLessThan(page.indexOf(en['event.cancelled']))
  })

  it.each([0, SECOND_MS])('use the code up before the owner reports the message %i ms later', async wait => {
    const { otp, meta, token } = await startedPanel()

    for (let miss = 0; miss < MAX_MISSES; miss += 1) await otp.check({ token, code: wrongCode(codeIn(meta)) })

    later(wait)
    await otp.handler(hook(reportBody(messageId(1))))

    const page = await recordPageOf(otp)

    expect(page.indexOf(en['event.exhausted'])).toBeGreaterThan(0)
    expect(page.indexOf(en['event.exhausted'])).toBeLessThan(page.indexOf(en['event.reported']))
  })
})

describe('the dates of a year that is not kept whole', () => {
  it('are ones the form accepts', async () => {
    const { otp } = openPanel({ historyDays: HISTORY_DAYS.MIN })
    const page = await textOf(otp, get(`${ROUTE.PANEL}?${between('2026-01-01', '2026-12-31')}`))
    const [from, to] = [...page.matchAll(/type="date"[^>]*min="([^"]*)" max="([^"]*)" value="([^"]*)"/g)]

    expect(from?.slice(1)).toEqual([OLDEST_DAY, YESTERDAY, OLDEST_DAY])
    expect(to?.slice(1)).toEqual([OLDEST_DAY, YESTERDAY, YESTERDAY])
  })
})

describe('the dates of a period that is no longer kept', () => {
  it('are left open in the form', async () => {
    const { otp } = openPanel({ historyDays: HISTORY_DAYS.MIN })
    const { PAGE, UNTIL } = PARAMETER
    const held = Date.parse(`${HELD_DAY}T12:00:00Z`)
    const page = await textOf(otp, get(`${ROUTE.RECORDS}?${between(HELD_DAY)}&${PAGE}=2&${UNTIL}=${held}`))

    expect(page).toContain(HELD_DAY)
    expect(page.match(/type="date"[^>]*value=""/g)).toHaveLength(2)
  })
})

describe('a list held at a time to come', () => {
  it('is held at now', async () => {
    const { otp } = await startedPanel()

    const heldUntil = async (until: number): Promise<string | undefined> => {
      const page = await textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.PAGE}=2&${PARAMETER.UNTIL}=${until}`))

      return /<p class="held">[^<]+/.exec(page)?.[0]
    }

    const now = await heldUntil(NOON)

    expect(now).toBeDefined()
    await expect(heldUntil(NOON + 10 * DAY_MS)).resolves.toBe(now)
  })
})

describe('the link of a ref', () => {
  it('finds that ref only, and no number that ends in it', async () => {
    const { otp } = await startedPanel()
    const ref = PHONE_LAST4

    await otp.start({ ...ANYBODY, to: NAMESAKE, ref })

    const record = await recordPageOf(otp, { ref })
    const address = unescapedAddress(/href="([^"]*ref=[^"]*)"/.exec(record)?.[1] ?? '')
    const page = await textOf(otp, new Request(new URL(address, ORIGIN)))

    expect(page).toContain(maskedNumber(NAMESAKE.slice(-LAST_DIGITS)))
    expect(page).not.toContain(maskedNumber(PHONE_LAST4))
    // The filter form keeps it, and does not turn it into a search for digits.
    expect(page).toContain(`<input type="hidden" name="${PARAMETER.REF}" value="${ref}" />`)
    expect(page).toContain(en['filter.anyRef'])
    expect(page).not.toContain(`name="${PARAMETER.SEARCH}"`)
  })
})

describe('the page of a verification', () => {
  it('says when it does not show every other one of its number', async () => {
    const { otp } = openPanel({ dailySendLimit: 2 * PAGE_SIZE.MAX, webhook: undefined })

    for (let sent = 0; sent <= PAGE_SIZE.MAX; sent += 1) {
      await startAt(otp)
      later(DAY_MS / 2)
    }

    const page = await recordPageOf(otp)
    const more = t('others.more', { count: PAGE_SIZE.MAX - 1 })

    expect(page).toContain(more)

    await otp.start({
      ...ANYBODY,
      to: `+4930${PHONE_LAST4}000${PHONE_LAST4}`,
      ref: PHONE_LAST4
    })

    const [, address = ''] = /href="([^"]*same=[^"]*)"/.exec(page) ?? []
    const all = await textOf(otp, new Request(`${ORIGIN}${unescapedAddress(address)}`))

    expect(all).toContain(en['filter.anyNumber'])
    expect(all).toContain(`<b>${maskedNumber(PHONE_LAST4)}</b>`)
    expect(all).not.toContain(`>${PHONE_LAST4}</`)
    // The first page of them all, and the form keeps the number.
    expect(all).toContain(`<span>${PAGE_SIZE.MAX + 1}</span>`)
    expect(all).toContain(`<input type="hidden" name="${PARAMETER.SAME_NUMBER}"`)
  })
})

describe('an empty search', () => {
  it('leads to the whole history, unless it was one of that', async () => {
    const { otp } = openPanel()
    const search = `${ROUTE.RECORDS}?${PARAMETER.SEARCH}=nobody`
    const page = await textOf(otp, get(search))
    const [, everywhere = ''] = new RegExp(`href="([^"]*)">${en['list.searchAll']}`).exec(page) ?? []
    const all = await textOf(otp, new Request(`${ORIGIN}${unescapedAddress(everywhere)}`))

    expect(unescapedAddress(everywhere)).toContain(`${PARAMETER.SEARCH}=nobody`)
    expect(all).toContain(en['list.noMatch'])
    expect(all).not.toContain(en['list.searchAll'])
  })
})

describe('a row older than the last complete day', () => {
  it('is in the whole history, and not among the last days', async () => {
    const { otp } = await startedPanel({ historyDays: HISTORY_DAYS.MIN })

    later(HISTORY_DAYS.MIN * DAY_MS - HOUR_MS)

    const listOf = (days: number | string): Promise<string> =>
      textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.DAYS}=${days}`))

    await expect(listOf(HISTORY_DAYS.MIN)).resolves.not.toContain(maskedNumber(PHONE_LAST4))

    const all = await listOf(ALL_TIME)

    expect(all).toContain(maskedNumber(PHONE_LAST4))
    expect(all).toContain(en['period.all'])

    const overview = await textOf(otp, get(`${ROUTE.PANEL}?${PARAMETER.DAYS}=${ALL_TIME}`))

    expect(overview).toContain(t('period.last', { days: HISTORY_DAYS.MIN }))
    expect(overview).not.toContain(`${ROUTE.RECORDS}?${PARAMETER.DAYS}=${ALL_TIME}`)
  })
})

describe('news that comes after the code was typed', () => {
  it('gives no step before that a later time', async () => {
    const { otp, meta } = openPanel()

    meta.answers.push(timesOut)

    const token = tokenOf(await startAt(otp))

    later(SECOND_MS)
    await otp.check({ token, code: codeIn(meta) })
    later(WAIT_MS)
    await tellerOf(otp)(RECEIPT_STATUS.READ, echoOf(meta))

    const page = await recordPageOf(otp)

    expect(journeyIn(page).match(/12:00:0\d/g)).toHaveLength(2)
    expect(journeyIn(page)).not.toContain('12:02')
  })
})
