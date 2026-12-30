import { PROBLEM_CODES } from '../meta/vocabulary.ts'
import type { Context, Settings } from '../options/settings.ts'
import { KEY_SEPARATOR, LOG_PREFIX, PROBLEM_TYPE } from '../shared/constants.ts'
import { HOUR_MS } from '../shared/time.ts'
import { numberOrNullIn, textIn } from '../storage/database.ts'
import { KEEP_NEWEST, LAST_WORKED, NO_MESSAGE } from '../storage/history.ts'
import { COLUMN } from '../storage/schema.ts'
import type { DailyLimitProblem, Problem, ProviderProblem, Template } from '../types.ts'

/** How many problems are listed that are over. */
const MAX_OVER = 20
const PROBLEM_NAMES = Object.keys(PROBLEM_CODES) as (keyof typeof PROBLEM_CODES)[]

const TYPE_BY_CODE = new Map<string, ProviderProblem['type']>(
  PROBLEM_NAMES.flatMap(name => PROBLEM_CODES[name].map(code => [code, PROBLEM_TYPE[name]] as const))
)

const ABOUT_TEMPLATE: ReadonlySet<string> = new Set([
  PROBLEM_TYPE.TEMPLATE_MISSING,
  PROBLEM_TYPE.TEMPLATE_PAUSED,
  PROBLEM_TYPE.TEMPLATE_DISABLED
])

const SELECT_NOTIFIED = 'SELECT notified_at FROM problem WHERE dedup_key = $key'

const STORE_NOTIFIED = `
  INSERT INTO problem (dedup_key, notified_at) VALUES ($key, $at)
  ON CONFLICT (dedup_key) DO UPDATE SET notified_at = $at`

const STORE_SIGHTING = `
  INSERT INTO sighting (dedup_key, source, seen, details) VALUES ($key, coalesce(hex($wamid), '${NO_MESSAGE}'), $at, $details)
  ${KEEP_NEWEST}`

const TAKE_BACK = 'DELETE FROM sighting WHERE source = hex($wamid)'

/** The limit of a day ends with it, while anything else lasts until sending works again. */
const IS_DAILY = `dedup_key LIKE '${PROBLEM_TYPE.DAILY_LIMIT}%'`

/** What is old, unless it may still hold. */
export const DELETE_SIGHTINGS = `DELETE FROM sighting WHERE seen < $before AND (${IS_DAILY} OR seen < ${LAST_WORKED})`
const MAY_HOLD = `NOT ${IS_DAILY} AND seen >= coalesce(${LAST_WORKED}, 0)`

/** All that may still hold, and the newest of the others. SQLite takes `details` from the row that has the maximum. */
const SELECT_RECENT = `
  WITH latest AS (
    SELECT dedup_key, details, max(seen) AS seen FROM sighting
    WHERE seen >= $since OR ${MAY_HOLD}
    GROUP BY dedup_key),
  ranked AS (
    SELECT details, seen, ${MAY_HOLD} AS may_hold,
      row_number() OVER (PARTITION BY ${MAY_HOLD} ORDER BY seen DESC) AS place
    FROM latest)
  SELECT details FROM ranked
  WHERE may_hold OR place <= ${MAX_OVER}
  ORDER BY seen DESC`

/** The problem behind one of Meta's error codes, if somebody has to act on it. */
export const problemTypeOf = (errorCode: string): ProviderProblem['type'] | undefined => TYPE_BY_CODE.get(errorCode)

export const problemOfCode = (errorCode: string, template: Template, at: number): ProviderProblem | null => {
  const type = problemTypeOf(errorCode)

  if (type === undefined) return null

  if (!ABOUT_TEMPLATE.has(type)) return { type, at, errorCode }

  return { type, at, errorCode, template: template.name, language: template.language }
}

/** The one problem that is ours and not Meta's. */
export const isDailyLimit = (problem: Problem): problem is DailyLimitProblem =>
  problem.type === PROBLEM_TYPE.DAILY_LIMIT

const keyOf = (problem: Problem): string => {
  const parts = isDailyLimit(problem)
    ? [problem.type, problem.threshold, problem.resetsAt]
    : [problem.type, problem.template, problem.language]

  return parts.join(KEY_SEPARATOR)
}

/** The daily limit speaks once per threshold and day; its key holds both. Anything else repeats hourly. */
const isDue = (problem: Problem, notifiedAt: number | null, now: number): boolean =>
  notifiedAt === null || (!isDailyLimit(problem) && now - notifiedAt >= HOUR_MS)

/** Stores the problem, inside the caller's transaction, and says whether somebody should hear about it now. */
const recordProblem = ({ db, now }: Context, problem: Problem, wamid: Uint8Array | null): boolean => {
  const key = keyOf(problem)
  const notifiedAt = numberOrNullIn(db.get(SELECT_NOTIFIED, { key }), COLUMN.NOTIFIED_AT)

  // By the clock: news of an old failure must not make somebody hear twice within the hour.
  const heardAt = now()
  const due = isDue(problem, notifiedAt, heardAt)

  db.run(STORE_SIGHTING, { key, wamid, at: problem.at, details: JSON.stringify(problem) })

  if (due) db.run(STORE_NOTIFIED, { key, at: heardAt })

  return due
}

/**
 * Stores the problem, if there is one, and returns what somebody should hear about now. `wamid` is the message whose
 * delivery failed because of it.
 */
export const problemsToTell = (
  context: Context,
  problem: Problem | null,
  wamid: Uint8Array | null = null
): Problem[] => (problem !== null && recordProblem(context, problem, wamid) ? [problem] : [])

/** The message arrived after all, so its failure tells of no problem. */
export const takeBackProblems = ({ db }: Context, wamid: Uint8Array): void => {
  db.run(TAKE_BACK, { wamid })
}

const logProblem = (problem: Problem): void => console.warn(LOG_PREFIX, JSON.stringify(problem))

const tell = async (problem: Problem, onProblem: NonNullable<Settings['onProblem']>): Promise<void> => {
  try {
    await onProblem(problem)
  } catch (error) {
    console.warn(LOG_PREFIX, 'onProblem failed for', problem.type, error)
  }
}

/** Tells the application after the transaction, once and without waiting for it. A failing callback harms nothing. */
export const announce = ({ settings }: Context, problems: readonly Problem[]): void => {
  const { onProblem = logProblem } = settings

  for (const problem of problems) void tell(problem, onProblem)
}

/** Those seen since then, and older ones that may still hold because nothing has worked after them. */
export const recentProblems = ({ db }: Context, since: number): Problem[] =>
  db.all(SELECT_RECENT, { since }).map(row => JSON.parse(textIn(row, COLUMN.DETAILS)) as Problem)
