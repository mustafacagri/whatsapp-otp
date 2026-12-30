import type { Context } from '../options/settings.ts'
import { PREVENTED_REASONS } from '../shared/constants.ts'
import { floorTo, MINUTE_MS, type Range } from '../shared/time.ts'
import { timesByName } from '../storage/database.ts'
import { COLUMN } from '../storage/schema.ts'
import type { PreventedReason, Stats } from '../types.ts'

const COUNT_ONE = `
  INSERT INTO prevented (minute, reason, times) VALUES ($minute, $reason, 1)
  ON CONFLICT (minute, reason) DO UPDATE SET times = times + 1`

const SUM_BY_REASON = `
  SELECT reason, sum(times) AS times FROM prevented
  WHERE minute >= $from AND minute < $to
  GROUP BY reason`

/** Counts a request that got no message. Only the minute and the reason are kept; a day can start at half past an hour. */
export const countPrevented = ({ db }: Context, reason: PreventedReason, now: number): void => {
  db.run(COUNT_ONE, { minute: floorTo(now, MINUTE_MS), reason })
}

export const preventedIn = ({ db }: Context, { from, to }: Range): Stats['prevented'] =>
  timesByName(PREVENTED_REASONS, db.all(SUM_BY_REASON, { from, to }), COLUMN.REASON)
