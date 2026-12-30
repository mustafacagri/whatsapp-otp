import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { describe, expect, it, vi } from 'vitest'
import { APP_THROTTLED, FAILURE, NO_REDIRECT } from '../../src/meta/vocabulary.ts'
import { createSender, generateCode, type ClientConfig } from '../../src/send.ts'
import { DISPATCH_STATUS, HTTP_STATUS } from '../../src/shared/constants.ts'
import { MINUTE_MS } from '../../src/shared/time.ts'
import { MESSAGE, messageId, PHONE, PHONE_NUMBER_ID, SENDER_OPTIONS } from '../helpers/fixtures.ts'
import { accepted, bodyOf, digits, fetchFailure, liveOtp, META_ERROR, refused, startedOtp } from '../helpers/support.ts'

const TIMEOUT_FIELD = 'timeoutMs'
const CODE_FIELD = 'code'
const CODE_COUNT = 10
const CODE_LENGTH = 10
const TOO_SHORT_LENGTH = 3
const TOO_LONG_CODE = '1234567890123456'

describe('the request', () => {
  it('asks Meta as its documentation says', async () => {
    const send = vi.fn<typeof fetch>(() => Promise.resolve(accepted(messageId(1))))

    await createSender({ ...SENDER_OPTIONS, fetch: send }).send({ ...MESSAGE, callbackData: 'own-id' })

    const [url, init] = send.mock.lastCall ?? []
    const request = { url, ...init, body: bodyOf(init), signal: null }

    await expect(JSON.stringify(request, null, 2)).toMatchFileSnapshot('../snapshots/request.json')
  })
})

describe('the sender', () => {
  it.each([PHONE, PHONE.slice(1)])('names the country of %s, so Meta does not put its own in front', async to => {
    const recipients: string[] = []

    const sender = createSender({
      ...SENDER_OPTIONS,
      fetch: (_url, init) => {
        recipients.push(bodyOf<{ to: string }>(init).to)

        return Promise.resolve(accepted(messageId(1)))
      }
    })

    await sender.send({ ...MESSAGE, to })
    expect(recipients).toEqual([PHONE])
  })

  it.each([
    ['UND_ERR_CONNECT_TIMEOUT', DISPATCH_STATUS.REJECTED],
    ['ECONNREFUSED', DISPATCH_STATUS.REJECTED],
    ['ECONNRESET', DISPATCH_STATUS.UNKNOWN]
  ])('reads %s as %s', async (cause, status) => {
    const sender = createSender({ ...SENDER_OPTIONS, fetch: () => Promise.reject(fetchFailure(cause)) })

    await expect(sender.send(MESSAGE)).resolves.toMatchObject({ status })
  })

  it.each([
    [{ accessToken: 'to\nken' }, 'accessToken'],
    [{ timeoutMs: -1 }, TIMEOUT_FIELD],
    [{ timeoutMs: MINUTE_MS + 1 }, TIMEOUT_FIELD]
  ])('refuses %j at once, as createWhatsAppOtp does', (options, message) => {
    expect(() => createSender({ ...SENDER_OPTIONS, ...options })).toThrow(message)
    expect(() => liveOtp(options)).toThrow(message)
  })

  it('does not follow a redirect with the token', async () => {
    const { meta } = await startedOtp()

    expect(meta.fetcher).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ redirect: NO_REDIRECT }))
  })

  it.each([
    [{ to: '0532' }, 'to'],
    [{ code: '' }, CODE_FIELD],
    [{ code: TOO_LONG_CODE }, CODE_FIELD],
    [{ template: '' }, 'is required']
  ])('sends nothing with %j', async (input, message) => {
    const fetcher = vi.fn<typeof fetch>()
    const sender = createSender({ ...SENDER_OPTIONS, fetch: fetcher })

    await expect(sender.send({ ...MESSAGE, ...input })).rejects.toThrow(message)
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('the options of a sender', () => {
  it('takes no limit, since it would not keep it, and no misspelled option', () => {
    expect(() => createSender({ ...SENDER_OPTIONS, dailySendLimit: 1 } as ClientConfig)).toThrow('`dailySendLimit`')
    expect(() => createSender({ ...SENDER_OPTIONS, timeOutMs: 1 } as ClientConfig)).toThrow('`timeOutMs`')
  })

  it.each(['test_sender', PHONE, `${PHONE_NUMBER_ID} `])('refuses %j as the id of a number', phoneNumberId => {
    expect(() => createSender({ ...SENDER_OPTIONS, phoneNumberId })).toThrow('digits only')
  })
})

describe('the time limit of a send', () => {
  it('waits no longer than `timeoutMs`, whatever a `fetch` of your own does with its signal', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>()
    const send = vi.fn<typeof fetch>(() => promise)
    const sender = createSender({ ...SENDER_OPTIONS, timeoutMs: 1, fetch: send })

    await expect(sender.send(MESSAGE)).resolves.toEqual({ status: DISPATCH_STATUS.UNKNOWN, code: FAILURE.TIMEOUT })
    expect(send.mock.lastCall?.[1]?.signal?.aborted).toBe(true)
    resolve(accepted(messageId(1)))
  })

  it('answers on time in a process that has nothing else to do', async () => {
    const program = `
      import { createSender } from ${JSON.stringify(new URL('../../src/send.ts', import.meta.url).href)}
      const sender = createSender({ ...${JSON.stringify(SENDER_OPTIONS)}, timeoutMs: 10, fetch: () => new Promise(() => {}) })
      console.log(JSON.stringify(await sender.send(${JSON.stringify(MESSAGE)})))`

    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', program])

    expect(JSON.parse(stdout)).toEqual({ status: DISPATCH_STATUS.UNKNOWN, code: FAILURE.TIMEOUT })
  })
})

describe('a refusal', () => {
  it.each([
    [META_ERROR.UNDELIVERABLE, HTTP_STATUS.TOO_MANY_REQUESTS, true],
    [Number(APP_THROTTLED), HTTP_STATUS.BAD_REQUEST, true],
    [META_ERROR.UNDELIVERABLE, HTTP_STATUS.BAD_REQUEST, false]
  ])('says of error %s with status %s whether a later try may work', async (code, status, retryable) => {
    const sender = createSender({ ...SENDER_OPTIONS, fetch: () => Promise.resolve(refused(code, status)) })

    await expect(sender.send(MESSAGE)).resolves.toEqual({
      status: DISPATCH_STATUS.REJECTED,
      code: String(code),
      retryable
    })
  })
})

describe('a generated code', () => {
  it('is made of random digits of the length you ask for', () => {
    const codes = Array.from({ length: CODE_COUNT }, () => generateCode(CODE_LENGTH))

    for (const code of codes) expect(code).toMatch(digits(CODE_LENGTH))

    expect(new Set(codes).size).toBe(CODE_COUNT)
    expect(() => generateCode(TOO_SHORT_LENGTH)).toThrow(RangeError)
  })
})
