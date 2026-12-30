import { FAILURE, UNDELIVERABLE } from '../meta/vocabulary.ts'
import type { Erased } from '../types.ts'
import type { Database, Params } from './database.ts'
import { COLUMN } from './schema.ts'

/** When the last message was sent of which a typed code proves that it arrived. */
const PROVEN_AT = '(SELECT proven_at FROM config)'

/**
 * Sends that Meta refused, by the time of its answer, and those it did not answer, by the time they left. Left out are
 * messages a webhook told of, and numbers that are not on WhatsApp, which say nothing about sending. An answer that
 * names a message we already have is none, and neither is one after which the code was typed.
 */
const FAILED_SENDS = `
  SELECT id, iif(refusal IS NULL, reserved, settled_at) AS at, coalesce(refusal, doubt, '${FAILURE.UNREADABLE}') AS code,
    refusal IS NOT NULL AS for_sure
  FROM dispatch
  WHERE settled_at IS NOT NULL AND wamid_mac IS NULL AND proven = 0 AND refusal IS NOT '${UNDELIVERABLE}'`

/** When Meta last took a message, also one that is forgotten. */
export const LAST_ACCEPTED = `(
  SELECT max(at) FROM (
    SELECT deleted_accepted_at AS at FROM config
    UNION ALL SELECT max(accepted) FROM dispatch WHERE accepted IS NOT NULL))`

/** When sending last worked for certain. */
export const LAST_WORKED = `(
  SELECT max(at) FROM (
    SELECT deleted_worked_at AS at FROM config
    UNION ALL SELECT max(worked_at) FROM dispatch WHERE worked_at IS NOT NULL
    UNION ALL SELECT ${PROVEN_AT}))`

/** The source of a problem that no message of ours told. */
export const NO_MESSAGE = ''

/** A source keeps only its newest sighting of a problem. */
export const KEEP_NEWEST = `
  ON CONFLICT (dedup_key, source) DO UPDATE SET seen = excluded.seen, details = excluded.details
  WHERE excluded.seen >= seen`

type Forgotten = Pick<Erased, 'dispatches' | 'receipts'>

/** The last failed send, of all or of these, forgotten ones included, unless a typed code proves a later message. */
export const lastFailedSend = (sends?: string): string => `
  SELECT at, code, for_sure FROM (
    SELECT failed_at AS at, failed_code AS code, failed_for_sure AS for_sure FROM config
    UNION ALL SELECT at, code, for_sure FROM (${FAILED_SENDS})${sends === undefined ? '' : ` WHERE id IN (${sends})`})
  WHERE at >= coalesce(${PROVEN_AT}, 0)
  ORDER BY at DESC, code, for_sure DESC
  LIMIT 1`

/** Keeps in `config` the newest time that sends which are about to be deleted hold. */
const keepLatestTime = (kept: string, column: string, sends: string): string => `
  UPDATE config SET ${kept} = (
    SELECT max(at) FROM (
      SELECT ${kept} AS at
      UNION ALL SELECT ${column} FROM dispatch WHERE id IN (${sends})))`

/**
 * Deletes the sends with these ids and all that was received about them. What they told about sending as a whole stays,
 * without them: when Meta last took a message, the last failure, and the problems.
 */
export const forgetting = (sends: string): ((db: Database, params: Params) => Forgotten) => {
  const messages = `SELECT wamid_mac FROM dispatch WHERE wamid_mac IS NOT NULL AND id IN (${sends})`
  const isFromThem = `source IN (SELECT hex(wamid_mac) FROM (${messages}))`

  const keepWhatTheyTold = [
    keepLatestTime(COLUMN.DELETED_ACCEPTED_AT, COLUMN.ACCEPTED, sends),
    keepLatestTime(COLUMN.DELETED_WORKED_AT, COLUMN.WORKED_AT, sends),
    `UPDATE config SET (failed_at, failed_code, failed_for_sure) = (${lastFailedSend(sends)})`,
    `INSERT INTO sighting (dedup_key, source, seen, details)
      SELECT dedup_key, '${NO_MESSAGE}', max(seen), details FROM sighting
      WHERE ${isFromThem}
      GROUP BY dedup_key ${KEEP_NEWEST}`,
    `DELETE FROM sighting WHERE ${isFromThem}`
  ]

  return (db, params) => {
    for (const sql of keepWhatTheyTold) db.run(sql, params)

    const receipts = db.run(`DELETE FROM receipt WHERE wamid_mac IN (${messages})`, params)
    const dispatches = db.run(`DELETE FROM dispatch WHERE id IN (${sends})`, params)

    return { dispatches, receipts }
  }
}
