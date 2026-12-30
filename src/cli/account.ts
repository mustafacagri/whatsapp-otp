import {
  BAD_QUALITY,
  EDGE,
  MESSAGING_SCOPE,
  NOT_PERMITTED,
  SYSTEM_USER,
  UNUSABLE_PHONE_STATUS
} from '../meta/vocabulary.ts'
import { SECRET_COMMAND } from '../shared/constants.ts'
import { isRecord, text, type Json } from '../shared/guards.ts'
import { SECOND_MS } from '../shared/time.ts'
import { KEY_BYTES, Keys } from '../storage/keys.ts'
import { failed, ok, skipped, UNKNOWN, type Check } from './check.ts'
import { Graph, incomplete, type Unanswered } from './graph.ts'
import { checkHealth } from './health.ts'
import { checkStatus, checkTemplate, templateBody, templateLabel } from './template.ts'

/** The environment the command line reads. */
export const VARIABLE = {
  PHONE_NUMBER_ID: 'WHATSAPP_PHONE_NUMBER_ID',
  ACCESS_TOKEN: 'WHATSAPP_ACCESS_TOKEN',
  BUSINESS_ACCOUNT_ID: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
  TEMPLATE: 'WHATSAPP_OTP_TEMPLATE',
  LANGUAGES: 'WHATSAPP_OTP_LANGUAGES',
  APP_ID: 'WHATSAPP_APP_ID',
  APP_SECRET: 'WHATSAPP_APP_SECRET',
  SECRET: 'WHATSAPP_OTP_SECRET'
} as const

const IDENTIFIER = /^\S+$/

/** Meta adds states, so an unknown one is only shown. */
const UNUSABLE: ReadonlySet<string> = new Set(Object.values(UNUSABLE_PHONE_STATUS))
const NEVER_EXPIRES = 0

const FIELDS = {
  HEALTH: 'health_status',
  TEMPLATE: 'name,language,status,category,components,message_send_ttl_seconds',
  PHONE: 'id,display_phone_number,quality_rating,status'
} as const

export interface AccountConfig {
  phoneNumberId: string
  accessToken: string
  businessAccountId: string
  template: string
  languages: readonly string[]
  /** The app that runs the package. Its secret is only needed to look at the token. */
  app: { id: string; secret: string }
  /** The package's own secret, which it needs to start. */
  secret: string
}

interface Translations {
  ok: true
  byLanguage: Map<string, Check>
}

/** A name as Meta writes it. With a space in it, it would match nothing and look missing. */
const isIdentifier = (value: unknown): boolean => typeof value === 'string' && IDENTIFIER.test(value)

/** Meta names no cause when an account may not create these templates yet. */
const hintFor = (code: string | undefined): string =>
  code === NOT_PERMITTED ? '. Meta usually wants a verified business first, see docs/setup.md' : ''

const isApp = ({ whatsapp_business_api_data: data }: Json, id: string): boolean => isRecord(data) && data.id === id

const checkExpiry = ({ type, expires_at: expiresAt }: Json): Check => {
  if (expiresAt === NEVER_EXPIRES) return ok('the token does not expire')

  const date = new Date(typeof expiresAt === 'number' && expiresAt > 0 ? expiresAt * SECOND_MS : Number.NaN)

  if (Number.isNaN(date.getTime())) return failed('Meta did not say when the token expires')

  if (date.getTime() <= Date.now()) return failed(`the token expired on ${date.toISOString()}`)

  const message = `the token expires on ${date.toISOString()}`

  return type === SYSTEM_USER
    ? ok(`${message}; make a new one before, or sign-in stops`)
    : failed(`${message}; use a system user token`)
}

const checkScopes = (scopes: unknown): Check =>
  Array.isArray(scopes) && scopes.includes(MESSAGING_SCOPE)
    ? ok('the token may send messages')
    : failed(`the token lacks ${MESSAGING_SCOPE}`)

const checkSecret = (secret: string): Check => {
  if (secret === '') return failed(`${VARIABLE.SECRET} is not set; run: ${SECRET_COMMAND}`)

  try {
    new Keys(secret)

    return ok(`${VARIABLE.SECRET} can be used`)
  } catch {
    return failed(`${VARIABLE.SECRET} must be at least ${KEY_BYTES} bytes in hex or base64; run: ${SECRET_COMMAND}`)
  }
}

/** The WhatsApp Business account behind the settings, as `setup` and `doctor` see it. */
export class Account {
  readonly #config: AccountConfig
  readonly #fetch: typeof fetch
  readonly #graph: Graph
  readonly #accountPath: string

  constructor(config: AccountConfig, fetcher: typeof fetch) {
    this.#config = config
    this.#fetch = fetcher
    this.#graph = new Graph(config.accessToken, fetcher)
    this.#accountPath = encodeURIComponent(config.businessAccountId)
  }

  /** The template's translations, by language, or why they could not be read. */
  async translations(): Promise<Translations | Unanswered> {
    const { template } = this.#config

    const reply = await this.#graph.list(`${this.#accountPath}/${EDGE.TEMPLATES}`, {
      name: template,
      fields: FIELDS.TEMPLATE
    })

    if (!reply.ok) return reply

    // Without these two, an existing translation would look missing and be created again.
    if (!reply.items.every(({ name, language }) => isIdentifier(name) && isIdentifier(language))) return incomplete()

    // Meta matches the name loosely.
    const own = reply.items.filter(({ name }) => name === template)

    return { ok: true, byLanguage: new Map(own.map(entry => [text(entry.language) ?? '', checkTemplate(entry)])) }
  }

  async create(language: string): Promise<Check> {
    const { template } = this.#config
    const name = templateLabel(template, language)
    const reply = await this.#graph.post(`${this.#accountPath}/${EDGE.TEMPLATES}`, templateBody(template, language))

    if (!reply.ok && !reply.uncertain) return failed(`${name} was not created: ${reply.reason}${hintFor(reply.code)}`)

    if (!reply.ok || text(reply.body.id) === undefined) {
      const reason = reply.ok ? 'Meta named no template' : reply.reason

      return failed(`${name} may or may not have been created: ${reason}. Run setup again; it looks first`)
    }

    return checkStatus(name, text(reply.body.status) ?? UNKNOWN)
  }

  /** What Meta says about the number, its account and the business behind them. */
  async health(): Promise<Check[]> {
    const path = encodeURIComponent(this.#config.phoneNumberId)
    const reply = await this.#graph.get(path, { fields: FIELDS.HEALTH })

    return reply.ok ? checkHealth(reply.body) : [skipped(`whether Meta lets this account send: ${reply.reason}`)]
  }

  async doctor(): Promise<Check[]> {
    const checks = await Promise.all([
      this.#checkSender(),
      this.health(),
      this.#checkTranslations(),
      this.#checkSubscription(),
      this.#checkToken()
    ])

    return [checkSecret(this.#config.secret), ...checks.flat()]
  }

  async #checkSender(): Promise<Check> {
    const { phoneNumberId, businessAccountId } = this.#config
    const reply = await this.#graph.list(`${this.#accountPath}/${EDGE.PHONE_NUMBERS}`, { fields: FIELDS.PHONE })

    if (!reply.ok) return failed(`phone numbers: ${reply.reason}`)

    const sender = reply.items.find(({ id }) => id === phoneNumberId)

    if (sender === undefined)
      return failed(`phone number ID ${phoneNumberId} is not in business account ${businessAccountId}`)

    const quality = text(sender.quality_rating) ?? UNKNOWN
    const status = text(sender.status)
    const name = text(sender.display_phone_number) ?? phoneNumberId
    const message = `sender ${name}, ${(status ?? UNKNOWN).toLowerCase()}, quality ${quality.toLowerCase()}`

    if (status === undefined) return failed(`${message}; Meta does not say whether it can send, so try again`)

    if (UNUSABLE.has(status)) return failed(`${message}; it sends nothing in this state, see docs/setup.md`)

    return quality === BAD_QUALITY ? failed(message) : ok(message)
  }

  async #checkTranslations(): Promise<Check[]> {
    const { languages, template } = this.#config
    const found = await this.translations()

    if (!found.ok) return [failed(`templates: ${found.reason}`)]

    return languages.map(
      language =>
        found.byLanguage.get(language) ??
        failed(`${templateLabel(template, language)} does not exist. Run setup to create it`)
    )
  }

  async #checkSubscription(): Promise<Check> {
    const { app } = this.#config
    const reply = await this.#graph.list(`${this.#accountPath}/${EDGE.SUBSCRIBED_APPS}`)

    if (!reply.ok) {
      const message = `webhook subscription: ${reply.reason}`

      // Whoever names the app wants to know.
      return app.id === '' ? skipped(message) : failed(message)
    }

    if (app.id !== '')
      return reply.items.some(entry => isApp(entry, app.id))
        ? ok(`app ${app.id} is subscribed to this account's webhooks`)
        : failed(`app ${app.id} is not subscribed to this account`)

    if (reply.items.length === 0) return skipped('no app is subscribed to this account, so no webhook arrives')

    return skipped(`some app is subscribed to this account; set ${VARIABLE.APP_ID} to check that it is yours`)
  }

  async #checkToken(): Promise<Check[]> {
    const { app, accessToken } = this.#config

    if (app.id === '' || app.secret === '')
      return [skipped(`token expiry: set ${VARIABLE.APP_ID} and ${VARIABLE.APP_SECRET} to check it`)]

    const graph = new Graph(`${app.id}|${app.secret}`, this.#fetch)
    const reply = await graph.get(EDGE.DEBUG_TOKEN, { input_token: accessToken })

    if (!reply.ok) return [failed(`token: ${reply.reason}`)]

    const data = isRecord(reply.body.data) ? reply.body.data : {}

    if (data.is_valid !== true) return [failed('the token is not valid')]

    return [checkExpiry(data), checkScopes(data.scopes)]
  }
}
