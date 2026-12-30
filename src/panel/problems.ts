import { isDailyLimit, problemTypeOf } from '../codes/problems.ts'
import { dailyLimitProblem, thresholdOf } from '../codes/quota.ts'
import { DISPATCH_STATUS, LIMIT_THRESHOLD } from '../shared/constants.ts'
import { DAY_MS } from '../shared/time.ts'
import type { Health, Problem, SendFailure } from '../types.ts'
import { MARK, type Mark } from './layout/html.ts'
import type { View } from './view.ts'

const isWarning = (problem: Problem): boolean => isDailyLimit(problem) && problem.threshold === LIMIT_THRESHOLD.WARNING

/** Whether sending has not worked since. In the same millisecond, the worse is believed. */
const isUnanswered = ({ lastWorkedAt }: Health, at: number): boolean => at >= (lastWorkedAt ?? 0)

/** Whether the last thing Meta said about a send was this no. */
export const isLastWord = (health: Health, problem: Problem): boolean =>
  !isDailyLimit(problem) && isUnanswered(health, problem.at)

/** The last code, when it did not go out. */
export const openFailure = ({ sendsCodes }: View, health: Health): SendFailure | null => {
  const { lastFailure } = health

  return sendsCodes && lastFailure !== null && isUnanswered(health, lastFailure.at) ? lastFailure : null
}

/** Whether it still counts: a used-up day while it is used up, anything else for 24 hours and until a code goes out. */
const isCurrent = ({ now, sendsCodes }: View, health: Health, problem: Problem): boolean => {
  // All of them are about sending. What is left from before a site stopped doing that is over.
  if (!sendsCodes) return false

  if (!isDailyLimit(problem)) return now - problem.at <= DAY_MS || isLastWord(health, problem)

  return problem.resetsAt === health.today.resetsAt && problem.threshold <= (thresholdOf(health.today) ?? 0)
}

/** What is over does not alarm, and a warning is not yet a failure. */
export const problemMark = (view: View, health: Health, problem: Problem): Mark => {
  if (!isCurrent(view, health, problem)) return MARK.OVER

  return isWarning(problem) ? MARK.WARNING : MARK.BAD
}

export const problemText = ({ t, percent }: View, problem: Problem): string => {
  if (!isDailyLimit(problem)) return t(`problem.${problem.type}`)

  return isWarning(problem)
    ? t('limit.warning', { percent: percent(problem.threshold, LIMIT_THRESHOLD.REACHED) })
    : t('limit.reached')
}

export const currentProblems = (view: View, health: Health): Problem[] => {
  const allowance = dailyLimitProblem(health.today, view.now)
  const others = health.recentProblems.filter(problem => !isDailyLimit(problem) && isCurrent(view, health, problem))

  return allowance === null ? others : [allowance, ...others]
}

/** What became of the last code, for a title. */
export const failureTitle = ({ t }: View, { status }: SendFailure): string =>
  status === DISPATCH_STATUS.REJECTED ? t('check.sending.failed') : t('check.sending.unconfirmed')

/** The last code that did not go out, unless a problem that is shown already says why. */
export const unexplainedFailure = (view: View, health: Health): SendFailure | null => {
  const failure = openFailure(view, health)

  if (failure === null) return null

  const type = problemTypeOf(failure.errorCode)
  const isExplained = health.recentProblems.some(problem => problem.type === type && isLastWord(health, problem))

  return isExplained ? null : failure
}

/** The worst of what holds now. */
export const overallMark = (view: View, health: Health): Mark => {
  const current = currentProblems(view, health)

  if (health.sendingPaused || health.webhookSilent || !current.every(isWarning)) return MARK.BAD

  return current.length > 0 || openFailure(view, health) !== null ? MARK.WARNING : MARK.GOOD
}
