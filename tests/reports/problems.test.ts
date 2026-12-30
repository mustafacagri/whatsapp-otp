import { describe, expect, it, vi } from 'vitest'
import { ACCOUNT_EVENT, LANGUAGE_GAP, TEMPLATE_STATUS, WEBHOOK_FIELD } from '../../src/meta/vocabulary.ts'
import { SETTING } from '../../src/options/overrides.ts'
import { LIFETIME_MS } from '../../src/options/policy.ts'
import { ACTION } from '../../src/panel/pages/settings.ts'
import {
  DELIVERY_STATE,
  DISPATCH_STATUS,
  HTTP_STATUS,
  PROBLEM_TYPE,
  RECEIPT_STATUS
} from '../../src/shared/constants.ts'
import { DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS } from '../../src/shared/time.ts'
import { Database } from '../../src/storage/database.ts'
import {
  ANYBODY,
  GERMAN_CODE,
  LANGUAGE,
  messageId,
  OTHER_LANGUAGE,
  OTHER_PHONE,
  phoneAt,
  TEMPLATE_NAME
} from '../helpers/fixtures.ts'
import {
  accepted,
  changeSettings,
  codeIn,
  echoOf,
  en,
  eventBody,
  freezeClock,
  hook,
  itemsOf,
  later,
  liveOtp,
  LOCKED,
  meetLock,
  META_ERROR,
  NOON,
  panelPageOf,
  PAYMENT_FAILED,
  recordPageOf,
  refused,
  silenced,
  startAt,
  startedPanel,
  tellerOf,
  templateEvent,
  timesOut,
  together,
  watchedOtp,
  watchedPanel
} from '../helpers/support.ts'

const ORDER = { BEFORE: 'before', AFTER: 'after' } as const
const KEPT_WHEN_OVER = 20
const LATE_MESSAGE = messageId('late')
const NEW_TEMPLATE = 'new_name'

/** More than the health page has reason to show once they are over. */
const TEMPLATES = 25

freezeClock()

describe('a failed delivery', () => {
  it.each([ORDER.BEFORE, ORDER.AFTER])('is told when it comes %s the answer to the send', async order => {
    const { otp, meta, problems } = watchedOtp()

    const failure = () => tellerOf(otp)(RECEIPT_STATUS.FAILED, PAYMENT_FAILED)

    if (order === ORDER.BEFORE)
      meta.answers.push(async () => {
        await failure()

        return accepted(messageId(1))
      })

    await startAt(otp)

    if (order === ORDER.AFTER) await failure()

    expect(problems).toMatchObject([{ type: PROBLEM_TYPE.PAYMENT_REQUIRED, errorCode: String(META_ERROR.PAYMENT) }])
  })

  it('is told when it came first and a later webhook names the message', async () => {
    const { otp, meta, problems } = watchedOtp()

    meta.answers.push(async () => {
      await tellerOf(otp)(RECEIPT_STATUS.FAILED, PAYMENT_FAILED, LATE_MESSAGE)

      return timesOut()
    })

    await startAt(otp)
    expect(problems).toEqual([])

    await tellerOf(otp)(RECEIPT_STATUS.SENT, echoOf(meta), LATE_MESSAGE)
    expect(problems).toMatchObject([{ type: PROBLEM_TYPE.PAYMENT_REQUIRED }])
  })
})

describe('onProblem', () => {
  it('speaks once an hour, and a failing callback never fails the request', async () => {
    const seen: string[] = []

    silenced('warn')

    const { otp, meta } = liveOtp({
      onProblem: ({ type }) => {
        seen.push(type)

        throw new Error('pager is down')
      }
    })

    const expired = () => refused(META_ERROR.TOKEN, HTTP_STATUS.UNAUTHORIZED)

    meta.answers.push(expired, expired, expired)

    await expect(startAt(otp)).resolves.toMatchObject({
      status: DISPATCH_STATUS.REJECTED,
      errorCode: String(META_ERROR.TOKEN)
    })

    await startAt(otp, phoneAt(1))
    expect(seen).toEqual([PROBLEM_TYPE.TOKEN_EXPIRED])
    later(HOUR_MS)
    await startAt(otp, phoneAt(2))

    expect(seen).toEqual([PROBLEM_TYPE.TOKEN_EXPIRED, PROBLEM_TYPE.TOKEN_EXPIRED])
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ type: PROBLEM_TYPE.TOKEN_EXPIRED }] })
  })

  it('hears of every problem although an earlier callback hangs', async () => {
    const seen: string[] = []

    const { otp } = liveOtp({
      onProblem: ({ type }) => {
        seen.push(type)

        return new Promise(() => {})
      }
    })

    await otp.handler(
      together(
        eventBody(WEBHOOK_FIELD.ACCOUNT, { event: ACCOUNT_EVENT.BAN_CHANGED }),
        eventBody(WEBHOOK_FIELD.TEMPLATE, { event: TEMPLATE_STATUS.PAUSED, message_template_name: TEMPLATE_NAME })
      )
    )

    expect(seen).toEqual([PROBLEM_TYPE.ACCOUNT_RESTRICTED, PROBLEM_TYPE.TEMPLATE_PAUSED])
  })
})

describe('one problem heard from two sides', () => {
  it('is told once, although the webhook writes the language with a hyphen', async () => {
    const template = { name: TEMPLATE_NAME, language: OTHER_LANGUAGE }
    const { otp, meta, problems, send } = watchedPanel({ template })

    meta.answers.push(() => refused(META_ERROR.TEMPLATE_PAUSED))
    await send()
    expect(problems).toHaveLength(1)
    later(SECOND_MS)
    await otp.handler(hook(templateEvent(OTHER_LANGUAGE.replace(LANGUAGE_GAP.META, LANGUAGE_GAP.WEB))))
    expect(problems).toMatchObject([{ type: PROBLEM_TYPE.TEMPLATE_PAUSED }])

    await expect(otp.health()).resolves.toMatchObject({
      recentProblems: [{ at: NOON + SECOND_MS, language: OTHER_LANGUAGE }]
    })

    await expect(panelPageOf(otp)).resolves.not.toContain(en['check.sending.failed'])
  })
})

describe('a problem that may still hold', () => {
  it('is listed, however many there are', async () => {
    const { otp, meta, send } = watchedPanel()

    meta.answers.push(() => refused(META_ERROR.PAYMENT))
    await send()

    for (let language = 0; language < TEMPLATES; language += 1) {
      later(SECOND_MS)
      await otp.handler(hook(templateEvent(`l${language}`)))
    }

    await otp.handler(hook(eventBody(WEBHOOK_FIELD.ACCOUNT, { event: ACCOUNT_EVENT.RESTRICTED })))

    const open = await otp.health()

    expect(open.recentProblems).toHaveLength(TEMPLATES + 2)
    expect(open.recentProblems.at(-1)).toMatchObject({ type: PROBLEM_TYPE.PAYMENT_REQUIRED })
    later(SECOND_MS)
    await send(OTHER_PHONE)

    const over = await otp.health()

    expect(over.recentProblems).toHaveLength(KEPT_WHEN_OVER)
  })
})

describe('a failed message whose repeat was held back', () => {
  it('leaves nothing to wait for', async () => {
    const { otp, token } = await startedPanel({
      dailySendLimit: 2,
      // The last message of the day is announced between its reservation and its send, which cannot look again then.
      onProblem: ({ type }) => {
        if (type === PROBLEM_TYPE.DAILY_LIMIT) vi.spyOn(Database.prototype, 'get').mockImplementationOnce(meetLock)
      }
    })

    await tellerOf(otp)(RECEIPT_STATUS.FAILED)
    later(MINUTE_MS)
    await expect(otp.resend({ ...ANYBODY, token })).rejects.toThrow(LOCKED)

    const [item] = await itemsOf(otp)
    const page = await recordPageOf(otp)

    expect(item?.dispatches.at(-1)).toMatchObject({ delivery: DELIVERY_STATE.WITHHELD })
    expect(page).toContain(`<span>${en['delivery.failed']}</span>`)
    expect(page).not.toContain(en['event.pending'])
  })
})

describe('news about a template that new codes no longer use', () => {
  it('does not count when the code ends before its next message may go', async () => {
    const { otp, token } = await startedPanel()

    later(LIFETIME_MS - MINUTE_MS)
    await otp.resend({ ...ANYBODY, token })
    await changeSettings(otp, ACTION.SAVE, { [SETTING.TEMPLATE_NAME]: NEW_TEMPLATE })
    await otp.handler(hook(templateEvent(LANGUAGE)))
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [] })
  })

  it('does not count when a newer code holds the number back', async () => {
    const { otp } = await startedPanel()

    await changeSettings(otp, ACTION.SAVE, { [SETTING.TEMPLATE_NAME]: NEW_TEMPLATE })
    later(LIFETIME_MS - MINUTE_MS)
    await startAt(otp)
    await otp.handler(hook(templateEvent(LANGUAGE)))
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [] })
  })

  it('does not count for a country that gets no codes any more', async () => {
    const { otp } = await startedPanel()
    const change = { [SETTING.TEMPLATE_NAME]: NEW_TEMPLATE, [SETTING.COUNTRIES]: GERMAN_CODE }

    await changeSettings(otp, ACTION.SAVE, change)
    later(MINUTE_MS)
    await otp.handler(hook(templateEvent(LANGUAGE)))
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [] })
  })

  it('counts only while a code in that language can be sent again', async () => {
    const { otp, meta, token } = await startedPanel()
    const code = codeIn(meta)

    await changeSettings(otp, ACTION.SAVE, { [SETTING.TEMPLATE_NAME]: NEW_TEMPLATE })
    await otp.handler(hook(templateEvent(OTHER_LANGUAGE)))
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [] })
    await otp.handler(hook(templateEvent(LANGUAGE)))
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ type: PROBLEM_TYPE.TEMPLATE_PAUSED }] })
    await otp.check({ token, code })
    later(DAY_MS)
    await otp.handler(hook(templateEvent(LANGUAGE)))
    await expect(otp.health()).resolves.toMatchObject({ recentProblems: [{ at: NOON }] })
  })
})
