import timers from 'node:timers/promises'
import { DELETE_SIGHTINGS } from '../codes/problems.ts'
import { IN_FLIGHT_MS, LIFETIME_MS, UNMATCHED_MS } from '../options/policy.ts'
import { frozenAt, type Context } from '../options/settings.ts'
import { historyStart } from '../reports/period.ts'
import { TABLE } from '../shared/constants.ts'
import { utcDay } from '../shared/time.ts'
import { forgetting } from '../storage/history.ts'
import { COLUMN } from '../storage/schema.ts'

const BATCH = 500
const ALWAYS = 'TRUE'
const MAX_ROUNDS = 20

/** Several statements ask for the same rows, so the order leaves nothing open. */
const OLD_VERIFICATIONS = `
  SELECT row_id FROM verification
  WHERE created < $before
  ORDER BY created, row_id
  LIMIT ${BATCH}`

const FORGET_OLD = forgetting(`SELECT id FROM dispatch WHERE vid IN (${OLD_VERIFICATIONS})`)
const FORGET_ERASED = forgetting('SELECT id FROM dispatch WHERE vid IS NULL AND reserved < $before')
const DELETE_HISTORY = `DELETE FROM verification WHERE row_id IN (${OLD_VERIFICATIONS})`
const DELETE_USAGE = 'DELETE FROM daily_usage WHERE utc_day < $day'
const DELETE_PREVENTED = 'DELETE FROM prevented WHERE minute < $before'
const DELETE_PROBLEMS = 'DELETE FROM problem WHERE notified_at < $before'

const forgetPhones = (table: string): string => `
  UPDATE ${table} SET phone_box = NULL WHERE row_id IN (
    SELECT row_id FROM ${table}
    WHERE phone_box IS NOT NULL AND expires <= $now
    LIMIT ${BATCH})`

const deleteOldest = (table: string, time: string, condition = ALWAYS): string => `
  DELETE FROM ${table} WHERE rowid IN (
    SELECT rowid FROM ${table}
    WHERE ${condition} AND ${time} < $before
    ORDER BY ${time}
    LIMIT ${BATCH})`

const FORGET_PHONES = forgetPhones(TABLE.VERIFICATION)
const FORGET_INBOUND_PHONES = forgetPhones(TABLE.INBOUND)
const DELETE_INBOUND = deleteOldest(TABLE.INBOUND, COLUMN.CREATED)
const DELETE_UNMATCHED_RECEIPTS = deleteOldest(TABLE.RECEIPT, COLUMN.RECEIVED, 'matched = 0')
const DELETE_UNMATCHED_REPORTS = deleteOldest(TABLE.REPORT, COLUMN.RECEIVED)

/** One step under the write lock; whether another is needed. */
const removeBatch = (context: Context): boolean => {
  const { db } = context
  const now = context.now()
  const historyCutoff = historyStart(frozenAt(context, now))
  const unmatchedCutoff = now - UNMATCHED_MS
  const forgotten = Math.max(db.run(FORGET_PHONES, { now }), db.run(FORGET_INBOUND_PHONES, { now }))

  // A code from just before the first kept day may have been sent again on that day, and both go together.
  const codeCutoff = historyCutoff - LIFETIME_MS

  FORGET_OLD(db, { before: codeCutoff })

  const deleted = Math.max(
    db.run(DELETE_HISTORY, { before: codeCutoff }),
    db.run(DELETE_INBOUND, { before: codeCutoff }),
    db.run(DELETE_UNMATCHED_RECEIPTS, { before: unmatchedCutoff }),
    db.run(DELETE_UNMATCHED_REPORTS, { before: unmatchedCutoff })
  )

  FORGET_ERASED(db, { before: now - IN_FLIGHT_MS })
  db.run(DELETE_USAGE, { day: utcDay(historyCutoff) })
  db.run(DELETE_PREVENTED, { before: historyCutoff })
  db.run(DELETE_PROBLEMS, { before: historyCutoff })
  db.run(DELETE_SIGHTINGS, { before: historyCutoff })

  return Math.max(forgotten, deleted) === BATCH
}

/** Forgets numbers of ended verifications and history past its age, in small steps that let other work in between. */
export const cleanUp = async (context: Context): Promise<void> => {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const more = await context.db.write(() => removeBatch(context))

    if (!more) break

    await timers.setImmediate()
  }

  context.db.emptyLog()
}
