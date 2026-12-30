# Reference

## `start`

```ts
const sent = await otp.start({ to: '+90 532 123 45 67', client: visitorIp })
```

`client` is who asks, usually the visitor's IP address. Without that limit one visitor could use up your whole daily
limit, so it is required. Take it from a source the visitor cannot write, not from any `X-Forwarded-For`. Pass `null`
only when you limit visitors yourself. [How to get it](frameworks.md#the-visitors-address) in each framework.

`to` needs the country code, with `+` or `00`. Spaces, brackets and hyphens may stay, and so may the zero many people
write after the country code: `+90 0532 123 45 67` is `+905321234567`.

| `status`   | `canEnterCode` | Meaning                                                                                                                            |
| ---------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `accepted` | yes            | Meta took the message                                                                                                              |
| `unknown`  | yes            | No clear answer from Meta; the code may still arrive. It is not sent again by itself                                               |
| `rejected` | no             | The message was not sent; see `errorCode`                                                                                          |
| `limited`  | no             | Try again after `retryAfterSeconds`. `reason` names the limit                                                                      |
| `blocked`  | no             | `reason` is `invalid_number`, `calling_code` for a country you do not allow, or `paused` when sending was stopped in the dashboard |
| `inactive` | no             | The code has already ended (cancelled, used, erased, expired, out of attempts or reported), so start again                         |

`accepted`, `unknown` and `rejected` come with a `token`, which `check`, `resend`, `status` and `cancel` ask for. Keep
it in the visitor's session: whoever has it can try codes. `expiresAt` is in Unix milliseconds.

`retryAfterSeconds` says when this number may get the next message. That is 60 or a little less at first, and much
longer once the hourly limit is used up, so show it instead of a fixed countdown.

The `reason` of `limited` is `cooldown`, `phone_hour`, `phone_day`, `client_hour` or `daily_limit`.

Also accepted:

- `purpose`: a code for `login` cannot confirm `delete-account`. Pass the same one to `check`, `resend`, `status` and
  `cancel`. It takes 1 to 64 English letters, digits and `_ . : -`.
- `language`: another approved translation of the template.
- `requestId`: a repeated request with the same input and `client` returns the state of the first instead of sending
  twice. A `limited` or `blocked` answer is not remembered, so the same `requestId` can still send later. The answer to
  a send is remembered as long as its row is kept (`historyDays`). The result opens the verification, so use a random
  value of 8 to 200 characters, such as `crypto.randomUUID()`. This holds while sending is stopped, too: nothing new is
  sent.
- `ref`: your own id for the person, 1 to 64 characters, to find the code again in [the dashboard](dashboard.md).

## `resend`

```ts
const again = await otp.resend({ token, client: visitorIp })
```

It answers like `start`, with one difference: **`canEnterCode` is about the code, not about this message.** When a
resend is limited or refused, an earlier message may still hold a working code, so keep the code field while
`canEnterCode` is true. `too_late` means fewer than 30 seconds are left, too few to send it again. With `inactive`,
start again.

## `check`

```ts
const result = await otp.check({ token, code })
```

`verified: true` comes with `to`, the number that was proven, the `purpose`, and your `ref` if you gave one. Otherwise
there is a `reason`: `wrong_code` with `attemptsLeft`, `expired`, `exhausted` or `inactive`.

A code has 6 digits, lives 5 minutes and takes 5 wrong attempts, resends included. A half-typed code costs no attempt. A
resend repeats the same code and does not extend its life, so an older message still works. These are not options.

## `startInbound` and `checkInbound`

The visitor sends the code to you, instead of the other way round. Turn it on with `methods`:

| `methods`                 | What works                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `['outbound']`, the usual | `start`, `resend`, `check`, `status`, `cancel`                                                          |
| `['inbound']`             | `startInbound`, `checkInbound`, `cancel`; `accessToken`, `template` and `dailySendLimit` are not needed |
| `['outbound', 'inbound']` | all of them, so you can offer the other when one fails                                                  |

`inbound` needs `inboundNumber`, the number people write to, and [`webhook`](dashboard.md#the-webhook). `start`,
`resend`, `startInbound` and `checkInbound` throw a `WhatsAppOtpError` with the code `METHOD_OFF` while their method is
off; codes that `start` has sent can still be checked. `otp.methods` says which are on.

```ts
const asked = await otp.startInbound({ to, client: visitorIp, text: 'Acme’ye giriş yapıyorum: {code}' })
```

It takes the `purpose` and `ref` of `start`. `text` is the message, with `{code}` where the code goes, at most 249
characters. **Name your site and what it confirms, in the visitor's language.** The visitor has to send exactly this;
only spaces and line breaks may differ. So nobody can be talked into confirming a sign-in with a message about something
else. The answer has a `status`:

- `ready`, with `link` (opens WhatsApp with the message written), `text`, `code`, `token` and `expiresAt`. Offer the
  link as a button, and on a computer also as a QR code, which any QR library draws. Showing the message is safe: it
  proves nothing until it arrives from the right number. Keep `token` in the session, as with `start`.
- `limited`, with `retryAfterSeconds`: this `client` has asked `limits.perClientPerHour` times. These are counted apart
  from codes that you send, and no other limit applies, because nothing is sent.
- `blocked`, with the `reason` `invalid_number` or `calling_code`.

```ts
const result = await otp.checkInbound({ token }) // and the `purpose`, if you gave one
```

Ask every two or three seconds while the page is open. `verified: true` comes once, with `to`, `purpose` and `ref`, so
sign the visitor in with that answer. Otherwise there is a `reason`:

| `reason`        | What to do                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `waiting`       | Keep asking. Ask the visitor to send the message unchanged                                      |
| `other_number`  | The message came from another number. Say so; the right one still counts                        |
| `hidden_number` | WhatsApp did not tell the number, which it may do for people with a username. Offer another way |
| `expired`       | Five minutes have passed. Start again                                                           |
| `inactive`      | Already verified, cancelled, erased or unknown. Start again                                     |

Good to know:

- **Cost.** Messages from visitors are free. This package does not answer them, and an answer of your own may cost.
- **Your number must be connected to the Cloud API**, and its app published, or Meta brings no messages.
- **Your other messages.** Meta sends the webhook everything people write to the number. This package only looks whether
  a message is one it waits for, and stores nothing of the rest.
- **Some older numbers in Brazil and Argentina** are known to WhatsApp with one digit more or less than people write.
  They get `other_number`, because the other spelling can belong to somebody else. Offer another way.

## `status`

Meta can accept a message and fail to deliver it, most often because the number has no WhatsApp. With
[the webhook](dashboard.md#the-webhook), the page that waits for the code can find out:

```ts
const now = await otp.status({ token })
if (now?.delivery === 'failed') offerAnotherWay(now.errorCode) // '131026': probably not on WhatsApp
```

The answer is `{ state, delivery, errorCode, expiresAt }`, or `null` for an unknown `token` or another purpose.

- `state`: `pending`, `verified`, `expired`, `exhausted`, `cancelled` or `reported`.
- `delivery`, of the last message: `unknown`, `accepted`, `rejected`, `withheld`, `sent`, `delivered`, `read` or
  `failed`.
- `errorCode`: only when that message was refused or failed.

Do not wait for that news: show "Change number" from the start. WhatsApp shows login codes only on a person's main
phone, not on linked computers.

## `cancel`, `erase`, `ready`, `close`

`cancel({ token })` ends a code of either method; add the `purpose`, if you gave one. Call it when a visitor changes the
number. It answers `{ cancelled }`, which is `false` when the code had already ended.

`erase({ to })` or `erase({ ref })` deletes a person's records, request ids included, so a request repeated afterwards
sends a new code. The deleted sends no longer count for the limits of the number and the `client`, while sends of other
rows, such as those with another `ref`, still do. `dailySendLimit` gets nothing back. So call it only from trusted code,
and stop your own queued retries first. A message that is already on its way still arrives, and its random id is kept
for a few minutes, without the person, until Meta has told what became of it. The dashboard forgets those records too,
their cost included. Backups and Meta keep their own copies. It answers how many rows it erased:
`{ verifications, dispatches, receipts }`.

`ready()` opens the database now, and `close()` finishes the sends in progress and closes the file. In a script,
`await using otp = createWhatsAppOtp(…)` does that at the end. See [Running in production](production.md).

## Options

`phoneNumberId`, `accessToken`, `secret` and `template` come from [the setup](setup.md). `panel` and `webhook` have
[their own page](dashboard.md). The limits, `allowedCallingCodes`, `template` and `pricePerMessage` can also be changed
in the dashboard, which then [wins over the code](dashboard.md#settings).

**Limits**

- **`dailySendLimit`** (required for `outbound`): most sends in one UTC day. Refused and withdrawn ones count too, so
  abuse has a ceiling.
- **`limits.perPhonePerHour`** (5), **`limits.perPhonePerDay`** (10): sends to one number, resends included.
- **`limits.perClientPerHour`** (20): sends for one `client`. An IPv6 address counts as its /64 network.
- **`limits.resendAfterSeconds`** (60): the pause between two messages to a number, 3600 at most.
- **`allowedCallingCodes`** (every country): such as `['+90', '+49']`, up to 1000. Set it: fraud often uses expensive
  countries you do not serve. `+1` covers about 20 countries.

**Methods**

- **`methods`** (`['outbound']`): `outbound`, `inbound` or both. [What they do](#startinbound-and-checkinbound)
- **`inboundNumber`** (required for `inbound`): your WhatsApp number, with its country code. Spaces and a trunk `0`
  after the country code (such as `+90 0532…`) are cleaned before checking.

**Reports**

- **`onProblem`** (`console.warn`): called for an expired token, a missing permission, a restricted account, an
  unregistered sender, a missing, paused or disabled template, a payment failure, and 80% and 100% of the daily limit.
- **`timeZone`** (`UTC`): for days in the dashboard. The daily limit always follows UTC.
- **`pricePerMessage`** (none): such as `{ amount: 0.0009, currency: 'USD' }`, for the cost estimate. One rate for all,
  though Meta's differs by country. Needs the webhook.

**Running it**

- **`historyDays`** (730): how long rows are kept, 30 to 3650.
- **`database`** (`./data/whatsapp-otp.sqlite`): in Docker, put it on a volume.
- **`basePath`** (`/whatsapp-otp`): where `handler` is mounted.
- **`timeoutMs`** (15 000): how long to wait for Meta, 60 000 at most. After that the answer is `unknown`.
- **`fetch`** (the global one): your own, for example one that goes through a proxy.
- **`apiVersion`** (`v27.0`): Meta's Graph API version.

`onProblem` hears of the same problem at most once an hour, and of each daily limit mark once a day. No send waits for
it, and an error in it is only logged.

## Errors

Any call can throw `StorageBusyError` when another process keeps the database locked. Nothing was sent; try again after
its `retryAfterSeconds`. If the database could not even note that, the same `requestId` answers `unknown`, and `resend`
sends another code after the usual pause. A storage failure after Meta was asked never throws: you get Meta's answer, or
`inactive` when the code has ended meanwhile, and the failure is logged. The dashboard, and a repeat with the same
`requestId`, may then show that send as `unknown`, and `onProblem` does not hear of it.

Errors of this package are `WhatsAppOtpError`s with a `code`: `STORAGE_BUSY`, `CLOSED`, `REQUEST_ID_REUSED`,
`METHOD_OFF` or `DATABASE_MISMATCH`, for a file that belongs to another secret, sender or application, or was written by
another version of this package. A wrong option or input, also an option with a misspelled name, is a `TypeError`.
Options and inputs are plain objects, not instances of a class, and hold only the fields of that call: write
`otp.status({ token: sent.token })`, not `otp.status(sent)`. Further, only `generateCode` throws a `RangeError` for a
bad length, and test mode a plain `Error` outside development and test. What Node or SQLite reports about the disk, such
as a missing permission, arrives as it is.

## Upgrading

A release that needs another database layout will bring your file along when it first opens it; an older release refuses
a newer file. Options, calls and the meaning of an answer change only in a major version. Two things can happen in any
version:

- **New words.** Meta adds errors and limits, so a `status`, `reason`, `state` or problem `type` can get new values.
  Keep a `default` in your `switch`. `canEnterCode` and `verified` stay enough to decide what to show.
- **Other texts in the dashboard.** Its pages change, so a text can go or get another key. Yours for a key that is gone
  is ignored with a warning, and an untranslated new one appears in English.

Every `status`, `reason` and `state` is a plain string that TypeScript checks. If you prefer names, the same words are
exported as `DISPATCH_STATUS`, `CHECK_REASON` and so on, and their types as `DispatchStatus`, `CheckReason` and so on
(that of `RESULT` is `RequestResult`).

If your TypeScript config uses `skipLibCheck: false`, `whatsapp-otp-kit/node` and `whatsapp-otp-kit/testing` require
`@types/node`; the main entry and `whatsapp-otp-kit/send` only need the types of `fetch`, which `@types/node` and the
`DOM` library both have.

## While developing

```ts
import { createTestWhatsAppOtp } from 'whatsapp-otp-kit/testing'

const otp = createTestWhatsAppOtp({
  onCode: ({ to, code }) => console.log(to, code),
  simulate: () => ({ status: 'unknown' }), // optional: accepted, unknown, or rejected with an errorCode
  now: () => clock // optional: your own time, to test expiry without waiting
})
```

With `methods: ['inbound']`, a test writes as the visitor. The message goes through the real webhook code:

```ts
const otp = createTestWhatsAppOtp({ methods: ['inbound'] })
const asked = await otp.startInbound({ to: '+905321234567', client: null, text: 'Sign in to Acme: {code}' })

if (asked.status === 'ready') await otp.receive({ from: '+905321234567', text: asked.text }) // without `from`, WhatsApp hides the number
```

It behaves like the real one and sends nothing. It only starts when `NODE_ENV` is `development` or `test`, and keeps its
records in memory unless you name a `database`, which then needs a fixed `secret`.

## Only sending

For Better Auth, a Supabase SMS hook, or codes you manage yourself. This part stores nothing, limits nothing and does
not appear in the dashboard.

```ts
import { createSender } from 'whatsapp-otp-kit/send'

const whatsapp = createSender({ phoneNumberId, accessToken })

// Better Auth
phoneNumber({
  phoneNumberValidator: phoneNumber => /^\+[1-9]\d{6,14}$/.test(phoneNumber),
  sendOTP: async ({ phoneNumber, code }) => {
    const sent = await whatsapp.send({ to: phoneNumber, code, template: 'login_code', language: 'en_US' })
    if (sent.status === 'rejected') throw new Error(`WhatsApp refused the code: ${sent.code}`)
  }
})
```

`to` must start with the country code. A local number such as `532…` would be read as one abroad, and a stranger would
get the code, so check what visitors type, as the validator above does.

`generateCode()` from the same module makes a random code.

`unknown` means the message may have been sent, so do not retry it automatically. In a
[Supabase SMS hook](https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook), check the signature as that page
shows, send `sms.otp` to `user.phone`, and pass `timeoutMs: 4000`, because Supabase does not wait long.

### Its webhook

Meta tells what became of a message at an address of yours. The same module reads that:

```ts
import { parseAbuseReports, parseStatuses, verifySignature, verifySubscription } from 'whatsapp-otp-kit/send'

// GET: Meta asks once whether the address is yours. Answer with the challenge as plain text, or 403 when it is `null`.
const challenge = verifySubscription(query, verifyToken)

// POST: `rawBody` is the `Buffer` that arrived, before any parsing. Answer 401 when this is `false`.
if (!verifySignature(rawBody, headers['x-hub-signature-256'], appSecret)) return unauthorized()

const body = JSON.parse(rawBody.toString())
for (const { messageId, status, errorCode } of parseStatuses(body)) await saveStatus(messageId, status, errorCode)
for (const { messageId } of parseAbuseReports(body)) await endCodeOf(messageId)
```

### Messages of visitors

For [the other method](#startinbound-and-checkinbound) with a database of your own:

```ts
import { createInboundRequest, isSamePhone, parseInboundMessages } from 'whatsapp-otp-kit/send'

const { text, link } = createInboundRequest({ inboundNumber: '+908501234567', text: 'Sign in to Acme: {code}' })
await saveRequest({ text, phone, expiresAt }) // `phone` as `+905321234567`

// In the webhook, after `verifySignature`
for (const { phoneNumberId, from, text, timestamp } of parseInboundMessages(body)) {
  const request = phoneNumberId === ours ? await openRequestWith(text) : null // exactly this text
  if (request && from !== null && isSamePhone(from, request.phone)) await markProven(request)
}
```

`from` is `null` when WhatsApp hides the number, and `timestamp` is Unix milliseconds (`0` when Meta gave no time). Five
rules are yours to keep: compare the **whole text**, not only the code; never accept the code where people type codes,
because your page shows it to whoever asked; let a request end after a few minutes; hand the proof only to the session
that asked, and once; and limit how often one visitor may ask.

### Order of the news

Meta repeats statuses and sends them out of order, so never let `sent` replace `delivered` or `read`. One address gets
the news of every number in the account: compare `phoneNumberId` when you have several. A status can also arrive before
`send` has answered; pass `callbackData` to recognise it all the same.
