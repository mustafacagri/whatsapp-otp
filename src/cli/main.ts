import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { parseArgs, parseEnv } from 'node:util'
import { COMMAND, ENCODING } from '../shared/constants.ts'
import { ENV_FILE, EXIT, runCommand, STARTER_FILE, VERSION, YES } from './commands.ts'

/** Ctrl+C. */
const STOP = 'SIGINT'
const AGREEMENT = /^y(?:es)?$/i

/** Beside `dist` in the package, and beside `src` in the repository. */
const MANIFEST = new URL('../../package.json', import.meta.url)

const ownVersion = (): string => {
  const { version } = JSON.parse(readFileSync(MANIFEST, ENCODING.UTF8)) as { version: string }

  return version
}

/** What Node says about a missing file does not help somebody who has yet to write it. */
const variablesIn = (file: string): NodeJS.Dict<string> => {
  if (!existsSync(file))
    throw new Error(`${file} does not exist. Create it with these lines, then fill them in:\n\n${STARTER_FILE}`)

  return parseEnv(readFileSync(file, ENCODING.UTF8))
}

const confirm = async (question: string): Promise<boolean> => {
  if (!process.stdin.isTTY) return false

  const terminal = createInterface({ input: process.stdin, output: process.stdout })

  try {
    const answer = await terminal.question(`${question} [y/N] `)

    return AGREEMENT.test(answer.trim())
  } finally {
    terminal.close()
  }
}

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      [ENV_FILE]: { type: 'string' },
      [COMMAND.HELP]: { type: 'boolean', short: 'h' },
      [VERSION]: { type: 'boolean', short: 'v' },
      [YES]: { type: 'boolean', short: 'y' }
    }
  })

  const [command, ...rest] = values[COMMAND.HELP] ? [COMMAND.HELP] : positionals
  const envFile = values[ENV_FILE]

  if (values[VERSION]) console.log(ownVersion())
  else {
    // The file that was named wins over what the shell happens to hold, which may belong to another account.
    const named = envFile === undefined || command === COMMAND.HELP ? {} : variablesIn(envFile)

    process.exitCode = await runCommand(command, rest, {
      env: { ...process.env, ...named },
      envFile,
      fetch,
      print: line => console.log(line),
      confirm: values[YES] ? () => Promise.resolve(true) : confirm,
      untilStopped: () => once(process, STOP)
    })
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = EXIT.FAILED
}
