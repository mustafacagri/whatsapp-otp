import { MAX_MISSES } from '../options/policy.ts'
import { VERIFICATION_STATE } from '../shared/constants.ts'

/** The state of a verification `v` at `$now`, as SQL. The order decides between overlapping facts. */
export const STATE = `CASE
  WHEN v.verified_at IS NOT NULL THEN '${VERIFICATION_STATE.VERIFIED}'
  WHEN v.reported_at IS NOT NULL THEN '${VERIFICATION_STATE.REPORTED}'
  WHEN v.cancelled_at IS NOT NULL THEN '${VERIFICATION_STATE.CANCELLED}'
  WHEN v.misses >= ${MAX_MISSES} THEN '${VERIFICATION_STATE.EXHAUSTED}'
  WHEN v.expires <= $now OR v.phone_box IS NULL THEN '${VERIFICATION_STATE.EXPIRED}'
  ELSE '${VERIFICATION_STATE.PENDING}' END`

/** Whether a verification `v` started between `$from` and `$to`, as SQL. */
export const STARTED_IN_RANGE = 'v.created >= $from AND v.created < $to'
