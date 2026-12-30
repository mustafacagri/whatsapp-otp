import { DEMO_LANGUAGES, isDemoLanguage } from '../demo/texts.ts'
import { createSender, generateCode } from '../meta/sender.ts'
import { DIGITS, NOT_ON_LIST, TOKEN } from '../meta/vocabulary.ts'
import { languageOf, templateNameOf } from '../options/template.ts'
import { DEFAULT_LANGUAGE } from '../panel/translate.ts'
import {
  COMMAND,
  DISPATCH_STATUS,
  NPX_COMMAND,
  PACKAGE_NAME,
  SECRET_COMMAND,
  type ValueOf
} from '../shared/constants.ts'
import { parsePhone } from '../shared/phone.ts'
import { newSecret } from '../storage/keys.ts'
import { Account, VARIABLE, type AccountConfig } from './account.ts'
import { CHECK_STATUS, type Check } from './check.ts'

/** `WAITING`: nothing is wrong, but Meta has not approved everything yet. */
export const EXIT = { OK: 0, FAILED: 1, WAITING: 2 } as const

const REQUIRED = [
  VARIABLE.PHONE_NUMBER_ID,
  VARIABLE.ACCESS_TOKEN,
  VARIABLE.BUSINESS_ACCOUNT_ID,
  VARIABLE.TEMPLATE,
  VARIABLE.LANGUAGES
] as const

/** How Meta writes these. A character too many would look like a broken connection, or ask for something else. */
const SHAPES = [
  [VARIABLE.PHONE_NUMBER_ID, DIGITS],
  [VARIABLE.BUSINESS_ACCOUNT_ID, DIGITS],
  [VARIABLE.ACCESS_TOKEN, TOKEN],
  [VARIABLE.APP_ID, DIGITS],
  [VARIABLE.APP_SECRET, TOKEN]
] as const

const PLAIN_NAME = /^[\w./\\:~-]+$/
const DEMO_PORT = 4321
const EXAMPLE_TEMPLATE = 'login_code'
const EXAMPLE_LANGUAGE = 'en_US'

/** A variable that only the application reads. */
const PANEL_VARIABLE = 'WHATSAPP_OTP_PANEL_PASSWORD'
const LANGUAGE_SEPARATOR = ','
const STATUS_WIDTH = Math.max(...Object.values(CHECK_STATUS).map(({ length }) => length))

/** The option that names a file with the variables. */
export const ENV_FILE = 'env'

/** The option that answers every question with yes. */
export const YES = 'yes'

/** The option that prints the version. */
export const VERSION = 'version'

/** Not a number, so that a copied line sends nothing to a stranger. */
const OWN_NUMBER = 'YOUR_NUMBER'

const HELP = `${PACKAGE_NAME} <command> [--${ENV_FILE} <file>] [--${YES}]

  ${COMMAND.DEMO}     Try it on this computer, without Meta: ${COMMAND.DEMO} [${DEMO_LANGUAGES.join('|')}]
  ${COMMAND.SECRET}   Print a new value for ${VARIABLE.SECRET}
  ${COMMAND.SETUP}    Create the missing authentication templates, after asking
  ${COMMAND.DOCTOR}   Check the secret, number, templates, webhook subscription and token
  ${COMMAND.SEND}     Send one real code to your own phone: ${COMMAND.SEND} ${OWN_NUMBER} [language]

  --${ENV_FILE}      Read the variables below from this file
  --${YES}      Answer yes to every question, where nobody can type
  --${VERSION}  Print the version of this package

Read from the environment:
  ${VARIABLE.PHONE_NUMBER_ID}, ${VARIABLE.ACCESS_TOKEN}, ${VARIABLE.BUSINESS_ACCOUNT_ID}
  ${VARIABLE.TEMPLATE}     template name, for example ${EXAMPLE_TEMPLATE}
  ${VARIABLE.LANGUAGES}    comma separated, for example tr,${EXAMPLE_LANGUAGE}
  ${VARIABLE.SECRET}       what ${COMMAND.SECRET} printed, for ${COMMAND.DOCTOR}
  ${VARIABLE.APP_ID}, ${VARIABLE.APP_SECRET}   optional, to check the subscribed app and the token's expiry`

/** What a new file of variables holds. */
export const STARTER_FILE = `${VARIABLE.PHONE_NUMBER_ID}=
${VARIABLE.ACCESS_TOKEN}=
${VARIABLE.BUSINESS_ACCOUNT_ID}=
${VARIABLE.TEMPLATE}=${EXAMPLE_TEMPLATE}
${VARIABLE.LANGUAGES}=${EXAMPLE_LANGUAGE}
# What this prints: ${SECRET_COMMAND}
${VARIABLE.SECRET}=
# Run it again for this one. In a password of your own, a # or a quote could cut it short
${PANEL_VARIABLE}=`

const SEE_HELP = `See: ${NPX_COMMAND} --${COMMAND.HELP}`

/** `confirm` is also a no where there is no terminal. */
const NOBODY_ASKED = `Where nobody can answer, add --${YES}.`

type ExitCode = ValueOf<typeof EXIT>

export interface Terminal {
  env: Readonly<Record<string, string | undefined>>
  /** The file they were read from, if one was named. */
  envFile?: string | undefined
  fetch: typeof fetch
  print: (line: string) => void
  /** Asks a yes or no question; `false` when nobody can answer. */
  confirm: (question: string) => Promise<boolean>
  /** Ends when the person has seen enough. */
  untilStopped: () => Promise<unknown>
}

type Command = (terminal: Terminal, args: readonly string[]) => ExitCode | Promise<ExitCode>

interface Entry {
  run: Command
  maxArguments: number
}

/** The name of a file as a shell takes it for one word. */
const quoted = (file: string): string => (PLAIN_NAME.test(file) ? file : `"${file}"`)

/** A command of this package as somebody types it, with the file they named. */
const lineFor = ({ envFile }: Terminal, ...words: readonly string[]): string =>
  [NPX_COMMAND, ...words, ...(envFile === undefined ? [] : [`--${ENV_FILE}`, quoted(envFile)])].join(' ')

const VERDICT: Record<ExitCode, (terminal: Terminal) => string> = {
  [EXIT.OK]: terminal => `Ready. Try it with one real code: ${lineFor(terminal, COMMAND.SEND, OWN_NUMBER)}`,
  [EXIT.WAITING]: terminal =>
    `Not ready yet: Meta is still reviewing. In a few minutes, run again: ${lineFor(terminal, COMMAND.DOCTOR)}`,
  [EXIT.FAILED]: terminal =>
    `Not ready: fix what says ${CHECK_STATUS.FAILED}, then run again: ${lineFor(terminal, COMMAND.DOCTOR)}`
}

const languagesIn = (value: string): string[] => {
  const languages = value
    .split(LANGUAGE_SEPARATOR)
    .map(language => language.trim())
    .filter(Boolean)

  if (languages.length === 0) throw new Error(`${VARIABLE.LANGUAGES} names no language`)

  return [...new Set(languages.map(languageOf))]
}

const configOf = ({ env, envFile }: Terminal): AccountConfig => {
  const read = (name: string): string => env[name] ?? ''

  const missing = REQUIRED.filter(name => read(name).trim() === '')

  // Your application would read the space too, and refuse the value or send it to Meta.
  const padded = Object.values(VARIABLE).filter(name => read(name) !== read(name).trim())

  if (missing.length > 0)
    throw new Error(
      envFile === undefined
        ? `Not set: ${missing.join(', ')}. To read them from a file, add --${ENV_FILE} .env`
        : `Missing or empty in ${envFile}: ${missing.join(', ')}. docs/setup.md shows where each value comes from.`
    )

  if (padded.length > 0) throw new Error(`Starts or ends with a space: ${padded.join(', ')}`)

  const misshapen = SHAPES.filter(([name, shape]) => read(name) !== '' && !shape.test(read(name))).map(([name]) => name)

  if (misshapen.length > 0) throw new Error(`Not as Meta writes it, copy it again: ${misshapen.join(', ')}`)

  return {
    phoneNumberId: read(VARIABLE.PHONE_NUMBER_ID),
    accessToken: read(VARIABLE.ACCESS_TOKEN),
    businessAccountId: read(VARIABLE.BUSINESS_ACCOUNT_ID),
    template: templateNameOf(read(VARIABLE.TEMPLATE)),
    languages: languagesIn(read(VARIABLE.LANGUAGES)),
    app: { id: read(VARIABLE.APP_ID), secret: read(VARIABLE.APP_SECRET) },
    secret: read(VARIABLE.SECRET)
  }
}

const report = ({ print }: Terminal, checks: readonly Check[]): ExitCode => {
  const found = new Set(checks.map(({ status }) => status))

  for (const { status, message } of checks) print(`${status.padEnd(STATUS_WIDTH)}  ${message}`)

  if (found.has(CHECK_STATUS.FAILED)) return EXIT.FAILED

  return found.has(CHECK_STATUS.WAITING) ? EXIT.WAITING : EXIT.OK
}

/** Everything that was checked, and what it means for sending. */
const examine = async (terminal: Terminal, account: Account): Promise<ExitCode> => {
  const exitCode = report(terminal, await account.doctor())

  terminal.print(`\n${VERDICT[exitCode](terminal)}`)

  return exitCode
}

const createMissing = async (
  terminal: Terminal,
  account: Account,
  { businessAccountId, template }: AccountConfig,
  missing: readonly string[]
): Promise<ExitCode> => {
  const { print, confirm } = terminal

  print('Meta will write the text: the code, a warning not to share it, and a copy button.')
  print(`To create in account ${businessAccountId}:`)

  for (const language of missing) print(`  ${template} (${language})`)

  const agreed = await confirm('Create them now?')

  if (!agreed) {
    print(`Nothing was created. ${NOBODY_ASKED}`)

    return EXIT.FAILED
  }

  const created: Check[] = []

  for (const language of missing) created.push(await account.create(language))

  const refused = created.some(({ status }) => status === CHECK_STATUS.FAILED)
  const causes = refused ? await account.health() : []

  return report(terminal, [...created, ...causes.filter(({ status }) => status !== CHECK_STATUS.OK)])
}

const setup = async (terminal: Terminal): Promise<ExitCode> => {
  const config = configOf(terminal)
  const account = new Account(config, terminal.fetch)
  const found = await account.translations()

  if (!found.ok) {
    terminal.print(`Could not read the templates: ${found.reason}`)

    return EXIT.FAILED
  }

  const missing = config.languages.filter(language => !found.byLanguage.has(language))
  const createExit = missing.length === 0 ? EXIT.OK : await createMissing(terminal, account, config, missing)

  return createExit === EXIT.FAILED ? createExit : examine(terminal, account)
}

const doctor = (terminal: Terminal): Promise<ExitCode> =>
  examine(terminal, new Account(configOf(terminal), terminal.fetch))

const sendCode = async (
  { print, fetch }: Terminal,
  config: AccountConfig,
  to: string,
  language: string
): Promise<ExitCode> => {
  const { phoneNumberId, accessToken, template } = config
  const code = generateCode()
  const result = await createSender({ phoneNumberId, accessToken, fetch }).send({ to, code, template, language })

  switch (result.status) {
    case DISPATCH_STATUS.ACCEPTED: {
      print(`Meta accepted it. ${code} should arrive within a minute.`)

      return EXIT.OK
    }

    case DISPATCH_STATUS.REJECTED: {
      print(`It was not sent (${result.code}).`)

      if (result.code === NOT_ON_LIST)
        print("Meta's test number needs yours on its list of recipients: add it on the app's WhatsApp setup page.")

      return EXIT.FAILED
    }

    case DISPATCH_STATUS.UNKNOWN: {
      print(`No clear answer from Meta (${result.code}).`)
      print(`${code} may still arrive; look at the phone before you try again.`)

      return EXIT.FAILED
    }
  }
}

/** One real message, to see that everything works before any code of yours does. */
const send = async (terminal: Terminal, [to = '', language]: readonly string[]): Promise<ExitCode> => {
  const { print, confirm } = terminal
  const config = configOf(terminal)
  const phone = parsePhone(to)

  if (phone === null)
    throw new Error(`Name your own number, with + and the country code: ${COMMAND.SEND} ${OWN_NUMBER}`)

  const chosen = languageOf(language ?? config.languages[0] ?? '')
  const agreed = await confirm(`Send one code to ${phone} with ${config.template} (${chosen})? Meta may charge for it.`)

  if (!agreed) {
    print(`Nothing was sent. ${NOBODY_ASKED}`)

    return EXIT.FAILED
  }

  return sendCode(terminal, config, phone, chosen)
}

const printSecret = ({ print }: Terminal): ExitCode => {
  print(newSecret())

  return EXIT.OK
}

const printHelp = ({ print }: Terminal): ExitCode => {
  print(HELP)

  return EXIT.OK
}

/** Loaded when asked for: no other command needs a database or a server. */
const demo = async (
  { print, untilStopped }: Terminal,
  [language = DEFAULT_LANGUAGE]: readonly string[]
): Promise<ExitCode> => {
  if (!isDemoLanguage(language)) throw new Error(`The demo speaks ${DEMO_LANGUAGES.join(' and ')}`)

  const { startDemo } = await import('../demo/server.ts')
  const running = await startDemo(language, DEMO_PORT)

  try {
    print(`Sign-in page  ${running.url}`)
    print(`Dashboard     ${running.panelUrl}`)
    print(`Password      ${running.phrase}`)
    print('Everything runs on this computer and nothing is sent. Stop with Ctrl+C.')
    await untilStopped()
  } finally {
    await running.close()
  }

  return EXIT.OK
}

const HELP_ENTRY: Entry = { run: printHelp, maxArguments: 0 }

const COMMANDS = new Map<string | undefined, Entry>([
  [COMMAND.DEMO, { run: demo, maxArguments: 1 }],
  [COMMAND.SECRET, { run: printSecret, maxArguments: 0 }],
  [COMMAND.SETUP, { run: setup, maxArguments: 0 }],
  [COMMAND.DOCTOR, { run: doctor, maxArguments: 0 }],
  [COMMAND.SEND, { run: send, maxArguments: 2 }],
  [COMMAND.HELP, HELP_ENTRY],
  [undefined, HELP_ENTRY]
])

/** Returns the process exit code. */
export const runCommand = async (
  command: string | undefined,
  args: readonly string[],
  terminal: Terminal
): Promise<ExitCode> => {
  const entry = COMMANDS.get(command)

  if (entry === undefined) throw new Error(`Unknown command: ${String(command)}. ${SEE_HELP}`)

  const unexpected = args.slice(entry.maxArguments)

  if (unexpected.length > 0) throw new Error(`Unexpected: ${unexpected.join(' ')}. ${SEE_HELP}`)

  const exitCode = await entry.run(terminal, args)

  return exitCode
}
