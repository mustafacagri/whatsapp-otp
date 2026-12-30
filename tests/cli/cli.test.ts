import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { VARIABLE } from '../../src/cli/account.ts'
import { ENV_FILE, EXIT, runCommand, type Terminal } from '../../src/cli/commands.ts'
import { templateBody } from '../../src/cli/template.ts'
import {
  BAD_QUALITY,
  COMPONENT,
  EDGE,
  MESSAGING_SCOPE,
  NOT_ON_LIST,
  SYSTEM_USER,
  TEMPLATE_STATUS,
  UNUSABLE_PHONE_STATUS
} from '../../src/meta/vocabulary.ts'
import { CODE_DIGITS, LIFETIME_MS } from '../../src/options/policy.ts'
import { COMMAND, HTTP_METHOD, HTTP_STATUS, SECRET_COMMAND } from '../../src/shared/constants.ts'
import { DAY_MS, SECOND_MS } from '../../src/shared/time.ts'
import { Keys } from '../../src/storage/keys.ts'
import {
  addressOf,
  APP_ID,
  BOTH_TRANSLATIONS,
  CONNECTED,
  env,
  NEW_ID,
  NEXT_CURSOR,
  NEXT_PAGE,
  template,
  terminal
} from '../helpers/cli-support.ts'
import { LANGUAGE, OTHER_LANGUAGE, PHONE, SECRET, TEMPLATE_NAME } from '../helpers/fixtures.ts'
import {
  accepted,
  bodyOf,
  META_ERROR,
  refused,
  temporaryDatabases,
  WEBHOOK,
  type SentBody
} from '../helpers/support.ts'

const BAD_TEMPLATE_NAME = 'Login Code'
const INCOMPLETE_LIST = 'incomplete list'
const NO_EXPIRY = 'did not say when the token expires'
const HELP_FLAG = '--help'
const MISSING_FILE = 'missing.env'
const TWO_WORDS = 'two words'
const UNKNOWN_STATE = 'is unknown'

/** What Meta uses when a template names none. */
const DEFAULT_TTL_SECONDS = 600
const ONE_TAP = 'ONE_TAP'
const EXPIRY_DOUBT = 'may deliver codes that have expired'
const OTHER_APP_ID = '56'
const SHORT_SECRET = 'short'

/** In seconds, as Meta writes it. */
const FUTURE_EXPIRY = Math.floor((Date.now() + DAY_MS) / SECOND_MS)
const PAST_EXPIRY = 1

const withEnv = (shell: Terminal, changes: Record<string, string>): Terminal => ({
  ...shell,
  env: { ...env, ...changes }
})

const notSubscribed = (app: string): string => `app ${app} is not subscribed`

describe('the setup command', () => {
  it('creates only missing translations, and only after a yes', async () => {
    const no = terminal(false)
    const yes = terminal(true)

    await expect(runCommand(COMMAND.SETUP, [], no.shell)).resolves.toBe(EXIT.FAILED)
    await expect(runCommand(COMMAND.SETUP, [], yes.shell)).resolves.toBe(EXIT.OK)
    expect(no.created).toEqual([])
    expect(yes.created).toEqual([OTHER_LANGUAGE])
    expect(yes.output()).not.toContain(env[VARIABLE.ACCESS_TOKEN])
  })

  it.each([
    ['a server error', () => new Response(null, { status: 502 })],
    ['a truncated answer', () => new Response('{"id":')],
    ['an empty answer', () => Response.json({})],
    ['an answer without a status', () => Response.error()]
  ])('does not claim to know what %s means', async (_name, create) => {
    const { shell, output } = terminal(true, { create })

    await expect(runCommand(COMMAND.SETUP, [], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain('may or may not have been created')
  })

  it('refuses a template name Meta would refuse, before it asks anything', async () => {
    const { shell, created } = terminal(true)
    const named = withEnv(shell, { [VARIABLE.TEMPLATE]: BAD_TEMPLATE_NAME })

    await expect(runCommand(COMMAND.SETUP, [], named)).rejects.toThrow(BAD_TEMPLATE_NAME)
    expect(created).toEqual([])
  })
})

describe('a translation that is created but not usable', () => {
  it.each([
    [TEMPLATE_STATUS.REJECTED, 'is rejected'],
    [null, UNKNOWN_STATE],
    [undefined, UNKNOWN_STATE]
  ])('is not reported as waiting with status %s', async (status, message) => {
    const { shell, output } = terminal(true, { create: () => Response.json({ id: NEW_ID, status }) })

    await expect(runCommand(COMMAND.SETUP, [], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain(`${TEMPLATE_NAME} (${OTHER_LANGUAGE}) ${message}`)
  })
})

describe('an incomplete list', () => {
  it.each([
    ['a next page without a cursor', { data: [], paging: { next: NEXT_PAGE } }],
    ['a cursor that never moves on', { data: [], paging: { next: NEXT_PAGE, cursors: { after: 'same' } } }],
    ['an unreadable next page', { data: [], paging: { next: true } }],
    ['unreadable paging', { data: [], paging: NEXT_PAGE }],
    ['an empty entry', { data: [null] }],
    ['a translation without a language', { data: [{ name: TEMPLATE_NAME }] }],
    ['a padded language', { data: [{ name: TEMPLATE_NAME, language: `${OTHER_LANGUAGE} ` }] }],
    ['an unreadable cursor', { data: [], paging: { cursors: { after: 123 } } }],
    ['unreadable cursors', { data: [], paging: { cursors: 123 } }]
  ])('with %s never makes a translation look missing', async (_name, page) => {
    const { shell, output } = terminal(true)
    const methods: (string | undefined)[] = []

    const broken: Terminal = {
      ...shell,
      fetch: (_input, init) => {
        methods.push(init?.method)

        return Promise.resolve(Response.json(page))
      }
    }

    await expect(runCommand(COMMAND.SETUP, [], broken)).resolves.toBe(EXIT.FAILED)
    expect(new Set(methods)).toEqual(new Set([HTTP_METHOD.GET]))
    expect(output()).toContain(INCOMPLETE_LIST)
  })

  it('is one that led back to a page it had shown, though it ends later', async () => {
    const { shell, output } = terminal(true)
    const again = { data: [], paging: { next: NEXT_PAGE, cursors: { after: NEXT_CURSOR } } }
    const pages = [again, again, { data: [] }]
    const circular: Terminal = { ...shell, fetch: () => Promise.resolve(Response.json(pages.shift())) }

    await expect(runCommand(COMMAND.SETUP, [], circular)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain(INCOMPLETE_LIST)
  })
})

describe('the doctor command', () => {
  it('finds the sender on a later page and names a missing translation', async () => {
    const { shell, output } = terminal(false)

    await expect(runCommand(COMMAND.DOCTOR, [], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain('quality green')
    expect(output()).toContain(`${TEMPLATE_NAME} (${OTHER_LANGUAGE}) does not exist`)
  })

  it('refuses a one-tap button', async () => {
    const { shell, output } = terminal(false, { templates: [template(LANGUAGE, ONE_TAP), template(OTHER_LANGUAGE)] })

    await expect(runCommand(COMMAND.DOCTOR, [], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain(ONE_TAP)
  })

  it.each([
    [{}, VARIABLE.ACCESS_TOKEN],
    [{ ...env, [VARIABLE.LANGUAGES]: ',' }, 'names no language'],
    [{ ...env, [VARIABLE.SECRET]: `${SECRET} ` }, `space: ${VARIABLE.SECRET}`],
    [{ ...env, [VARIABLE.BUSINESS_ACCOUNT_ID]: '..' }, `again: ${VARIABLE.BUSINESS_ACCOUNT_ID}`],
    [{ ...env, [VARIABLE.ACCESS_TOKEN]: TWO_WORDS }, `again: ${VARIABLE.ACCESS_TOKEN}`],
    [
      { ...env, [VARIABLE.APP_ID]: 'letters', [VARIABLE.APP_SECRET]: TWO_WORDS },
      `again: ${VARIABLE.APP_ID}, ${VARIABLE.APP_SECRET}`
    ]
  ])('explains an incomplete environment %#', async (environment, message) => {
    const { shell } = terminal(false)

    await expect(runCommand(COMMAND.DOCTOR, [], { ...shell, env: environment })).rejects.toThrow(message)
  })
})

describe('the subscription to the webhook', () => {
  it.each([
    ['its own app', { [VARIABLE.APP_ID]: APP_ID }, `app ${APP_ID} is subscribed`, EXIT.OK],
    ['another app', { [VARIABLE.APP_ID]: OTHER_APP_ID }, notSubscribed(OTHER_APP_ID), EXIT.FAILED],
    ['no named app', {}, /SKIPPED.*to check that it is yours/, EXIT.OK],
    ['any app among none', {}, /SKIPPED.*no webhook arrives/, EXIT.OK, []],
    ['its own app among none', { [VARIABLE.APP_ID]: APP_ID }, notSubscribed(APP_ID), EXIT.FAILED, []]
  ])('looks for %s', async (_name, app, message, exitCode, apps?: never[]) => {
    const { shell, output } = terminal(false, { templates: BOTH_TRANSLATIONS, ...(apps && { apps }) })

    await expect(runCommand(COMMAND.DOCTOR, [], withEnv(shell, app))).resolves.toBe(exitCode)
    expect(output()).toMatch(message)
  })

  it.each([
    [APP_ID, EXIT.FAILED],
    ['', EXIT.OK]
  ])('lets an unreadable subscription decide only when an app is named: "%s"', async (app, exitCode) => {
    const { shell } = terminal(false, { templates: BOTH_TRANSLATIONS })

    const unreadable: Terminal['fetch'] = (input, init) =>
      addressOf(input).includes(EDGE.SUBSCRIBED_APPS)
        ? Promise.resolve(new Response(null, { status: HTTP_STATUS.UNAVAILABLE }))
        : shell.fetch(input, init)

    await expect(
      runCommand(COMMAND.DOCTOR, [], { ...withEnv(shell, { [VARIABLE.APP_ID]: app }), fetch: unreadable })
    ).resolves.toBe(exitCode)
  })
})

describe('the state of the sender', () => {
  it.each([
    [CONNECTED, EXIT.OK],
    ['A_NEW_STATE', EXIT.OK],
    [null, EXIT.FAILED],
    [UNUSABLE_PHONE_STATUS.DISCONNECTED, EXIT.FAILED],
    [UNUSABLE_PHONE_STATUS.BANNED, EXIT.FAILED]
  ])('says whether a sender that is %s can send', async (senderStatus, exitCode) => {
    const { shell } = terminal(false, { templates: BOTH_TRANSLATIONS, senderStatus })

    await expect(runCommand(COMMAND.DOCTOR, [], shell)).resolves.toBe(exitCode)
  })
})

describe('a template whose messages outlive their code', () => {
  it('is not what setup creates', () => {
    expect(templateBody(TEMPLATE_NAME, LANGUAGE)).toMatchObject({
      message_send_ttl_seconds: LIFETIME_MS / SECOND_MS
    })
  })

  it.each([undefined, null, -1, 0, DEFAULT_TTL_SECONDS])('is pointed out with a validity of %s', async ttl => {
    const templates = [{ ...template(LANGUAGE), message_send_ttl_seconds: ttl }, template(OTHER_LANGUAGE)]
    const { shell, output } = terminal(false, { templates })

    await expect(runCommand(COMMAND.DOCTOR, [], shell)).resolves.toBe(EXIT.OK)
    expect(output()).toContain(EXPIRY_DOUBT)
  })
})

describe('a template with two doubts', () => {
  it('tells both', async () => {
    const unclear = { ...template(LANGUAGE), message_send_ttl_seconds: DEFAULT_TTL_SECONDS }
    const templates = [{ ...unclear, components: [{ type: COMPONENT.BUTTONS, buttons: [{}] }] }]
    const { shell, output } = terminal(false, { templates })

    await runCommand(COMMAND.DOCTOR, [], shell)
    expect(output()).toContain(`did not say what its button does; it ${EXPIRY_DOUBT}`)
  })
})

describe('the secret', () => {
  it.each(['', SHORT_SECRET])('%j fails the check, and is never printed', async secret => {
    const { shell, output } = terminal(false, { templates: BOTH_TRANSLATIONS })

    await expect(runCommand(COMMAND.DOCTOR, [], withEnv(shell, { [VARIABLE.SECRET]: secret }))).resolves.toBe(
      EXIT.FAILED
    )

    expect(output()).toContain(SECRET_COMMAND)

    if (secret !== '') expect(output()).not.toContain(secret)
  })
})

const sending = (answer: boolean, reply: () => Response) => {
  const { shell, output } = terminal(answer)
  const sent: Pick<SentBody, 'template' | 'to'>[] = []

  const own: Terminal = {
    ...shell,
    fetch: (_input, init) => {
      sent.push(bodyOf(init))

      return Promise.resolve(reply())
    }
  }

  return { shell: own, sent, output }
}

describe('the send command', () => {
  it('sends one real code, and only after a yes', async () => {
    const no = sending(false, () => accepted(NEW_ID))
    const yes = sending(true, () => accepted(NEW_ID))

    await expect(runCommand(COMMAND.SEND, [PHONE], no.shell)).resolves.toBe(EXIT.FAILED)
    expect(no.sent).toEqual([])
    await expect(runCommand(COMMAND.SEND, [PHONE, OTHER_LANGUAGE], yes.shell)).resolves.toBe(EXIT.OK)
    expect(yes.sent).toMatchObject([{ to: PHONE, template: { language: { code: OTHER_LANGUAGE } } }])
  })

  it('does not call a send without an answer refused', async () => {
    const { shell, output } = sending(true, () => refused(0, HTTP_STATUS.SERVER_ERROR))

    await expect(runCommand(COMMAND.SEND, [PHONE], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toMatch(new RegExp(String.raw`\d{${CODE_DIGITS}} may still arrive`))
  })

  it('shows why Meta refused', async () => {
    const { shell, output } = sending(true, () => refused(META_ERROR.PAYMENT))

    await expect(runCommand(COMMAND.SEND, [PHONE], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain(String(META_ERROR.PAYMENT))
  })

  it('says what the test number needs', async () => {
    const { shell, output } = sending(true, () => refused(Number(NOT_ON_LIST)))

    await expect(runCommand(COMMAND.SEND, [PHONE], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain('list of recipients')
  })
})

describe('a mistyped command', () => {
  it.each([
    ['docter', [], 'Unknown command: docter'],
    [COMMAND.DOCTOR, ['extra'], 'Unexpected: extra'],
    [COMMAND.SEND, ['0532'], 'your own number']
  ])('%s %j is explained', async (command, args, message) => {
    await expect(runCommand(command, args, terminal(true).shell)).rejects.toThrow(message)
  })
})

describe('the token', () => {
  const app = { [VARIABLE.APP_ID]: APP_ID, [VARIABLE.APP_SECRET]: WEBHOOK.appSecret }

  it.each([
    [{ is_valid: true, expires_at: 0, scopes: [MESSAGING_SCOPE] }, 'the token does not expire', EXIT.OK],
    [{ is_valid: true, expires_at: FUTURE_EXPIRY, scopes: [MESSAGING_SCOPE] }, 'use a system user token', EXIT.FAILED],
    [
      { is_valid: true, type: SYSTEM_USER, expires_at: FUTURE_EXPIRY, scopes: [MESSAGING_SCOPE] },
      'make a new one before',
      EXIT.OK
    ],
    [
      { is_valid: true, type: SYSTEM_USER, expires_at: PAST_EXPIRY, scopes: [MESSAGING_SCOPE] },
      'the token expired on',
      EXIT.FAILED
    ],
    [{ is_valid: true, scopes: [MESSAGING_SCOPE] }, NO_EXPIRY, EXIT.FAILED],
    [{ is_valid: true, expires_at: -1, scopes: [MESSAGING_SCOPE] }, NO_EXPIRY, EXIT.FAILED],
    [{ is_valid: true, expires_at: 1e300, scopes: [MESSAGING_SCOPE] }, NO_EXPIRY, EXIT.FAILED],
    [{ is_valid: true, expires_at: 0, scopes: [] }, `the token lacks ${MESSAGING_SCOPE}`, EXIT.FAILED],
    [{ is_valid: false }, 'the token is not valid', EXIT.FAILED]
  ])('%j is explained', async (data, message, exitCode) => {
    const { shell, output } = terminal(false, { templates: BOTH_TRANSLATIONS })

    const own: Terminal = {
      ...withEnv(shell, app),
      fetch: (input, init) =>
        addressOf(input).includes(EDGE.DEBUG_TOKEN)
          ? Promise.resolve(Response.json({ data }))
          : shell.fetch(input, init)
    }

    await expect(runCommand(COMMAND.DOCTOR, [], own)).resolves.toBe(exitCode)
    expect(output()).toContain(message)
  })
})

describe('a file with variables', () => {
  it('is named when something in it is still empty', async () => {
    const { shell } = terminal(true)
    const empty = { ...shell, env: {}, envFile: MISSING_FILE }

    await expect(runCommand(COMMAND.DOCTOR, [], empty)).rejects.toThrow(`Missing or empty in ${MISSING_FILE}`)
  })
})

describe('the program', () => {
  const temporaryFile = temporaryDatabases()
  const program = path.join(import.meta.dirname, '../../src/cli.ts')

  const runWith = (variables: Record<string, string>, ...args: string[]) =>
    promisify(execFile)(process.execPath, [program, ...args], { env: variables })

  const run = (...args: string[]) => runWith({}, ...args)

  it('prints a usable secret and its version', async () => {
    const secret = await run(COMMAND.SECRET)
    const version = await run('--version')

    expect(() => new Keys(secret.stdout.trim())).not.toThrow()
    expect(version.stdout).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('helps although a command is already given', async () => {
    const { stdout } = await run(COMMAND.SEND, PHONE, HELP_FLAG)

    expect(stdout).toContain(COMMAND.DOCTOR)
    await expect(run(HELP_FLAG, `--${ENV_FILE}`, MISSING_FILE)).resolves.toMatchObject({ stdout })
  })

  it('takes the variables of the file that was named, not what the shell holds', async () => {
    const file = temporaryFile()

    writeFileSync(file, `${VARIABLE.ACCESS_TOKEN}=`)

    await expect(
      runWith({ [VARIABLE.ACCESS_TOKEN]: SECRET }, COMMAND.DOCTOR, `--${ENV_FILE}`, file)
    ).rejects.toMatchObject({ stderr: expect.stringContaining(VARIABLE.ACCESS_TOKEN) as string })
  })

  it('fails with an explanation', async () => {
    await expect(run(COMMAND.DOCTOR, `--${ENV_FILE}`, MISSING_FILE)).rejects.toMatchObject({
      stderr: expect.stringMatching(
        new RegExp(`${MISSING_FILE} does not exist.*${VARIABLE.ACCESS_TOKEN}=`, 's')
      ) as string
    })

    await expect(run(COMMAND.DOCTOR)).rejects.toThrow(VARIABLE.ACCESS_TOKEN)
  })
})

describe('the verdict', () => {
  it('fails while the quality of the sender is low', async () => {
    const { shell, output } = terminal(false, { templates: BOTH_TRANSLATIONS, quality: BAD_QUALITY })

    await expect(runCommand(COMMAND.DOCTOR, [], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain('quality red')
  })

  it.each([
    [MISSING_FILE, MISSING_FILE],
    [TWO_WORDS, `"${TWO_WORDS}"`]
  ])('names the next command as it can be typed, for %s', async (envFile, typed) => {
    const { shell, output } = terminal(true, { templates: BOTH_TRANSLATIONS })

    await runCommand(COMMAND.DOCTOR, [], { ...shell, envFile })
    expect(output().endsWith(`npx whatsapp-otp-kit send YOUR_NUMBER --env ${typed}`)).toBe(true)
  })

  it('tells a review that is still going on from a failure', async () => {
    const waiting = terminal(true, {
      templates: [template(LANGUAGE), { ...template(OTHER_LANGUAGE), status: TEMPLATE_STATUS.PENDING }]
    })

    await expect(runCommand(COMMAND.DOCTOR, [], waiting.shell)).resolves.toBe(EXIT.WAITING)
    expect(waiting.output()).toContain('Not ready yet')
  })
})
