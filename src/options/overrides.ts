import { isDeepStrictEqual } from 'node:util'
import { assertPositive, assertValid } from '../shared/assert.ts'
import { METHOD, type ValueOf } from '../shared/constants.ts'
import { isRecord, parsedJson } from '../shared/guards.ts'
import { numberOrNullIn, textOrNullIn } from '../storage/database.ts'
import { COLUMN } from '../storage/schema.ts'
import type { Limits, Template } from '../types.ts'
import {
  callingCodesOf,
  frozenAt,
  limitsOf,
  priceOf,
  type Context,
  type CurrentContext,
  type Settings
} from './settings.ts'
import { templateOf } from './template.ts'

/** What can be changed in the panel. Nothing here is a secret, and nothing here deletes what is stored. */
export const SETTING = {
  PAUSED: 'isPaused',
  TEMPLATE_NAME: 'templateName',
  TEMPLATE_LANGUAGE: 'templateLanguage',
  DAILY: 'dailySendLimit',
  PHONE_HOUR: 'perPhonePerHour',
  PHONE_DAY: 'perPhonePerDay',
  CLIENT_HOUR: 'perClientPerHour',
  RESEND_AFTER: 'resendAfterSeconds',
  COUNTRIES: 'allowedCallingCodes',
  PRICE: 'pricePerMessage'
} as const

export const ON = 'on'
export const OFF = ''
const CODE_GAP = /[\s,;]+/
const CODE_JOINT = ', '
const PRICE_GAP = /\s+/

/** `1,200` is twelve hundred to one person and little more than one to another. */
const UNCLEAR_COMMA = /^[1-9]\d*,\d{3}$/
const DECIMAL_COMMA = ','
const DECIMAL_POINT = '.'
export const SETTING_NAMES = Object.values(SETTING)
const SELECT_OVERRIDES = 'SELECT overrides, overrides_at FROM config'

/** Every change gets a time of its own, even in the same millisecond, so that a page from before it is known as old. */
const STORE_OVERRIDES = `
  UPDATE config SET overrides = $overrides, overrides_at = max($now, coalesce(overrides_at, 0) + 1)`

/** What still counts where no codes are sent. */
const FOR_EVERY_METHOD: ReadonlySet<SettingName> = new Set([SETTING.CLIENT_HOUR, SETTING.COUNTRIES])

/** A template that is always good, to try a part of another with. */
const ANY_TEMPLATE: Template = { name: 'any', language: 'en' }

export type SettingName = ValueOf<typeof SETTING>

/** Each setting as a form field holds it. They are stored the same way. */
export type SettingTexts = Record<SettingName, string>

interface Editable {
  /** Throws a `TypeError` when the text is not a value for it. */
  read: (settings: Settings, text: string) => Settings
  write: (settings: Settings) => string
}

interface Overrides {
  texts: Partial<SettingTexts>
  /** The settings of the code with these in place of their own. */
  settings: Settings
  /** Whether every stored setting makes sense. */
  isIntact: boolean
  /** Settings this version does not know: another one, sharing the database, may. */
  unknown: Record<string, unknown>
  /** When somebody last changed one. */
  changedAt: number | null
}

export interface SettingsChange {
  texts: Partial<SettingTexts>
  /** What these settings were when the person decided to change them. */
  seen?: Partial<SettingTexts>
  /** Goes back to the values of the code for what was seen. Sending that was stopped stays stopped. */
  isReset?: boolean
  /** When somebody had last changed anything, or 0. After a later change, this one can no longer change anything. */
  seenAt?: number
}

/** Why nothing was stored, or two empty lists. */
interface Refusal {
  /** Settings whose text is no value for them. */
  invalid: SettingName[]
  /** Settings that somebody else has changed since they were seen. */
  conflicts: SettingName[]
}

const limit = (name: keyof Limits): Editable => ({
  read: (settings, text) => ({ ...settings, limits: limitsOf({ ...settings.limits, [name]: Number(text) }) }),
  write: ({ limits }) => String(limits[name])
})

/** A site that sends no codes has no template, and one stored from before then waits until it does again. */
const withTemplate = (settings: Settings, change: Partial<Template>): Settings => {
  const template = templateOf({ ...(settings.template ?? ANY_TEMPLATE), ...change })

  return settings.template === null ? settings : { ...settings, template }
}

const EDITABLE: Record<SettingName, Editable> = {
  [SETTING.PAUSED]: {
    read: (settings, text) => {
      assertValid(text === ON || text === OFF, '`isPaused` is on or empty')

      return { ...settings, isPaused: text === ON }
    },
    write: ({ isPaused }) => (isPaused ? ON : OFF)
  },
  [SETTING.TEMPLATE_NAME]: {
    read: (settings, text) => withTemplate(settings, { name: text.trim() }),
    write: ({ template }) => template?.name ?? ''
  },
  [SETTING.TEMPLATE_LANGUAGE]: {
    read: (settings, text) => withTemplate(settings, { language: text.trim() }),
    write: ({ template }) => template?.language ?? ''
  },
  [SETTING.DAILY]: {
    read: (settings, text) => {
      const dailySendLimit = Number(text)

      assertPositive({ dailySendLimit })

      return { ...settings, dailySendLimit }
    },
    write: ({ dailySendLimit }) => String(dailySendLimit)
  },
  [SETTING.PHONE_HOUR]: limit(SETTING.PHONE_HOUR),
  [SETTING.PHONE_DAY]: limit(SETTING.PHONE_DAY),
  [SETTING.CLIENT_HOUR]: limit(SETTING.CLIENT_HOUR),
  [SETTING.RESEND_AFTER]: limit(SETTING.RESEND_AFTER),
  [SETTING.COUNTRIES]: {
    /** Nothing means every country. */
    read: (settings, text) => {
      if (text.trim() === '') return { ...settings, allowedCallingCodes: undefined }

      return { ...settings, allowedCallingCodes: callingCodesOf(text.split(CODE_GAP).filter(Boolean)) }
    },
    write: ({ allowedCallingCodes = [] }) => allowedCallingCodes.join(CODE_JOINT)
  },
  [SETTING.PRICE]: {
    /** An amount and a currency, such as `0.0009 USD`. Nothing means that no cost is estimated. */
    read: (settings, text) => {
      const [amount = '', currency = '', ...rest] = text.trim().split(PRICE_GAP)

      assertValid(rest.length === 0, 'A price is an amount and a currency')
      assertValid(!UNCLEAR_COMMA.test(amount), 'A price has a point before its decimals, and nothing between thousands')

      if (amount === '') return { ...settings, pricePerMessage: undefined }

      const price = { amount: Number(amount.replace(DECIMAL_COMMA, DECIMAL_POINT)), currency: currency.toUpperCase() }

      return { ...settings, pricePerMessage: priceOf(price) }
    },
    write: ({ pricePerMessage: price }) => (price === undefined ? '' : `${price.amount} ${price.currency}`)
  }
}

export const textsOf = (settings: Settings): SettingTexts =>
  Object.fromEntries(SETTING_NAMES.map(name => [name, EDITABLE[name].write(settings)])) as SettingTexts

/** The settings with `texts` in place of their own values. A text that is no value for its setting changes nothing. */
const applied = (
  configured: Settings,
  texts: Partial<SettingTexts>
): { settings: Settings; invalid: SettingName[] } => {
  const invalid: SettingName[] = []
  let settings = configured

  for (const name of SETTING_NAMES) {
    const text = texts[name]

    if (text === undefined) continue

    try {
      settings = EDITABLE[name].read(settings, text)
    } catch (error) {
      if (!(error instanceof TypeError)) throw error

      invalid.push(name)
    }
  }

  return { settings, invalid }
}

const isSettingName = (name: string): name is SettingName => Object.hasOwn(EDITABLE, name)

/** What was changed in the panel. */
export const overridesIn = ({ db, configured }: Context): Overrides => {
  const row = db.read(() => db.get(SELECT_OVERRIDES)) ?? {}
  const stored = textOrNullIn(row, COLUMN.OVERRIDES)
  const parsed = stored === null ? {} : parsedJson(stored)
  const entries = Object.entries(isRecord(parsed) ? parsed : {})
  const known = entries.filter(([name]) => isSettingName(name))
  const texts = Object.fromEntries(known.filter(([, text]) => typeof text === 'string')) as Partial<SettingTexts>
  const { settings, invalid } = applied(configured, texts)
  const wrong: ReadonlySet<string> = new Set(invalid)
  const usable = Object.entries(texts).filter(([name]) => !wrong.has(name))

  return {
    texts: Object.fromEntries(usable) as Partial<SettingTexts>,
    settings,
    isIntact: isRecord(parsed) && usable.length === known.length,
    unknown: Object.fromEntries(entries.filter(([name]) => !isSettingName(name))),
    changedAt: numberOrNullIn(row, COLUMN.OVERRIDES_AT)
  }
}

/**
 * The settings in force. When a stored one makes no sense, a limit somebody set may be lost, so nothing is sent until
 * somebody has looked.
 */
const inForce = ({ settings, isIntact }: Overrides): Settings =>
  // Only sending can be stopped or limited, so a site that sends nothing is never told that it is.
  settings.methods.includes(METHOD.OUTBOUND)
    ? { ...settings, isPaused: !isIntact || settings.isPaused }
    : { ...settings, isPaused: false, dailySendLimit: 0 }

/** The same context with what was changed in the panel. Read every time: another process may have changed it. */
export const withOverrides = (context: Context): CurrentContext => ({
  ...context,
  settings: inForce(overridesIn(context)),
  isCurrent: true
})

/** Settings and numbers come from one snapshot and one moment, so they agree with each other. */
export const readCurrent = <Result>(context: Context, read: (still: CurrentContext) => Result): Result =>
  context.db.read(() => read(frozenAt(withOverrides(context), context.now())))

/** Whether a setting does anything on this site. The panel shows no other. */
export const isUsed = (settings: Settings, name: SettingName): boolean =>
  settings.methods.includes(METHOD.OUTBOUND) || FOR_EVERY_METHOD.has(name)

/** What stays stored without the `undone` settings. After damage sending stays stopped until somebody starts it. */
const keptOf = ({ texts, isIntact, unknown }: Overrides, undone: Partial<SettingTexts>): Record<string, unknown> => {
  const { [SETTING.PAUSED]: paused, ...others } = texts
  const stop = isIntact ? paused : ON
  const kept = Object.entries(others).filter(([name]) => !(name in undone))

  return {
    ...unknown,
    ...Object.fromEntries(kept),
    ...(stop !== undefined && { [SETTING.PAUSED]: stop })
  }
}

/** Stores the settings that are named and leaves the others alone, whoever changed them. Stores all of them or none. */
export const changeSettings = (
  context: Context,
  { texts, seen = {}, isReset = false, seenAt }: SettingsChange
): Promise<Refusal> =>
  context.db.write(() => {
    const { configured, db, now } = context
    const { settings, invalid } = applied(configured, texts)
    const written = textsOf(settings)
    const before = overridesIn(context)
    const current = textsOf(inForce(before))
    const isOutdated = seenAt !== undefined && seenAt !== (before.changedAt ?? 0)

    const isWanted = (name: SettingName): boolean => !invalid.includes(name) && written[name] === current[name]

    // A reset undoes every setting its reader saw; anything else only what it names.
    const conflicts = SETTING_NAMES.filter(name => name in (isReset ? seen : texts)).filter(
      name => (isOutdated || (seen[name] ?? current[name]) !== current[name]) && (isReset || !isWanted(name))
    )

    if (invalid.length === 0 && conflicts.length === 0) {
      // Stored even when the code says the same: the code of another process may say something else.
      const changed = SETTING_NAMES.filter(name => name in texts).map(name => [name, written[name]] as const)
      const after = { ...keptOf(before, isReset ? seen : {}), ...Object.fromEntries(changed) }
      const isSame = before.isIntact && isDeepStrictEqual(after, { ...before.unknown, ...before.texts })

      if (!isSame) db.run(STORE_OVERRIDES, { overrides: JSON.stringify(after), now: now() })
    }

    return { invalid, conflicts }
  })
