import { FAILURE } from '../../meta/vocabulary.ts'
import { MAX_MISSES } from '../../options/policy.ts'
import type { CurrentContext } from '../../options/settings.ts'
import { list, PAGE_SIZE } from '../../reports/list.ts'
import { WHOLE_HISTORY } from '../../reports/period.ts'
import { DELIVERY_STATE, DISPATCH_KIND, VERIFICATION_STATE, type ValueOf } from '../../shared/constants.ts'
import { SECOND_MS } from '../../shared/time.ts'
import type { Dispatch, DispatchKind, Verification } from '../../types.ts'
import { html, type Html } from '../layout/html.ts'
import { deliveryTicks, failureOf, mayArrive, messageCount, reasonOf } from '../layout/marks.ts'
import { card, factList } from '../layout/parts.ts'
import { recordTable } from '../layout/table.ts'
import type { PlainKey } from '../translate.ts'
import { joined, listLink, MASK, NO_FILTERS, outOf, purposeText, type PanelQuery, type View } from '../view.ts'

/** Who speaks: your app on the right as in a chat, the person on the left, and the course of events between them. */
const SIDE = { APP: 'app', PERSON: 'person', EVENT: 'event' } as const

/** The code itself is kept nowhere. */
const HIDDEN_CODE = `${MASK} ${MASK}`

/** What the app did with a message, by its kind. */
const SENT_AS = {
  [DISPATCH_KIND.START]: 'event.sent',
  [DISPATCH_KIND.RESEND]: 'event.resent'
} as const satisfies Record<DispatchKind, PlainKey>

interface Entry {
  side: ValueOf<typeof SIDE>
  at: number
  /** Set where only the fact was kept, not the moment; `at` then only gives it its place. */
  isUndated?: boolean
  body: Html
}

const afterText = ({ duration, t }: View, text: string, at: number, sentAt: number): string =>
  at - sentAt < SECOND_MS ? text : t('chat.after', { event: text, time: duration(at - sentAt) })

/** What Meta said about a message, in the order it happens. */
const newsOf = (view: View, { at, deliveredAt, readAt, failedAt, delivery }: Dispatch): string[] => {
  const { t } = view
  const failed = t('delivery.failed')

  return [
    deliveredAt !== null && afterText(view, t('delivery.delivered'), deliveredAt, at),
    readAt !== null && afterText(view, t('delivery.read'), readAt, at),
    delivery === DELIVERY_STATE.FAILED && (failedAt === null ? failed : afterText(view, failed, failedAt, at))
  ].filter(text => text !== false)
}

const receiptOf = (view: View, dispatch: Dispatch): string => {
  const { t } = view
  const { errorCode, delivery } = dispatch

  if (delivery === DELIVERY_STATE.UNKNOWN) return t('event.unanswered')

  if (errorCode === FAILURE.NETWORK) return reasonOf(view, errorCode)

  const news = delivery === DELIVERY_STATE.REJECTED ? [t('event.refused')] : newsOf(view, dispatch)

  if (news.length === 0) return t(`delivery.${delivery}`)

  return joined([...news, errorCode !== undefined && reasonOf(view, errorCode)])
}

const entryOf = (side: Entry['side'], text: string, at: number, isUndated = false): Entry => ({
  side,
  at,
  isUndated,
  body: html`
    <p>${text}</p>
  `
})

/** What is known about whether it left. */
const sentText = ({ t }: View, { kind, delivery }: Dispatch): string => {
  if (delivery === DELIVERY_STATE.REJECTED) return t('event.notSent')

  return delivery === DELIVERY_STATE.UNKNOWN ? t('event.tried') : t(SENT_AS[kind])
}

const messageEntry = (view: View, dispatch: Dispatch): Entry => {
  const { t } = view
  const { at, delivery } = dispatch

  if (delivery === DELIVERY_STATE.WITHHELD) return entryOf(SIDE.EVENT, t('delivery.withheld'), at)

  return {
    side: SIDE.APP,
    at,
    body: html`
      <small>${sentText(view, dispatch)}</small>
      <p class="code">${HIDDEN_CODE}</p>
      <small class="receipt">${receiptOf(view, dispatch)} ${deliveryTicks(delivery)}</small>
    `
  }
}

/** What the person typed. */
const personEntries = ({ t }: View, item: Verification): Entry[] => {
  const { createdAt, verifiedAt, reportedAt, cancelledAt, expiresAt, failedAttempts } = item

  // Wrong codes were typed before whatever ended the code first.
  const endedAt = Math.min(...[verifiedAt, reportedAt, cancelledAt, expiresAt].filter(time => time !== null))

  return [
    failedAttempts > 0 &&
      entryOf(SIDE.PERSON, t('state.misses', { count: failedAttempts }), Math.max(endedAt - 1, createdAt), true),
    verifiedAt !== null && entryOf(SIDE.PERSON, t('event.verified'), verifiedAt)
  ].filter(entry => entry !== false)
}

/** Too many wrong codes end it, whatever is reported afterwards. */
const isExhausted = ({ verifiedAt, cancelledAt, failedAttempts }: Verification): boolean =>
  verifiedAt === null && cancelledAt === null && failedAttempts >= MAX_MISSES

/** After a report, the state no longer tells whether the code had already ended by itself. */
const hasExpired = (item: Verification): boolean =>
  item.state === VERIFICATION_STATE.EXPIRED ||
  (item.verifiedAt === null &&
    item.cancelledAt === null &&
    !isExhausted(item) &&
    (item.reportedAt ?? 0) >= item.expiresAt)

/** How it ended without the right code, or that it has not. A report comes last, also in the same moment. */
const endEntries = ({ t }: View, item: Verification): Entry[] => {
  const { createdAt, cancelledAt, reportedAt, expiresAt } = item

  // When the last wrong code was typed is not kept; it was before a report and before the end of the code's life.
  const exhaustedBy = Math.max(Math.min(expiresAt, (reportedAt ?? Infinity) - 1), createdAt)

  return [
    cancelledAt !== null && entryOf(SIDE.EVENT, t('event.cancelled'), cancelledAt),
    hasExpired(item) && entryOf(SIDE.EVENT, t('event.expired'), expiresAt),
    isExhausted(item) && entryOf(SIDE.EVENT, t('event.exhausted'), exhaustedBy, true),
    item.state === VERIFICATION_STATE.PENDING &&
      item.dispatches.some(mayArrive) &&
      entryOf(SIDE.EVENT, t('event.pending'), expiresAt, true),
    reportedAt !== null && entryOf(SIDE.PERSON, t('event.reported'), reportedAt)
  ].filter(entry => entry !== false)
}

/** Somebody may report a code days later, so the date comes along when it is another one. */
const timeTag = ({ seconds, time, dayOf }: View, at: number, startedAt: number): Html => html`
  <time datetime="${new Date(at).toISOString()}">${dayOf(at) === dayOf(startedAt) ? seconds(at) : time(at)}</time>
`

const chatCard = (view: View, item: Verification): Html => {
  const messages = item.dispatches.map(dispatch => messageEntry(view, dispatch))
  const entries = [...messages, ...personEntries(view, item), ...endEntries(view, item)]

  const bubbles = entries
    .toSorted((one, other) => one.at - other.at)
    .map(
      ({ side, at, isUndated, body }) => html`
        <li class="${side}">${body} ${isUndated ? null : timeTag(view, at, item.createdAt)}</li>
      `
    )

  return card(
    view.t('chat'),
    html`
      <ol class="chat">
        ${bubbles}
      </ol>
      <p class="small">${view.t('chat.note')}</p>
    `
  )
}

const factsCard = (view: View, item: Verification): Html => {
  const { t, time } = view
  const { ref, purpose, language, template, createdAt, expiresAt, failedAttempts, id } = item

  const refFact = ref !== undefined && {
    name: t('column.ref'),
    value: html`
      <a href="${listLink(view, NO_FILTERS, { period: WHOLE_HISTORY, ref })}">${ref}</a>
    `
  }

  const facts = [
    refFact,
    { name: t('column.purpose'), value: purposeText(view, purpose) },
    { name: t('column.language'), value: view.languageName(language) },
    { name: t('facts.template'), value: template },
    { name: t('column.time'), value: time(createdAt) },
    { name: t('facts.expires'), value: time(expiresAt) },
    { name: t('facts.misses'), value: outOf(view, failedAttempts, MAX_MISSES) },
    {
      name: t('facts.id'),
      value: html`
        <code>${id}</code>
      `
    }
  ].filter(fact => fact !== false)

  return card(t('facts'), factList(facts))
}

/** What else the same number did: somebody who cannot get in has usually tried more than once. */
const othersCard = (context: CurrentContext, view: View, query: PanelQuery, { id }: Verification): Html | null => {
  const { t, number } = view
  const { items, total } = list(context, { sameNumberAs: id, limit: PAGE_SIZE.MAX })
  const others = items.filter(item => item.id !== id)

  if (others.length === 0) return null

  const rest = listLink(view, NO_FILTERS, { period: WHOLE_HISTORY, sameNumberAs: id })

  const note =
    others.length < total - 1
      ? html`
          <a href="${rest}">${t('others.more', { count: others.length })}</a>
        `
      : html`
          <span class="small">${number(others.length)}</span>
        `

  return card(t('others'), recordTable(view, query, others), { note })
}

export const findRecord = (context: CurrentContext, id: string): Verification | undefined =>
  list(context, { id }).items[0]

/** The outcome in one line. */
export const recordLead = (view: View, item: Verification): string => {
  const { t, time, duration } = view
  const { createdAt, verifiedAt } = item

  return joined([
    time(createdAt),
    verifiedAt !== null && t('lead.verified', { time: duration(verifiedAt - createdAt) }),
    failureOf(view, item),
    messageCount(view, item)
  ])
}

export const record = (context: CurrentContext, view: View, query: PanelQuery, item: Verification): Html => html`
  <div class="record">
    ${chatCard(view, item)}
    <div>${factsCard(view, item)}${othersCard(context, view, query, item)}</div>
  </div>
`
