# Dashboard and webhook

![The dashboard](panel.png)

To look around first, run `npx whatsapp-otp-kit demo`. To mount it in your app, see [Frameworks](frameworks.md).

- **Overview** answers whether people get their codes and sign in: the share verified, the way from asking to verified
  with those lost at each step and why, the cost, the busiest hours, and how each purpose and language does. A typed
  code proves that its message went out and arrived, so the way counts those steps even when Meta said nothing; the
  number of messages counts only what Meta confirmed.
- With the method [`inbound`](reference.md#startinbound-and-checkinbound), Overview also counts who was asked to write,
  who was verified, and whose message came from another or a hidden number. These have no rows in Verifications.
- **Verifications** lists every request of the period with tabs for each state, filters and numbered pages. New codes do
  not push rows to the next page while you read. Each row draws how far its code got. A row opens **its own page**: the
  conversation with its times, and what else the same number asked for, without showing the number.
- **Health** says whether sending and the webhook work, and what to do about each problem Meta reports. After a failure,
  sending counts as working again once Meta accepts a later code or a visitor types one, and until then the problem
  stays listed.
- **Settings** changes limits, countries and the template while your app runs, or stops sending.

## Which period, and how far back

The menu offers today, the last 7, 30, 90 and 365 days, every year since your first code, and any dates of your choice,
as far back as rows are kept. Long periods are drawn by week or by month. The address holds the period, so a page can be
bookmarked or sent to a colleague.

Rows are kept for two years. Set `historyDays` from 30 to 3650 to keep them for less or longer:

```ts
createWhatsAppOtp({ ...options, historyDays: 365 })
```

A row holds no readable number, though its last four digits and your `ref` can still point to a person. Keep it no
longer than you need it, and say so in your privacy notice.

## What a code is for

`purpose` is a name you choose when you ask for a code. The dashboard shows how each one does and filters by it:

```ts
await otp.start({ to, client: visitorIp, purpose: 'signup' })
await otp.check({ token, code, purpose: 'signup' })
```

Use the names of your own screens, such as `login`, `signup` or `change-number`; there is nothing to register first. A
code for one purpose does not work for another. Without a `purpose`, all codes appear as "Not named".

## Who may see it

The dashboard is never public. Give it a password of 16 to 1024 characters, kept with your other secrets, and it shows
its own sign-in page:

```ts
createWhatsAppOtp({ ...options, panel: { password: process.env.WHATSAPP_OTP_PANEL_PASSWORD! } })
```

A session lasts 12 hours, and a new password ends all of them. Serve the dashboard over HTTPS only, and let your proxy
limit repeated attempts.

**Your own admin sign-in** works instead of a password. `authorize` gets the request and returns `true`, `false` or a
`Response`, such as a redirect:

```ts
createWhatsAppOtp({
  ...options,
  panel: { authorize: async request => (await userOf(request))?.isAdmin === true }
})
```

In Express, ask for its own request to see a session that middleware has put there:

```ts
import type { Request as ExpressRequest } from 'express'
import { nodeRequestOf } from 'whatsapp-otp-kit/node'

// What your sign-in puts into the session
declare module 'express-session' {
  interface SessionData {
    user: { isAdmin: boolean }
  }
}

const authorize = (request: Request) =>
  (nodeRequestOf(request) as ExpressRequest | undefined)?.session?.user?.isAdmin === true
```

Mount the session middleware before `nodeHandler`, or there is no session to see.

Reading the headers is safe. To read the body, read `request.clone()`: the dashboard needs the original.

## Settings

![The settings page](settings.png)

What your code gives is where the dashboard starts. On **Settings** you can change the limits, the countries, the
template, its language and the price, and **stop all sending** at once. A change counts from the next code on, in every
process that shares the database, without a restart. While sending is stopped, no new code goes out: where `start` or
`resend` would send one, it answers `blocked` with the reason `paused`. Codes that are already out still work, and
`canEnterCode` of `resend` says so.

- **What you change here wins over the code** until you choose "Return to the values in the code". The page shows both.
  A setting nobody changed keeps following the code. Saving stores only the fields you edited, so an old browser tab
  does not undo a colleague's change; when you both edited the same field, you are told and decide. "Return" asks too
  when somebody changed a setting since you opened the page. It never restarts sending that somebody stopped.
- **A stored value that no longer makes sense stops sending**, because it may have been a limit. Checking codes goes on.
  The page says so: check the values, then start sending again.
- **The price counts for past messages too**, since it only serves an estimate.
- **Secrets are never shown or stored here.** The access token, `secret`, the webhook's keys and the password stay in
  `.env`.
- **Some settings stay in the code**, such as `historyDays`, because a smaller number deletes records for good.

To only show the settings, set `panel: { password, editable: false }`.

## Language, theme and texts

The dashboard follows the device's light or dark theme until the reader switches with the button at the top.

Each reader picks a language in the menu at the top, and the choice is remembered. Until then the page opens in the
language of the browser, or in `panel.locale` if you set it.

English and Turkish come with the package. Any text can be yours, by language, and what you leave out keeps its built-in
wording:

```ts
import { panelMessages } from 'whatsapp-otp-kit'

const en = panelMessages({ title: 'Acme codes' })
const tr = panelMessages({ title: 'Acme kodları', 'state.verified': 'Onaylandı' })

createWhatsAppOtp({ ...options, panel: { password, messages: { en, tr } } })
```

With `panelMessages`, your editor completes the keys, and TypeScript refuses an unknown key or `{placeholder}`. In plain
JavaScript a wrong placeholder stops the start, and an unknown key is only a warning.

**Another language** joins the menu as soon as you add it. English fills the gaps. A text can be a function where your
language needs one, such as for plurals:

```ts
const plural = new Intl.PluralRules('pl')

const pl = panelMessages({
  list: 'Weryfikacje',
  'period.last': ({ days }) => `${days} ${plural.select(Number(days)) === 'one' ? 'dzień' : 'dni'}`
})

createWhatsAppOtp({ ...options, panel: { password, messages: { pl } } })
```

`PANEL_MESSAGES.en` lists every key. To be told by TypeScript when a translation is incomplete, give yours the type
`Messages`. A language is written with a hyphen (`en-US`), unlike Meta's template languages (`en_US`).

## The webhook

**The webhook is optional**, except for [`inbound`](reference.md#startinbound-and-checkinbound), whose messages it
brings. Without it, codes are sent and checked as usual, and a send that Meta refuses for a reason you must act on still
reaches `onProblem`. You see no deliveries and no cost estimate, hear nothing about a message that fails after Meta
accepted it, learn of a paused template or a restricted account only when a send is refused, and WhatsApp's "I didn't
request a code" button does nothing. With it, a press of that button ends a pending code and flags one that was already
used. Meta does not show the button to everyone.

```ts
createWhatsAppOtp({ ...options, webhook: { appSecret: '…', verifyToken: 'any text you choose', wabaId: '…' } })
```

`appSecret` is on the app's **Basic settings** page at Meta, and `wabaId` is the Messaging account ID, once called
WhatsApp Business account ID. Then, in the [app dashboard](https://developers.facebook.com/apps):

1. Open **WhatsApp > Configuration**, or in newer apps **Use cases > Customize > Configuration**. Enter
   `https://your-site/whatsapp-otp/webhook` and the same verify token.
2. Subscribe to `messages`, and with `wabaId` also to `account_update` and `message_template_status_update`.
3. Switch the app to **Live**: in development mode Meta leaves some webhooks out.
4. Run `npx whatsapp-otp-kit doctor --env .env` with `WHATSAPP_APP_ID` set, beside the variables of
   [the setup](setup.md), template included. It says whether the app is subscribed to your account, and with
   `WHATSAPP_APP_SECRET` also when the token expires. If it is not subscribed, or to be sure on a site without a
   template, run this, which may be repeated:

```js
// subscribe.mjs, run with: node --env-file=.env subscribe.mjs
const { WHATSAPP_BUSINESS_ACCOUNT_ID: account, WHATSAPP_ACCESS_TOKEN: token } = process.env

const answer = await fetch(`https://graph.facebook.com/v27.0/${account}/subscribed_apps`, {
  method: 'POST',
  headers: { authorization: `Bearer ${token}` }
})

console.log(answer.status, await answer.text()) // 200 {"success":true}
```

When Meta accepts messages but no webhook arrives for ten minutes, the dashboard and
`(await otp.health()).webhookSilent` say so.

## Your own dashboard

The built-in pages show what these return, so yours can show the same:

```ts
await otp.stats({ days: 7 }) // totals, each day, the week before, results, hours, speed, limit
await otp.stats({ from: '2025-01-01', to: '2025-12-31' }) // the same for any dates that are still kept
await otp.list({ state: 'expired', page: 2, limit: 50, until }) // { items, total, states }
// Whether sending is stopped, what went out last and what did not, the last webhook, recent problems and today's use
await otp.health()
```

`stats({ from })` goes on until today. `list()` also filters by `to`, `ref`, `search` (a `ref` or the last four digits),
`purpose`, `language`, `reported`, `since` and `id`, and `sameNumberAs: id` finds every row of the same number, that one
included. `total` counts the matches on all pages, and `states` how many there are in each state. New rows push older
ones to the next page; pass the time of the first call as `until` to leave out what came later. It does not freeze the
rows: with a `state`, one that changes its state still leaves the list. One row looks like this:

```js
{
  id: '0f8e…', // names the row; it cannot check a code
  last4: '4567',
  purpose: 'login',
  ref: '802',
  template: 'login_code',
  language: 'en_US',
  state: 'verified', // or pending, expired, exhausted, cancelled, reported
  createdAt: 1798318140000, // times are Unix milliseconds
  expiresAt: 1798318440000,
  verifiedAt: 1798318162000,
  reportedAt: null,
  cancelledAt: null,
  failedAttempts: 0,
  dispatches: [
    // its messages, with errorCode when one was refused or failed
    {
      id: '51c2…',
      kind: 'start', // or resend
      at: 1798318140000,
      delivery: 'read',
      acceptedAt: 1798318140000,
      deliveredAt: 1798318142000,
      readAt: 1798318155000,
      failedAt: null
    }
  ]
}
```

And `stats()`:

```js
{
  timeZone: 'Europe/Istanbul',
  totals: { started: 779, verified: 591, attempted: 837, accepted: 784, delivered: 756 /* … */ },
  previous: { started: 731, verified: 560 /* … */ }, // as many days before; null when some are deleted already
  days: [{ day: '2026-12-26', started: 30, verified: 21 /* the same counts */ }],
  byHour: [[4, 1, 0 /* … 24 hours */] /* … 7 days, from Monday */], // when people ask
  outcomes: [
    // every request once, so they add up to `started`
    { result: 'verified', reason: 'delivered', times: 580 }, // Meta said that a message arrived
    { result: 'unused', reason: 'expired', times: 110 }, // arrived, and ended without the right code
    // Meta's code, or `withdrawn`, `stopped` or `unchecked` when it was held back and never sent
    { result: 'refused', reason: '130429', times: 34 },
    { result: 'undelivered', reason: '131026', times: 28 }, // Meta's code
    // `accepted` when Meta took another message of the same request
    { result: 'unanswered', reason: null, times: 16 },
    { result: 'verified', reason: null, times: 11 } // Meta said nothing of a message that arrived
    // Also `silent`, for accepted without news of delivery, and `waiting`, for still open
  ],
  today: { used: 1, limit: 60, resetsAt: 1798416000000 },
  estimatedCost: { amount: 0.6804, currency: 'USD' }, // null while messages are out and Meta has not said that any arrived; missing without a price or the webhook
  prevented: { cooldown: 44, calling_code: 25 /* … */ }, // requests turned away, by reason
  timeToVerify: { median: 13000, nineInTen: 69000 }, // milliseconds; null when nobody was verified
  purposes: [{ name: 'login', started: 468, verified: 325 }], // the ten most frequent, as with languages
  languages: [{ name: 'tr', started: 519, verified: 360 }],
  inbound: null // or { started, verified, otherNumber, hiddenNumber } with that method; not part of the numbers above
}
```

Counting takes time where there is much to count: see [how much it can take](production.md#how-much-it-can-take).

Pass `ref: String(user.id)` (at most 64 characters) to `start` to find your own user in a row. Use an id and not a name
or an address, because it is stored as you give it.
