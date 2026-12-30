import { describe, expect, it } from 'vitest'
import type { WhatsAppOtp } from '../../src/index.ts'
import { SETTING } from '../../src/options/overrides.ts'
import { MARK } from '../../src/panel/layout/html.ts'
import { ACTION } from '../../src/panel/pages/settings.ts'
import { PARAMETER } from '../../src/panel/view.ts'
import { PAGE_SIZE } from '../../src/reports/list.ts'
import { HTTP_STATUS, LIMIT_THRESHOLD, RECEIPT_STATUS, ROUTE } from '../../src/shared/constants.ts'
import { DAY_MS, HOUR_MS, MINUTE_MS, nextUtcDay, utcDay, WEEKDAYS } from '../../src/shared/time.ts'
import { ANYBODY, LAST_YEAR, messageId, PHONE, phoneAt, SIGNUP } from '../helpers/fixtures.ts'
import {
  between,
  changeSettings,
  en,
  escapedAddress,
  fakeDate,
  freezeClock,
  get,
  healthPageOf,
  journeyIn,
  later,
  META_ERROR,
  MONTH,
  NOON,
  openPanel,
  panelPageOf,
  PRICE,
  recordAddress,
  recordPageOf,
  refused,
  startAt,
  startedPanel,
  statusOf,
  t,
  tellerOf,
  textOf,
  UNDELIVERED,
  unescapedAddress
} from '../helpers/support.ts'

const BOTH_MESSAGES = t('delivery.count', { count: '2' })
const OLD_REF = 'long-ago'
const LAST_MONTH = `${ROUTE.RECORDS}?${PARAMETER.DAYS}=${MONTH}`
const BADGE = { WARNING: `badge ${MARK.WARNING.tone}`, BAD: `badge ${MARK.BAD.tone}` } as const
const PAGE_TWO = `${PARAMETER.PAGE}=2`
const SECOND_PAGE = `${ROUTE.RECORDS}?${PAGE_TWO}`
const NEW_REF = 'just-now'
const ROWS_ON_A_PAGE = PAGE_SIZE.DEFAULT
const FEW = 5

/** More than one page. */
const MANY = 30

freezeClock()

const startFor = (otp: WhatsAppOtp, ref: string) => otp.start({ ...ANYBODY, to: PHONE, ref })

const sendTo = async (otp: WhatsAppOtp, people: number): Promise<void> => {
  for (let person = 0; person < people; person += 1) await startAt(otp, phoneAt(person))
}

/** The line about one problem, among all that the health page lists. */
const problemIn = (page: string, title: string): string | undefined =>
  page.match(/<li>.*?<\/li>/gs)?.find(item => item.includes(`<strong>${title}</strong>`))

const chatIn = (page: string): string => /<ol class="chat">.*?<\/ol>/s.exec(page)?.[0] ?? ''

/** A conversation with these texts in this order. */
const chatOf = (...keys: readonly (keyof typeof en)[]): RegExp => new RegExp(keys.map(key => en[key]).join('.*'), 's')

const rowsIn = (page: string): number => page.match(/data-column="person">\s*<a/g)?.length ?? 0

const recordsBetween = (from: string, to?: string): string => `${ROUTE.RECORDS}?${between(from, to)}`

describe('what the dashboard points out', () => {
  it('names requests that were turned away', async () => {
    const { otp } = openPanel()

    await expect(panelPageOf(otp)).resolves.toContain(en['prevented.none'])
    await startAt(otp)
    await startAt(otp)
    await expect(panelPageOf(otp)).resolves.toContain(en['prevented.cooldown'])
  })

  it('says when Meta reports nothing', async () => {
    const { otp } = await startedPanel()

    later(HOUR_MS)

    const page = await panelPageOf(otp)

    expect(page).toContain(en['check.webhook.silent'])
    expect(page).toContain(en['status.attention'])
    await expect(healthPageOf(otp)).resolves.toContain(en['health.silent'].split('`')[0])
  })

  it('leaves the cost open while nothing is known about deliveries', async () => {
    const { otp } = await startedPanel({ pricePerMessage: PRICE })

    await expect(panelPageOf(otp)).resolves.toContain(en['figure.cost.missing'])
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED)
    await expect(panelPageOf(otp)).resolves.not.toContain(en['figure.cost.missing'])
  })

  it('calls for attention until a day has passed and a code was accepted, and keeps the problem listed after that', async () => {
    const { otp, meta } = openPanel()

    meta.answers.push(() => refused(META_ERROR.TOKEN))
    await startAt(otp)
    await expect(panelPageOf(otp)).resolves.toContain(en['status.attention'])
    later(2 * DAY_MS)
    await expect(panelPageOf(otp)).resolves.toContain(en['status.attention'])
    await startAt(otp)

    const page = await healthPageOf(otp)

    expect(page).not.toContain(en['status.attention'])
    expect(page).toContain(en['problem.token_expired'])
    expect(page).toContain(en['advice.token_expired'])
    expect(page).not.toContain(BADGE.BAD)
  })
})

describe('the list of the dashboard', () => {
  it('counts the messages of a verification, whose page shows each, because an earlier one may have failed', async () => {
    const { otp, token } = await startedPanel()

    await tellerOf(otp)(RECEIPT_STATUS.FAILED, UNDELIVERED)
    await expect(textOf(otp, get(ROUTE.RECORDS))).resolves.not.toContain(BOTH_MESSAGES)
    later(MINUTE_MS)
    await otp.resend({ ...ANYBODY, token })
    await tellerOf(otp)(RECEIPT_STATUS.DELIVERED, {}, messageId(2))

    const page = await recordPageOf(otp)

    await expect(textOf(otp, get(ROUTE.RECORDS))).resolves.toContain(BOTH_MESSAGES)
    expect(page).toContain(en['reason.undeliverable'])

    expect(chatIn(page)).toMatch(
      chatOf('event.sent', 'delivery.failed', 'event.resent', 'delivery.delivered', 'event.pending')
    )
  })

  it('keeps to a message that may still arrive, although a later one was refused', async () => {
    const { otp, meta, token } = await startedPanel()

    later(MINUTE_MS)
    meta.answers.push(() => refused(META_ERROR.UNDELIVERABLE))
    await otp.resend({ ...ANYBODY, token })

    const page = await textOf(otp, get(ROUTE.RECORDS))

    expect(page).toContain(en['delivery.accepted'])
    expect(page).not.toContain(en['reason.undeliverable'])
  })

  it('shows an older verification only for a period that reaches it', async () => {
    const { otp } = openPanel()

    await startFor(otp, OLD_REF)
    later(WEEKDAYS * DAY_MS)
    await expect(textOf(otp, get(LAST_MONTH))).resolves.toContain(OLD_REF)
    await expect(textOf(otp, get(ROUTE.RECORDS))).resolves.not.toContain(OLD_REF)
  })
})

describe('a dashboard that has nothing to show yet', () => {
  it('says what will fill it', async () => {
    const { otp } = openPanel()
    const page = await panelPageOf(otp)

    expect(page).toContain(en['chart.empty'])
    expect(page).toContain(en['list.hint'])
    expect(page).not.toContain('<rect')
  })
})

describe('the tone of a problem', () => {
  it('is a warning near the daily limit and an alarm at it', async () => {
    const { otp } = openPanel({ dailySendLimit: FEW })
    const reached = en['limit.reached']
    const near = t('limit.warning', { percent: `${LIMIT_THRESHOLD.WARNING}%` })

    await sendTo(otp, FEW - 1)

    const before = await panelPageOf(otp)

    expect(before).toContain(near)
    expect(before).toContain(BADGE.WARNING)
    expect(before).not.toContain(BADGE.BAD)
    await startAt(otp, phoneAt(FEW))

    const after = await panelPageOf(otp)

    expect(after).toContain(reached)
    expect(after).toContain(BADGE.BAD)
  })
})

describe('a daily limit that was changed after it was reached', () => {
  it('alarms by what it is now', async () => {
    const { otp } = openPanel({ dailySendLimit: FEW })

    const setLimit = (limit: number) => changeSettings(otp, ACTION.SAVE, { [SETTING.DAILY]: String(limit) })

    await sendTo(otp, FEW)
    await setLimit(MANY)

    const raised = await healthPageOf(otp)

    expect(raised).not.toContain(BADGE.BAD)
    expect(problemIn(raised, en['limit.reached'])).toContain(en['problems.over'])
    await setLimit(FEW - 1)

    const lowered = await healthPageOf(otp)

    expect(problemIn(lowered, en['limit.reached'])).toContain(BADGE.BAD)
    await expect(panelPageOf(otp)).resolves.toContain(en['limit.reached'])
  })

  it('alarms although no message has met it', async () => {
    const { otp } = openPanel({ dailySendLimit: MANY })

    await sendTo(otp, FEW)
    await changeSettings(otp, ACTION.SAVE, { [SETTING.DAILY]: String(FEW - 1) })

    const page = await healthPageOf(otp)

    expect(problemIn(page, en['limit.reached'])).toContain(BADGE.BAD)
  })
})

describe('the pages of the list', () => {
  it('are numbered, and stay as they were when somebody new comes', async () => {
    const { otp } = openPanel()

    await sendTo(otp, MANY)

    const first = await textOf(otp, get(ROUTE.RECORDS))
    const [, address = ''] = /href="[^"]*?(\/panel[^"]*page=2[^"]*)"/.exec(first) ?? []
    const second = unescapedAddress(address)

    expect(first).toContain(`1–${ROWS_ON_A_PAGE} of ${MANY}`)
    expect(rowsIn(first)).toBe(ROWS_ON_A_PAGE)
    later(1)
    await otp.start({ ...ANYBODY, to: phoneAt(MANY), purpose: SIGNUP })

    const page = await textOf(otp, get(second))

    // Nor is a purpose offered that only the new one has.
    expect(page).not.toContain(SIGNUP)
    expect(rowsIn(page)).toBe(MANY - ROWS_ON_A_PAGE)
    expect(page).toContain(`${ROWS_ON_A_PAGE + 1}–${MANY} of ${MANY}`)

    const fresh = await textOf(otp, get(ROUTE.RECORDS))

    expect(fresh).toContain(`of ${MANY + 1}`)
    expect(fresh).toContain(SIGNUP)
  })

  it('keep the days of the first page past midnight', async () => {
    const { otp } = openPanel()

    await sendTo(otp, MANY)
    later(DAY_MS)

    const page = await textOf(otp, get(`${SECOND_PAGE}&${PARAMETER.DAYS}=1&${PARAMETER.UNTIL}=${NOON}`))

    expect(rowsIn(page)).toBe(MANY - ROWS_ON_A_PAGE)
  })

  it('keep the oldest day that was asked for past midnight', async () => {
    const { otp } = openPanel({ historyDays: MONTH })
    const day = utcDay(NOON)

    await sendTo(otp, MANY)
    later(MONTH * DAY_MS)

    const until = NOON + (MONTH - 1) * DAY_MS
    const page = await textOf(otp, get(`${recordsBetween(day)}&${PAGE_TWO}&${PARAMETER.UNTIL}=${until}`))

    expect(rowsIn(page)).toBe(MANY - ROWS_ON_A_PAGE)

    // The overview holds nothing, so it takes a day it still has.
    const overview = `${ROUTE.PANEL}?${PARAMETER.FROM}=${day}&${PAGE_TWO}&${PARAMETER.UNTIL}=${until}`

    await expect(textOf(otp, get(overview))).resolves.toMatch(
      new RegExp(String.raw`aria-current="true"[^>]*>\s*${t('period.last', { days: WEEKDAYS })}`)
    )
  })

  it('hold more rows when a larger size is asked for', async () => {
    const { otp } = openPanel()

    await sendTo(otp, MANY)
    expect(rowsIn(await textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.SIZE}=${2 * ROWS_ON_A_PAGE}`)))).toBe(MANY)
  })
})

describe('one day of the chart', () => {
  it('leads to the verifications of that day alone', async () => {
    const { otp } = openPanel()

    await startFor(otp, OLD_REF)
    later(DAY_MS)
    await startFor(otp, NEW_REF)

    const page = await textOf(otp, get(recordsBetween(utcDay(NOON))))

    expect(page).toContain(OLD_REF)
    expect(page).not.toContain(NEW_REF)
    await expect(textOf(otp, get(recordsBetween('never')))).resolves.toContain(NEW_REF)
    await expect(panelPageOf(otp)).resolves.toContain(escapedAddress(between(utcDay(NOON))))
  })
})

describe('the page of one verification', () => {
  it('lists the other requests of its number', async () => {
    const { otp } = openPanel()

    await startFor(otp, OLD_REF)

    const address = await recordAddress(otp)

    await expect(textOf(otp, get(address))).resolves.not.toContain(en.others)
    later(HOUR_MS)
    await startFor(otp, NEW_REF)

    const page = await textOf(otp, get(address))

    expect(page).toContain(en.others)
    expect(page).toContain(NEW_REF)
  })

  it('does not exist for an unknown id', async () => {
    const { otp } = openPanel()

    await expect(statusOf(otp, get(`${ROUTE.RECORD}?${PARAMETER.ID}=nobody`))).resolves.toBe(HTTP_STATUS.NOT_FOUND)
    await expect(statusOf(otp, get(ROUTE.RECORD))).resolves.toBe(HTTP_STATUS.NOT_FOUND)
  })
})

describe('what is over', () => {
  it('is a used-up day as soon as the next one begins', async () => {
    const { otp } = await startedPanel({ dailySendLimit: 1, webhook: undefined })

    await expect(panelPageOf(otp)).resolves.toContain(en['status.attention'])
    later(nextUtcDay(Date.now()) - Date.now())

    const page = await healthPageOf(otp)

    expect(page).toContain(en['status.fine'])
    expect(page).toContain(en['limit.reached'])
  })

  it('is a later page of a list whose rows were all erased', async () => {
    const { otp } = openPanel()

    await sendTo(otp, MANY)

    for (let person = 0; person < MANY; person += 1) await otp.erase({ to: phoneAt(person) })

    const page = await textOf(otp, get(SECOND_PAGE))

    expect(page).toContain(en['list.end'])
    expect(page).not.toContain(en['list.empty'])
  })
})

describe('a period of the dashboard', () => {
  it('offers the years since the first code, by the local calendar', async () => {
    fakeDate(Date.parse('2026-01-01T01:00:00Z'))

    const { otp } = await startedPanel({ timeZone: 'America/New_York' })

    later(2 * DAY_MS)

    await expect(panelPageOf(otp)).resolves.toContain(escapedAddress(between(LAST_YEAR.from, LAST_YEAR.to)))
  })

  it('starts the list again at its first row when other dates are asked for', async () => {
    const { otp } = openPanel()
    const page = await textOf(otp, get(`${SECOND_PAGE}&${PARAMETER.UNTIL}=${NOON}&${PARAMETER.SEARCH}=${OLD_REF}`))
    const [, form = ''] = /<div class="sheet">.*?<form(.*?)<\/form>/s.exec(page) ?? []

    expect(form).toContain(OLD_REF)
    expect(form).not.toContain(`name="${PARAMETER.UNTIL}"`)
    expect(form).not.toContain(`name="${PARAMETER.PAGE}"`)
  })
})

describe('a language code that means nothing', () => {
  it.each(['x', 'zz_ZZZ', '!'])('is shown as it is: %s', async code => {
    const { otp } = openPanel()

    await expect(textOf(otp, get(`${ROUTE.RECORDS}?${PARAMETER.LANGUAGE}=${code}`))).resolves.toContain(
      `>${code}</option>`
    )
  })
})

describe('a language code with an extension', () => {
  it('is named by its language', async () => {
    const page = await textOf(openPanel().otp, get(`${ROUTE.RECORDS}?${PARAMETER.LANGUAGE}=en-u-ca-buddhist`))

    expect(page).toContain('>English</option>')
  })
})

describe('the way of one code', () => {
  it('ends where the message was lost, even while the code is open', async () => {
    const { otp } = await startedPanel()

    await tellerOf(otp)(RECEIPT_STATUS.FAILED, UNDELIVERED)

    const page = await recordPageOf(otp)
    const way = journeyIn(page)

    expect([...way.matchAll(/<li class="(\w+)"/g)].map(([, node]) => node).join(' ')).toBe('done done stop ahead')
    expect(way).toContain(en['reason.undeliverable'])
  })
})
