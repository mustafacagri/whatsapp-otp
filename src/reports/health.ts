import { lastFailure } from '../codes/deliveries.ts'
import { recentProblems } from '../codes/problems.ts'
import { todayIn } from '../codes/quota.ts'
import type { Context, CurrentContext } from '../options/settings.ts'
import { DAY_MS, MINUTE_MS } from '../shared/time.ts'
import { numberOrNullIn } from '../storage/database.ts'
import { LAST_ACCEPTED, LAST_WORKED } from '../storage/history.ts'
import { COLUMN } from '../storage/schema.ts'
import type { Health } from '../types.ts'

/** How long the health report looks back. */
export const PROBLEM_DAYS = 7
const PROBLEMS_SINCE_MS = PROBLEM_DAYS * DAY_MS
const NOTICE_AFTER_MINUTES = 10
const NOTICE_AFTER_MS = NOTICE_AFTER_MINUTES * MINUTE_MS

/** A message accepted since the last webhook, and still without a word. */
const SELECT_WITHOUT_NEWS = `
  SELECT 1 FROM dispatch d
  WHERE d.accepted >= $after AND d.accepted <= $before
    AND NOT EXISTS (SELECT 1 FROM receipt r WHERE r.wamid_mac = d.wamid_mac)
    AND d.reported_at IS NULL
  LIMIT 1`

const SELECT_TIMES = `
  SELECT ${LAST_ACCEPTED} AS last_accepted_at, ${LAST_WORKED} AS last_worked_at, last_webhook_at
  FROM config`

/** Whether Meta owes us news: it reports on a message within seconds, so ten minutes mean that no webhook arrives. */
const isSilent = ({ db, now }: Context, lastWebhookAt: number | null): boolean =>
  db.get(SELECT_WITHOUT_NEWS, { after: lastWebhookAt ?? 0, before: now() - NOTICE_AFTER_MS }) !== undefined

export const health = (context: CurrentContext): Health =>
  context.db.read(() => {
    const row = context.db.get(SELECT_TIMES)
    const lastWebhookAt = numberOrNullIn(row, COLUMN.LAST_WEBHOOK_AT)
    const webhookConfigured = context.settings.webhook !== undefined

    return {
      sendingPaused: context.settings.isPaused,
      lastAcceptedAt: numberOrNullIn(row, COLUMN.LAST_ACCEPTED_AT),
      lastWorkedAt: numberOrNullIn(row, COLUMN.LAST_WORKED_AT),
      lastWebhookAt,
      webhookConfigured,
      webhookSilent: webhookConfigured && !context.isTesting && isSilent(context, lastWebhookAt),
      recentProblems: recentProblems(context, context.now() - PROBLEMS_SINCE_MS),
      lastFailure: lastFailure(context),
      today: todayIn(context, context.now())
    }
  })
