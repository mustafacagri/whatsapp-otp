import { LANGUAGE_GAP } from '../meta/vocabulary.ts'
import { DEFAULT_PURPOSE, isLocale, type Context } from '../options/settings.ts'
import { PAGE_SIZE } from '../reports/list.ts'
import { hasDates, isEverything, WHOLE_HISTORY, type Period } from '../reports/period.ts'
import { METHOD, PERCENT, ROUTE, VERIFICATION_STATES, type ValueOf } from '../shared/constants.ts'
import { wholePercent } from '../shared/numbers.ts'
import { DAY_MS, HOUR_MS, localToday, MINUTE_MS, SECOND_MS, UTC, utcDay, WEEKDAYS } from '../shared/time.ts'
import type { VerificationState } from '../types.ts'
import { html, type Html } from './layout/html.ts'
import { panelTranslator, type Translate } from './translate.ts'

/** What a page shows until somebody asks for another time. */
const DEFAULT_PERIOD: Period = { days: WEEKDAYS }

/** Names of the address's parameters, shared by the links and the form. */
export const PARAMETER = {
  DAYS: 'days',
  SEARCH: 'q',
  REF: 'ref',
  SAME_NUMBER: 'same',
  STATE: 'state',
  PURPOSE: 'purpose',
  LANGUAGE: 'language',
  REPORTED: 'flagged',
  FROM: 'from',
  TO: 'to',
  PAGE: 'page',
  SIZE: 'size',
  UNTIL: 'until',
  ID: 'id',
  LOCALE: 'lang',
  THEME: 'theme',
  SAVED: 'saved'
} as const

export const CHECKED = '1'

/** In the address after a change was stored. */
export const SAVED_VALUE = CHECKED
export const FIRST_PAGE = 1

/** How many rows a page of the list can have. */
export const SIZES = [PAGE_SIZE.DEFAULT, PAGE_SIZE.DEFAULT * 2, PAGE_SIZE.MAX] as const
const WHOLE_NUMBER = /^[1-9]\d{0,12}$/

/** A length is told in the next larger unit once there are so many of it. */
const ENOUGH = 2
const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }
const FULL_DATE: Intl.DateTimeFormatOptions = { ...DATE, year: 'numeric' }
const LONG_DATE: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
const MONTH: Intl.DateTimeFormatOptions = { month: 'short', year: '2-digit' }
const WEEKDAY: Intl.DateTimeFormatOptions = { weekday: 'short' }

/** A Monday. */
const SOME_MONDAY = Date.parse('2024-01-01')

/** After so many days a date needs its year. */
const SAME_YEAR_DAYS = 300
const CLOCK: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
const CLOCK_WITH_SECONDS: Intl.DateTimeFormatOptions = { ...CLOCK, second: '2-digit' }
const PERCENT_STYLE: Intl.NumberFormatOptions = { style: 'percent', maximumFractionDigits: 0 }
const MONEY: Intl.NumberFormatOptions = { style: 'currency' }

/** One message costs a fraction of a cent, which the usual two digits would show as nothing. */
const SMALL_MONEY: Intl.NumberFormatOptions = { ...MONEY, maximumFractionDigits: 4 }
const SMALL_AMOUNT = 0.1

/** The largest first. */
const LONG_UNITS = [
  { unit: 'day', size: DAY_MS },
  { unit: 'hour', size: HOUR_MS },
  { unit: 'minute', size: MINUTE_MS }
] as const

const SHORT_UNIT = { unit: 'second', size: SECOND_MS } as const
const WHOLE_UNITS: Intl.NumberFormatOptions = { style: 'unit', maximumFractionDigits: 0 }
const SIGNED: Intl.NumberFormatOptions = { signDisplay: 'exceptZero', maximumFractionDigits: 0 }
const LANGUAGES: Intl.DisplayNamesOptions = { type: 'language' }

/** In the address, for the whole history. */
const ALL_DAYS = 'all'

/** In place of a value there is not. */
export const NOTHING = '–'

/** Stands for digits that are not shown. */
export const MASK = '•••'

export interface PanelQuery {
  period: Period
  search: string
  /** Only this one, where `search` also finds numbers that end so. */
  ref: string
  /** Only the number of the verification with this id. */
  sameNumberAs: string
  state: VerificationState | undefined
  purpose: string
  language: string
  reported: boolean
  size: number
  page: number
  /** Rows that came later are left out, so that they do not push others to the next page while somebody is reading. */
  until: number | undefined
}

/** How this panel writes texts, numbers and dates. */
export interface View {
  t: Translate
  locale: string
  timeZone: string
  now: number
  /** The date in the panel's time zone. */
  today: string
  /** How long verifications are kept. */
  historyDays: number
  /** Whether codes are sent, which is what the list shows. */
  sendsCodes: boolean
  pathTo: (route: ValueOf<typeof ROUTE>) => string
  number: (value: number) => string
  signed: (value: number) => string
  percent: (part: number, whole: number) => string
  money: (amount: number, currency: string) => string
  time: (at: number) => string
  /** Without the date. */
  clock: (at: number) => string
  /** For events that follow each other closely. */
  seconds: (at: number) => string
  day: (isoDay: string) => string
  month: (isoDay: string) => string
  /** From one day to another, with the year. */
  dates: (from: string, to: string) => string
  /** By its number, from 0 for Monday. */
  weekday: (index: number) => string
  hour: (hour: number) => string
  /** A template language such as `en_US` in the reader's words. */
  languageName: (code: string) => string
  /** The weekday and date a moment falls on. */
  dayOf: (at: number) => string
  /** How long something took. */
  duration: (milliseconds: number) => string
}

const wholeNumber = (text: string): number | undefined => (WHOLE_NUMBER.test(text) ? Number(text) : undefined)

const periodIn = (read: (name: string) => string): Period => {
  const [from, to] = [read(PARAMETER.FROM), read(PARAMETER.TO)]
  const asked = read(PARAMETER.DAYS)
  const days = wholeNumber(asked)

  // Whoever mixes up the two fields still means the days between them.
  if (from !== '') return to !== '' && to < from ? { from: to, to: from } : { from, to: to || from }

  if (asked === ALL_DAYS) return WHOLE_HISTORY

  return days === undefined ? DEFAULT_PERIOD : { days }
}

/**
 * What the address asks for. A period without a day that is kept becomes the usual one. Nothing else is shortened: a
 * part of a ref may be the ref of somebody else.
 */
export const panelQuery = (
  params: URLSearchParams,
  isKept: (period: Period, until: number | undefined) => boolean = () => true,
  now = Number.MAX_SAFE_INTEGER
): PanelQuery => {
  const read = (name: string): string => params.get(name) ?? ''

  const period = periodIn(read)
  const asked = wholeNumber(read(PARAMETER.UNTIL))
  const page = wholeNumber(read(PARAMETER.PAGE)) ?? FIRST_PAGE

  // The first page is always up to date, however somebody came to it.
  const until = page === FIRST_PAGE ? undefined : asked && Math.min(asked, now)

  return {
    period: isKept(period, until) ? period : DEFAULT_PERIOD,
    search: read(PARAMETER.SEARCH),
    ref: read(PARAMETER.REF),
    sameNumberAs: read(PARAMETER.SAME_NUMBER),
    state: VERIFICATION_STATES.find(state => state === read(PARAMETER.STATE)),
    purpose: read(PARAMETER.PURPOSE),
    language: read(PARAMETER.LANGUAGE),
    reported: read(PARAMETER.REPORTED) === CHECKED,
    size: SIZES.find(size => String(size) === read(PARAMETER.SIZE)) ?? PAGE_SIZE.DEFAULT,
    page,
    until
  }
}

export const NO_FILTERS: PanelQuery = panelQuery(new URLSearchParams())

const periodParameters = (period: Period): Record<string, string> =>
  hasDates(period)
    ? { [PARAMETER.FROM]: period.from, [PARAMETER.TO]: period.to }
    : { [PARAMETER.DAYS]: isEverything(period) ? ALL_DAYS : String(period.days) }

/** The query as parameters, without those that say nothing. */
const parametersOf = (query: PanelQuery): Record<string, string> => ({
  ...periodParameters(query.period),
  [PARAMETER.SEARCH]: query.search,
  [PARAMETER.REF]: query.ref,
  [PARAMETER.SAME_NUMBER]: query.sameNumberAs,
  [PARAMETER.STATE]: query.state ?? '',
  [PARAMETER.PURPOSE]: query.purpose,
  [PARAMETER.LANGUAGE]: query.language,
  [PARAMETER.REPORTED]: query.reported ? CHECKED : '',
  [PARAMETER.SIZE]: query.size === PAGE_SIZE.DEFAULT ? '' : String(query.size),
  [PARAMETER.PAGE]: query.page === FIRST_PAGE ? '' : String(query.page),
  [PARAMETER.UNTIL]: query.until === undefined ? '' : String(query.until)
})

/** The moment the list is as of. Later pages keep that of the first one. */
export const untilOf = ({ now }: View, { until = now }: PanelQuery): number => until

/** Where the package serves a route. */
export const pathIn = (basePath: string, route: ValueOf<typeof ROUTE>): string => `${basePath}${route}`

/** So many of so many. */
export const outOf = ({ number }: View, part: number, whole: number): string => `${number(part)} / ${number(whole)}`

/** Several short texts in one line, without the ones there are not. */
export const joined = (parts: readonly (string | false | undefined)[]): string => parts.filter(Boolean).join(' · ')

/** A number as far as anybody may see it. */
export const maskedNumber = (last4: string): string => `${MASK} ${last4}`

/** The query as fields of a form, which has fields of its own for the `asked` ones. */
export const hiddenFields = (query: PanelQuery, asked: readonly string[]): Html[] =>
  Object.entries(parametersOf(query))
    .filter(([name, value]) => value !== '' && !asked.includes(name))
    .map(
      ([name, value]) => html`
        <input type="hidden" name="${name}" value="${value}" />
      `
    )

const addressOf = (path: string, parameters: Record<string, string>): string => {
  const given = Object.entries(parameters).filter(([, value]) => value !== '')

  return `${path}?${new URLSearchParams(given).toString()}`
}

/** A page that takes only the period from the query. */
export const pageLink = (
  { pathTo }: View,
  route: ValueOf<typeof ROUTE>,
  { period }: Pick<PanelQuery, 'period'>
): string => addressOf(pathTo(route), periodParameters(period))

/** The list, with `change` made to the query. Whatever narrows it starts again at its first page. */
export const listLink = ({ pathTo }: View, query: PanelQuery, change: Partial<PanelQuery>): string =>
  addressOf(pathTo(ROUTE.RECORDS), parametersOf({ ...query, page: FIRST_PAGE, until: undefined, ...change }))

/** One verification. The query goes along, for the way back. */
export const recordLink = ({ pathTo }: View, query: PanelQuery, id: string): string =>
  addressOf(pathTo(ROUTE.RECORD), { ...parametersOf(query), [PARAMETER.ID]: id })

/** The name your app gave, or that it gave none. */
export const purposeText = ({ t }: View, purpose: string): string =>
  purpose === DEFAULT_PURPOSE ? t('purpose.none') : purpose

/** Meta writes `en_US` where the web writes `en-US`. */
export const languageNamer = (locale: string): View['languageName'] => {
  const names = new Intl.DisplayNames(locale, LANGUAGES)

  return code => {
    const tag = code.replaceAll(LANGUAGE_GAP.META, LANGUAGE_GAP.WEB)

    // Codes come from the address and from your app, so not every one is a language. An extension has no name.
    return isLocale(tag) ? (names.of(new Intl.Locale(tag).baseName) ?? code) : code
  }
}

const numbersIn = (locale: string): Pick<View, 'duration' | 'money' | 'number' | 'percent' | 'signed'> => {
  const format = (options: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options)

  const [percent, signed] = [format(PERCENT_STYLE), format(SIGNED)]

  return {
    number: value => value.toLocaleString(locale),
    signed: value => signed.format(value),
    percent: (part, whole) => (whole === 0 ? NOTHING : percent.format(wholePercent(part, whole) / PERCENT)),
    money: (amount, currency) => format({ ...(amount < SMALL_AMOUNT ? SMALL_MONEY : MONEY), currency }).format(amount),
    duration: milliseconds => {
      const whole = Math.round(milliseconds / SECOND_MS) * SECOND_MS
      const { unit, size } = LONG_UNITS.find(({ size: one }) => whole >= ENOUGH * one) ?? SHORT_UNIT

      return format({ ...WHOLE_UNITS, unit }).format(milliseconds / size)
    }
  }
}

/** Days of the calendar, which have no time zone. */
const daysIn = (locale: string): Pick<View, 'dates' | 'day' | 'hour' | 'month' | 'weekday'> => {
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: UTC })

  const [day, fullDay, month] = [format(DATE), format(FULL_DATE), format(MONTH)]
  const [weekday, clock] = [format(WEEKDAY), format(CLOCK)]

  return {
    day: isoDay => day.format(Date.parse(isoDay)),
    month: isoDay => month.format(Date.parse(isoDay)),
    dates: (from, to) => fullDay.formatRange(Date.parse(from), Date.parse(to)),
    weekday: index => weekday.format(SOME_MONDAY + index * DAY_MS),
    hour: hour => clock.format(hour * HOUR_MS)
  }
}

/** Moments, as clocks in the panel's time zone show them. */
const timesIn = (locale: string, timeZone: string, now: number): Pick<View, 'clock' | 'dayOf' | 'seconds' | 'time'> => {
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone })

  const [recent, old] = [format({ ...DATE, ...CLOCK }), format({ ...FULL_DATE, ...CLOCK })]
  const [clock, seconds, longDay] = [format(CLOCK), format(CLOCK_WITH_SECONDS), format(LONG_DATE)]

  return {
    time: at => (now - at > SAME_YEAR_DAYS * DAY_MS ? old : recent).format(at),
    clock: at => clock.format(at),
    seconds: at => seconds.format(at),
    dayOf: at => longDay.format(at)
  }
}

export const viewOf = ({ settings, now: clock }: Context, locale: string): View => {
  const { basePath, timeZone, panel, historyDays } = settings
  const now = clock()

  return {
    t: panelTranslator(locale, panel?.messages),
    locale,
    timeZone,
    now,
    today: utcDay(localToday(now, timeZone)),
    historyDays,
    sendsCodes: settings.methods.includes(METHOD.OUTBOUND),
    pathTo: route => pathIn(basePath, route),
    languageName: languageNamer(locale),
    ...numbersIn(locale),
    ...daysIn(locale),
    ...timesIn(locale, timeZone, now)
  }
}
