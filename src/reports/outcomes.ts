import { DELIVERED, DELIVERY_FAILED } from '../codes/received.ts'
import type { Context } from '../options/settings.ts'
import { DISPATCH_STATUS, RECEIPT_STATUS, RESULT, VERIFICATION_STATE } from '../shared/constants.ts'
import type { Range } from '../shared/time.ts'
import { numberIn, textIn, textOrNullIn } from '../storage/database.ts'
import { COLUMN } from '../storage/schema.ts'
import type { Outcome } from '../types.ts'
import { STARTED_IN_RANGE, STATE } from './state.ts'

const IS_OPEN = `v.state = '${VERIFICATION_STATE.PENDING}'`

const anyMessage = (condition: string): string =>
  `EXISTS (SELECT 1 FROM dispatch d WHERE d.vid = v.row_id AND ${condition})`

const latest = (what: string, source: string, condition: string): string =>
  `(SELECT ${what} FROM ${source} WHERE d.vid = v.row_id AND ${condition} ORDER BY d.reserved DESC, d.id DESC LIMIT 1)`

const LAST_REFUSAL = latest('d.refusal', 'dispatch d', 'd.refusal IS NOT NULL')

const LAST_ERROR = latest(
  'r.error',
  'dispatch d JOIN receipt r ON r.wamid_mac = d.wamid_mac',
  `r.status = '${RECEIPT_STATUS.FAILED}' AND r.error IS NOT NULL`
)

const HAS_ACCEPTED = anyMessage('d.wamid_mac IS NOT NULL')
const HAS_ARRIVED = anyMessage(DELIVERED)

/** Every verification has exactly one result, so the results add up to the verifications. */
const COUNT_OUTCOMES = `
  WITH started AS (
    SELECT v.row_id, ${STATE} AS state FROM verification v WHERE ${STARTED_IN_RANGE}
  ), judged AS (
    SELECT v.row_id, v.state, CASE
      WHEN v.state = '${VERIFICATION_STATE.VERIFIED}' THEN '${RESULT.VERIFIED}'
      WHEN ${HAS_ARRIVED} THEN iif(${IS_OPEN}, '${RESULT.WAITING}', '${RESULT.UNUSED}')
      WHEN ${anyMessage(`d.wamid_mac IS NOT NULL AND NOT ${DELIVERY_FAILED}`)}
        THEN iif(${IS_OPEN}, '${RESULT.WAITING}', '${RESULT.SILENT}')
      WHEN ${anyMessage('d.wamid_mac IS NULL AND d.refusal IS NULL')} THEN '${RESULT.UNANSWERED}'
      WHEN ${HAS_ACCEPTED} THEN '${RESULT.UNDELIVERED}'
      ELSE '${RESULT.REFUSED}' END AS result
    FROM started v)
  SELECT v.result, CASE v.result
      WHEN '${RESULT.VERIFIED}' THEN iif(${HAS_ARRIVED}, '${RECEIPT_STATUS.DELIVERED}', NULL)
      WHEN '${RESULT.UNUSED}' THEN v.state
      WHEN '${RESULT.WAITING}' THEN iif(${HAS_ARRIVED}, '${RECEIPT_STATUS.DELIVERED}', '${DISPATCH_STATUS.ACCEPTED}')
      WHEN '${RESULT.UNANSWERED}'
        THEN iif(${HAS_ACCEPTED}, '${DISPATCH_STATUS.ACCEPTED}', NULL)
      WHEN '${RESULT.UNDELIVERED}' THEN ${LAST_ERROR}
      WHEN '${RESULT.REFUSED}' THEN ${LAST_REFUSAL} END AS reason,
    count(*) AS times
  FROM judged v
  GROUP BY 1, 2 ORDER BY times DESC, 1, 2`

export const outcomesIn = ({ db }: Context, { from, to }: Range, now: number): Outcome[] =>
  db.all(COUNT_OUTCOMES, { from, to, now }).map(row => ({
    result: textIn(row, COLUMN.RESULT) as Outcome['result'],
    reason: textOrNullIn(row, COLUMN.REASON),
    times: numberIn(row, COLUMN.TIMES)
  }))
