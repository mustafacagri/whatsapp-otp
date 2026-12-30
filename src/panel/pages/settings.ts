import {
  changeSettings,
  isUsed,
  OFF,
  ON,
  overridesIn,
  SETTING,
  SETTING_NAMES,
  textsOf,
  type SettingName,
  type SettingsChange,
  type SettingTexts
} from '../../options/overrides.ts'
import type { Context, CurrentContext, Settings } from '../../options/settings.ts'
import type { ValueOf } from '../../shared/constants.ts'
import { flag, html, INVALID, type Html } from '../layout/html.ts'
import { ICON } from '../layout/icons.ts'
import { card, factList, withCode } from '../layout/parts.ts'
import type { PlainKey } from '../translate.ts'
import type { View } from '../view.ts'

/** What the buttons of the page do. */
export const ACTION = { SAVE: 'save', RESET: 'reset', PAUSE: 'pause', RESUME: 'resume' } as const
export const ACTION_FIELD = 'action'

/** When the settings were last changed, as the page showed them. */
export const SEEN_AT_FIELD = 'seen-at'
const READ_ONLY_ATTRIBUTE = 'readonly'

/** Sends the form whatever its fields hold. */
const NO_VALIDATE_ATTRIBUTE = 'formnovalidate'
const NUMBER_INPUT = 'type="number" min="1" step="1" required'
const WORDS_INPUT = 'type="text" autocomplete="off" spellcheck="false"'

/** How each button looks, as the style sheet names it; `reset` looks like any other. */
const LOOK = {
  [ACTION.SAVE]: 'primary',
  [ACTION.RESUME]: 'primary',
  [ACTION.PAUSE]: 'halt',
  [ACTION.RESET]: ''
} as const

/** What a field is told when somebody else has changed it, by what its form asked for. */
const CONFLICT = { SAVE: 'settings.conflict', RESET: 'settings.resetConflict' } as const
const FIELD_NAMES = SETTING_NAMES.filter(name => name !== SETTING.PAUSED)

type FieldName = Exclude<SettingName, typeof SETTING.PAUSED>

interface Field {
  name: FieldName
  label: PlainKey
  hint: PlainKey
  isNumber: boolean
}

interface Group {
  title: PlainKey
  fields: readonly Field[]
}

/** A form that was not stored: what was typed, and which settings it is no value for. */
export interface Rejected {
  texts: Partial<SettingTexts>
  isReset: boolean
  invalid: readonly SettingName[]
  /** Those that somebody else has changed meanwhile. */
  conflicts: readonly SettingName[]
  /** What the settings were when the page was opened. */
  seen: Partial<SettingTexts>
}

interface FormState {
  view: View
  /** What the fields hold, which may be what was typed and not stored. */
  shown: SettingTexts
  /** What the code gives. */
  own: SettingTexts
  /** What is in force. */
  stored: SettingTexts
  /** What each field is compared with when it is saved. */
  baseline: SettingTexts
  /** What was changed here. */
  overrides: ReadonlySet<FieldName>
  invalid: readonly SettingName[]
  conflicts: readonly SettingName[]
  /** Whether the form asked to go back to the values of the code. */
  isReset: boolean
  isEditable: boolean
}

interface SettingsState {
  rejected: Rejected | null
  isSaved: boolean
}

const numberField = (name: FieldName, label: PlainKey, hint: PlainKey): Field => ({ name, label, hint, isNumber: true })

const wordsField = (name: FieldName, label: PlainKey, hint: PlainKey): Field => ({ name, label, hint, isNumber: false })

const GROUPS: readonly Group[] = [
  {
    title: 'settings.limits',
    fields: [
      numberField(SETTING.DAILY, 'settings.daily', 'settings.daily.hint'),
      numberField(SETTING.PHONE_HOUR, 'settings.phoneHour', 'settings.phoneHour.hint'),
      numberField(SETTING.PHONE_DAY, 'settings.phoneDay', 'settings.phoneDay.hint'),
      numberField(SETTING.CLIENT_HOUR, 'settings.client', 'settings.client.hint'),
      numberField(SETTING.RESEND_AFTER, 'settings.wait', 'settings.wait.hint')
    ]
  },
  {
    title: 'settings.message',
    fields: [
      wordsField(SETTING.COUNTRIES, 'settings.countries', 'settings.countries.hint'),
      wordsField(SETTING.TEMPLATE_NAME, 'facts.template', 'settings.template.hint'),
      wordsField(SETTING.TEMPLATE_LANGUAGE, 'settings.language', 'settings.language.hint'),
      wordsField(SETTING.PRICE, 'settings.price', 'settings.price.hint')
    ]
  }
]

/** The hidden field with what a setting was when the page was opened. */
export const beforeOf = (name: SettingName): string => `${name}-before`

/** The settings a form holds, each in the field that `fieldOf` names. */
const textsIn = (form: URLSearchParams, fieldOf: (name: SettingName) => string): Partial<SettingTexts> => {
  const fields = FIELD_NAMES.map(name => [name, form.get(fieldOf(name))] as const)

  return Object.fromEntries(fields.filter(([, text]) => text !== null))
}

/** What the edited settings were when the page was opened. */
const seenIn = (form: URLSearchParams): Partial<SettingTexts> => textsIn(form, beforeOf)

/** Only what the reader changed, so that saving an old page does not undo what somebody else changed meanwhile. */
const submittedIn = (form: URLSearchParams): Partial<SettingTexts> => {
  const seen = seenIn(form)

  return Object.fromEntries(
    Object.entries(textsIn(form, name => name)).filter(([name, text]) => text !== seen[name as SettingName])
  )
}

const CHANGES = new Map<string | null, (form: URLSearchParams) => SettingsChange>([
  [ACTION.SAVE, form => ({ texts: submittedIn(form), seen: seenIn(form) })],
  [ACTION.RESET, form => ({ texts: {}, seen: seenIn(form), isReset: true })],
  [ACTION.PAUSE, () => ({ texts: { [SETTING.PAUSED]: ON } })],
  // A page left open must not undo a stop that somebody has made since.
  [ACTION.RESUME, form => ({ texts: { [SETTING.PAUSED]: OFF }, seenAt: Number(form.get(SEEN_AT_FIELD)) })]
])

/** What a form of this page asks for; `undefined` when this page, as the site is set up now, has no such form. */
export const changeIn = (settings: Settings, form: URLSearchParams): SettingsChange | undefined => {
  const change = CHANGES.get(form.get(ACTION_FIELD))?.(form)

  if (change === undefined) return undefined

  const named = { ...change.seen, ...change.texts }

  return SETTING_NAMES.every(name => !(name in named) || isUsed(settings, name)) ? change : undefined
}

/** `null` when all of it is stored. */
export const storeChange = async (context: Context, change: SettingsChange): Promise<Rejected | null> => {
  const { texts, seen = {}, isReset = false } = change
  const { invalid, conflicts } = await changeSettings(context, change)

  return invalid.length + conflicts.length === 0 ? null : { texts, isReset, invalid, conflicts, seen }
}

const button = (action: ValueOf<typeof ACTION>, text: Html | string): Html => html`
  <button
    type="submit"
    name="${ACTION_FIELD}"
    value="${action}"
    class="${LOOK[action]}"
    ${flag(NO_VALIDATE_ATTRIBUTE, action === ACTION.RESET)}>
    ${text}
  </button>
`

/** Stops or restarts all sending at once, whatever else is in the form. */
export const pauseButton = (context: CurrentContext, { t, sendsCodes }: View): Html | null => {
  const { panel, isPaused } = context.settings

  if (!panel?.isEditable || !sendsCodes) return null

  return html`
    <form method="post" class="controls">
      <input type="hidden" name="${SEEN_AT_FIELD}" value="${overridesIn(context).changedAt ?? 0}" />
      ${
        isPaused
          ? button(ACTION.RESUME, t('settings.resume'))
          : button(
              ACTION.PAUSE,
              html`
                ${ICON.PAUSE} ${t('settings.pause')}
              `
            )
      }
    </form>
  `
}

export const settingsLead = ({ t }: View, { panel, isPaused }: Settings): string => {
  if (isPaused) return t('settings.paused')

  return panel?.isEditable ? t('settings.lead') : t('settings.readOnly')
}

const shownValue = ({ t }: View, value: string): string => value || t('settings.unset')

/** Only for a setting that was changed here: what the code says instead. */
const codeNote = ({ view, own, overrides }: FormState, name: FieldName): Html | null => {
  if (!overrides.has(name)) return null

  return html`
    <small class="changed">${view.t('settings.changed', { value: shownValue(view, own[name]) })}</small>
  `
}

/** What keeps the field from being stored, which may be two things at once. */
const faultsOf = ({ view, invalid, conflicts, isReset, stored }: FormState, name: FieldName): string[] => {
  const conflict = isReset ? CONFLICT.RESET : CONFLICT.SAVE

  return [
    invalid.includes(name) && view.t('settings.invalid'),
    conflicts.includes(name) && view.t(conflict, { value: shownValue(view, stored[name]) })
  ].filter(fault => fault !== false)
}

const fieldRow = (state: FormState, { name, label, hint, isNumber }: Field): Html => {
  const { view, shown, baseline, isEditable } = state
  const { t } = view
  const faults = faultsOf(state, name)
  const hintId = `${name}-hint`
  const faultId = `${name}-fault`
  const describedBy = faults.length > 0 ? [hintId, faultId] : [hintId]

  return html`
    <div class="setting">
      <div>
        <label for="${name}">${t(label)}</label>
        <small id="${hintId}">${withCode(t(hint))}</small>
      </div>
      <div>
        <input
          id="${name}"
          name="${name}"
          value="${shown[name]}"
          aria-describedby="${describedBy.join(' ')}"
          ${flag(NUMBER_INPUT, isNumber)}
          ${flag(WORDS_INPUT, !isNumber)}
          ${flag(READ_ONLY_ATTRIBUTE, !isEditable)}
          ${flag(INVALID, faults.length > 0)} />
        <input type="hidden" name="${beforeOf(name)}" value="${baseline[name]}" />
        ${
          faults.length === 0
            ? codeNote(state, name)
            : html`
                <small class="wrong" id="${faultId}" role="alert">${faults.join(' ')}</small>
              `
        }
      </div>
    </div>
  `
}

const formButtons = ({ view: { t, time }, overrides }: FormState, at: number | null): Html => html`
  <div class="save">
    ${button(ACTION.SAVE, t('settings.save'))} ${overrides.size > 0 ? button(ACTION.RESET, t('settings.reset')) : null}
    ${
      at === null
        ? null
        : html`
            <small>${t('settings.changedAt', { time: time(at) })}</small>
          `
    }
  </div>
`

/** What only the code can say. */
const codeCard = ({ t, number }: View, { phoneNumberId, timeZone, historyDays, webhook, basePath }: Settings): Html =>
  card(
    t('settings.code'),
    html`
      ${factList([
        { name: t('settings.sender'), value: phoneNumberId },
        { name: t('settings.timeZone'), value: timeZone },
        { name: t('settings.history'), value: number(historyDays) },
        { name: t('check.webhook'), value: webhook === undefined ? t('check.webhook.off') : t('settings.on') },
        { name: t('settings.address'), value: basePath }
      ])}
      <p class="small apart">${withCode(t('settings.code.note'))}</p>
    `
  )

const savedNote = ({ t }: View): Html => html`
  <p class="saved" role="status">${ICON.SENT} ${t('settings.saved')}</p>
`

/** What happened, what follows from it, and what this reader can do about it. */
const damagedNote = ({ t, sendsCodes }: View, isEditable: boolean): Html => html`
  <p class="damaged" role="alert">
    ${t('settings.damaged')} ${sendsCodes ? t('settings.damaged.stopped') : null}
    ${sendsCodes && isEditable ? t('settings.damaged.restart') : null}
  </p>
`

/** Sending was not started, because the page that asked for it was older than the last change. */
const outdatedNote = ({ t }: View): Html => html`
  <p class="damaged" role="alert">${t('settings.outdated')}</p>
`

/** Moves on to what somebody else has stored only for a field whose reader is told about it. */
const baselineOf = (stored: SettingTexts, rejected: Rejected | null): SettingTexts => {
  if (rejected === null) return stored

  const { texts, seen, conflicts } = rejected
  const untold = FIELD_NAMES.filter(name => name in texts && !conflicts.includes(name))

  return { ...stored, ...Object.fromEntries(untold.map(name => [name, seen[name] ?? stored[name]])) }
}

const formStateOf = (
  { settings, configured }: CurrentContext,
  view: View,
  overrides: Partial<SettingTexts>,
  rejected: Rejected | null
): FormState => {
  const stored = textsOf(settings)

  return {
    view,
    shown: { ...stored, ...rejected?.texts },
    own: textsOf(configured),
    stored,
    baseline: baselineOf(stored, rejected),
    overrides: new Set(FIELD_NAMES.filter(name => name in overrides && isUsed(settings, name))),
    invalid: rejected?.invalid ?? [],
    conflicts: rejected?.conflicts ?? [],
    isReset: rejected?.isReset === true,
    isEditable: settings.panel?.isEditable === true
  }
}

export const settingsBody = (context: CurrentContext, view: View, { rejected, isSaved }: SettingsState): Html => {
  const { texts, changedAt, isIntact } = overridesIn(context)
  const state = formStateOf(context, view, texts, rejected)

  const groups = GROUPS.map(({ title, fields }) => {
    const shown = fields.filter(({ name }) => isUsed(context.settings, name))
    const [only, ...others] = shown

    return card(
      view.t(others.length === 0 && only !== undefined ? only.label : title),
      html`
        <div class="settings">${shown.map(field => fieldRow(state, field))}</div>
      `
    )
  })

  return html`
    ${isIntact ? null : damagedNote(view, state.isEditable)}
    ${rejected?.conflicts.includes(SETTING.PAUSED) ? outdatedNote(view) : null}
    ${isSaved && rejected === null ? savedNote(view) : null}
    <form method="post" class="settings-form">${groups}${state.isEditable ? formButtons(state, changedAt) : null}</form>
    ${codeCard(view, context.settings)}
  `
}
