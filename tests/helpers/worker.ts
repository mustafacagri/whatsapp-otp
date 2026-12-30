// Runs in its own process. `flood`: many sends against one shared daily ceiling. `crash`: dies while Meta is asked. `open`: only
// opens the database.
import { createWhatsAppOtp, StorageBusyError } from '../../src/index.ts'
import {
  ACCOUNT_OPTIONS,
  ANYBODY,
  KILL_SIGNAL,
  messageId,
  MODE,
  phoneAt,
  REQUEST,
  SECRET,
  SHARED_LIMIT
} from './fixtures.ts'

const [mode, database = '', prefix = '', at = ''] = process.argv.slice(2)
let sent = 0

// One moment for every process, so that no run meets the end of a day and its new limit. An instance keeps the clock it finds.
if (at !== '') Date.now = () => Number(at)

const otp = createWhatsAppOtp({
  ...ACCOUNT_OPTIONS,
  secret: SECRET,
  dailySendLimit: SHARED_LIMIT,
  database
})

globalThis.fetch = () => {
  if (mode === MODE.CRASH) process.kill(process.pid, KILL_SIGNAL)

  sent += 1

  return Promise.resolve(Response.json({ messages: [{ id: messageId(`${prefix}.${sent}`) }] }))
}

if (mode === MODE.OPEN) await otp.ready()

if (mode === MODE.CRASH) await otp.start(REQUEST)

/** Every process keeps asking while another holds the database. */
const startEventually = async (to: string): Promise<void> => {
  try {
    await otp.start({ ...ANYBODY, to })
  } catch (error) {
    if (!(error instanceof StorageBusyError)) throw error

    await startEventually(to)
  }
}

if (mode === MODE.FLOOD)
  for (let index = 0; index < SHARED_LIMIT; index += 1) await startEventually(phoneAt(index, `${prefix}0`))

await otp.close()

console.log(sent)
