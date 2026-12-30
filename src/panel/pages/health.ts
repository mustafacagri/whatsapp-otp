import { isDailyLimit } from '../../codes/problems.ts'
import { dailyLimitProblem, leftOf } from '../../codes/quota.ts'
import { PROBLEM_DAYS } from '../../reports/health.ts'
import { KEY_SEPARATOR, type ValueOf } from '../../shared/constants.ts'
import type { Health, Problem, SendFailure } from '../../types.ts'
import { badge, html, MARK, type Html, type Mark } from '../layout/html.ts'
import { reasonOf } from '../layout/marks.ts'
import { card, emptyNote, withCode } from '../layout/parts.ts'
import {
  failureTitle,
  isLastWord,
  openFailure,
  overallMark,
  problemMark,
  problemText,
  unexplainedFailure
} from '../problems.ts'
import { joined, type View } from '../view.ts'

/** What a problem is called by its age and by what was sent since. */
const STATE = { NOW: 'problems.now', RECENT: 'problems.recent', OVER: 'problems.over' } as const
const TEMPLATE_GAP = ' '

interface ProblemItem {
  mark: Mark
  title: string
  state: string
  advice: string
  note: string | null
}

const check = (mark: Mark, title: string, state: string, note: string): Html => html`
  <div class="card check-card">
    <span class="dot ${mark.tone}" aria-hidden="true">${mark.sign}</span>
    <div>
      <h2>${title}</h2>
      <strong>${state}</strong>
      <p>${withCode(note)}</p>
    </div>
  </div>
`

const isFailing = (health: Health): boolean => health.recentProblems.some(problem => isLastWord(health, problem))

const failureText = (view: View, { at, errorCode }: SendFailure): string =>
  joined([view.time(at), reasonOf(view, errorCode)])

const sendingCheck = (view: View, health: Health): Html => {
  const { t, time } = view
  const { lastWorkedAt } = health
  const title = t('check.sending')
  const failure = openFailure(view, health)

  if (health.sendingPaused) return check(MARK.BAD, title, t('check.sending.paused'), t('check.sending.pausedNote'))

  if (isFailing(health)) return check(MARK.BAD, title, t('check.sending.failing'), t('check.sending.see'))

  if (failure !== null) return check(MARK.WARNING, title, failureTitle(view, failure), failureText(view, failure))

  if (lastWorkedAt === null) return check(MARK.OPEN, title, t('health.never'), t('list.hint'))

  return check(MARK.GOOD, title, t('check.sending.works'), t('check.sending.last', { time: time(lastWorkedAt) }))
}

const webhookCheck = ({ t, time }: View, { webhookConfigured, webhookSilent, lastWebhookAt }: Health): Html => {
  const title = t('check.webhook')

  if (!webhookConfigured) return check(MARK.OVER, title, t('check.webhook.off'), t('check.webhook.offNote'))

  if (webhookSilent) return check(MARK.BAD, title, t('check.webhook.silent'), t('health.silent'))

  if (lastWebhookAt === null) return check(MARK.OPEN, title, t('health.never'), t('check.webhook.waiting'))

  return check(MARK.GOOD, title, t('check.webhook.works'), t('check.webhook.last', { time: time(lastWebhookAt) }))
}

const allowanceCheck = (view: View, health: Health): Html => {
  const { t, time } = view
  const { used, limit, resetsAt } = health.today
  const problem = dailyLimitProblem(health.today, view.now)

  return check(
    problem === null ? MARK.GOOD : problemMark(view, health, problem),
    t('allowance'),
    t('allowance.left', { count: leftOf(used, limit) }),
    t('allowance.resets', { time: time(resetsAt) })
  )
}

/** Which templates and which of Meta's codes they are about. */
const detailsOf = ({ t }: View, problems: readonly Problem[]): string[] => {
  const known = problems.filter(problem => !isDailyLimit(problem))

  const templates = known.flatMap(({ template, language }) =>
    template === undefined ? [] : [[template, language].filter(Boolean).join(TEMPLATE_GAP)]
  )

  const codes = known.flatMap(({ errorCode }) => (errorCode === undefined ? [] : [errorCode]))

  return [...new Set(templates), ...[...new Set(codes)].map(code => t('reason.other', { code }))]
}

const problemItem = ({ mark, title, state, advice, note }: ProblemItem): Html => html`
  <li>
    <div>
      <strong>${title}</strong>
      ${badge(mark, state)}
      <p>${withCode(advice)}</p>
    </div>
    <small>${note}</small>
  </li>
`

/** What makes two problems the same kind, whatever they are called. */
const kindOf = (problem: Problem): string =>
  isDailyLimit(problem) ? [problem.type, problem.threshold].join(KEY_SEPARATOR) : problem.type

/** A code that got through since does not prove that the problem is solved, but it no longer holds for sure. */
const stateOf = (view: View, health: Health, problem: Problem): ValueOf<typeof STATE> => {
  if (problemMark(view, health, problem) === MARK.OVER) return STATE.OVER

  return isDailyLimit(problem) || isLastWord(health, problem) ? STATE.NOW : STATE.RECENT
}

/** One kind of problem, newest first, with what to do about it said once. */
const problemRow = (view: View, health: Health, problems: readonly Problem[]): Html | null => {
  const { t, time } = view
  const [latest] = problems

  if (latest === undefined) return null

  const mark = problemMark(view, health, latest)
  const state = stateOf(view, health, latest)
  const alike = problems.filter(problem => stateOf(view, health, problem) === state)

  return problemItem({
    mark: mark === MARK.OVER ? MARK.GOOD : mark,
    title: problemText(view, latest),
    state: t(state),
    advice: t(`advice.${latest.type}`),
    note: joined([time(latest.at), ...detailsOf(view, alike)])
  })
}

/** With what holds now, although nobody met it: the limit may have been lowered since the last message. */
const listedProblems = (view: View, health: Health): Problem[] => {
  const { recentProblems } = health
  const current = dailyLimitProblem(health.today, view.now)

  if (current === null) return recentProblems

  const isListed = recentProblems.some(
    problem => kindOf(problem) === kindOf(current) && problemMark(view, health, problem) !== MARK.OVER
  )

  return isListed ? recentProblems : [current, ...recentProblems]
}

const problemsCard = (view: View, health: Health): Html => {
  const { webhookSilent } = health
  const { t } = view
  const title = t('problems', { days: PROBLEM_DAYS })

  const silent =
    webhookSilent &&
    problemItem({
      mark: MARK.BAD,
      title: t('check.webhook.silent'),
      state: t(STATE.NOW),
      advice: t('health.silent'),
      note: null
    })

  const failure = unexplainedFailure(view, health)

  const failed =
    failure !== null &&
    problemItem({
      mark: MARK.WARNING,
      title: failureTitle(view, failure),
      state: t(STATE.NOW),
      advice: t('advice.failed'),
      note: failureText(view, failure)
    })

  const kinds = Map.groupBy(listedProblems(view, health), kindOf)

  const rows = [silent, failed, ...Array.from(kinds.values(), problems => problemRow(view, health, problems))].filter(
    row => row !== null && row !== false
  )

  if (rows.length === 0) return card(title, emptyNote(t('problems.none'), t('problems.hint')))

  return card(
    title,
    html`
      <ul class="problems">
        ${rows}
      </ul>
    `
  )
}

export const healthLead = (view: View, health: Health): string => {
  const { t, sendsCodes } = view

  if (overallMark(view, health) !== MARK.GOOD) return t('health.attention')

  return sendsCodes && health.lastWorkedAt !== null ? t('health.fine') : t('status.fine')
}

export const healthBody = (view: View, health: Health): Html => {
  const { sendsCodes } = view

  return html`
    <div class="checks">
      ${sendsCodes ? sendingCheck(view, health) : null}${webhookCheck(view, health)}${sendsCodes ? allowanceCheck(view, health) : null}
    </div>
    ${problemsCard(view, health)}
  `
}
