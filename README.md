<p align="center">
  <img src="docs/hero.svg" width="860" alt="whatsapp-otp-kit: verify phones over WhatsApp, not SMS. A message flies to a phone, the code is typed, and the person joins the others in the dashboard" />
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/whatsapp-otp-kit"><img src="https://img.shields.io/npm/v/whatsapp-otp-kit?color=0b5a47" alt="Version on npm" /></a>
  <a href="https://github.com/mustafacagri/whatsapp-otp-kit/actions/workflows/ci.yml"><img src="https://github.com/mustafacagri/whatsapp-otp-kit/actions/workflows/ci.yml/badge.svg" alt="State of the tests" /></a>
  <img src="https://img.shields.io/badge/runtime_dependencies-0-0b5a47" alt="No runtime dependencies" />
  <img src="https://img.shields.io/badge/Meta-official_Cloud_API-0b5a47" alt="Official Meta Cloud API" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0b5a47" alt="MIT license" /></a>
</p>

<p align="center">
  <a href="#try-it-now">Try it</a> · <a href="#the-dashboard">Dashboard</a> · <a href="#add-it-to-your-app">Add it</a> ·
  <a href="#let-an-ai-add-it">Let an AI add it</a> · <a href="#getting-through-metas-setup">Meta's setup</a> ·
  <a href="#documentation">Documentation</a>
</p>

Phone verification over WhatsApp that runs inside your own Node.js app. No extra service and no database to install; you
pay Meta for the messages and nobody else. In short:

```ts
// The code is on their phone
const sent = await otp.start({ to: '+90 532 123 45 67', client: visitorIp })

// { verified: true, to: '+905321234567', … }
const result = await otp.check({ token: sent.token, code: '643223' })
```

## Try it now

No Meta account needed. This runs a sign-in page and the real dashboard on your computer, with more than a year of
example data, and prints their addresses:

```sh
npx whatsapp-otp-kit demo
```

<p align="center">
  <img src="docs/demo.gif" width="860" alt="A visitor asks for a code, it arrives on the phone, the visitor types it, and the sign-in appears in the dashboard" />
</p>

## The dashboard

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/panel-dark.png" />
  <img src="docs/panel.png" alt="The dashboard: the share verified, the way from asking for a code to verified with those lost at each step and why, cost, daily allowance, requests per day and the busiest hours" />
</picture>

Name what each code is for, `otp.start({ to, client, purpose: 'signup' })`, and the dashboard tells your sign-ups from
your sign-ins. Open a row to see what happened to one person's code. On the settings page you change limits, or stop
sending:

<p>
  <img width="49%" align="top" src="docs/verification.png" alt="One verification as a conversation: the code was sent, delivered, sent again, read and typed, each with its time" />
  <img width="49%" align="top" src="docs/settings.png" alt="The settings: limits, countries, template and price, each with what it means, and a button that stops all sending" />
</p>

It asks for a password, opens light or dark, is server-rendered, runs no browser script and does not exist until you say
who may see it. [More about it](docs/dashboard.md)

## What you get

- **Safe codes.** Six digits, five minutes, five attempts. The database never holds a code.
- **Two ways to prove a number.** Send the visitor a code, or [let them send you one](#or-let-the-visitor-write-to-you),
  which needs no template and costs nothing. Turn on either or both.
- **No runaway bill.** Limits on messages per number, per visitor and per day, and a list of allowed countries.
- **A dashboard.** Who got in, who was lost and why, for any day, month or year, in English, Turkish or a language you
  add.
- **Settings you change while it runs.** Limits, countries, template and a stop button, without a restart. Secrets stay
  in `.env`.
- **Your data stays with you.** One SQLite file, which your own dashboard can read through the same calls.
- **TypeScript throughout.** ES modules, exact types for every answer.

<p align="center"><img src="docs/limits.svg" width="860" alt="Requests pass a limit on countries, numbers, visitors and the day. Real visitors get through; a script that asks again and again is stopped before anything is sent" /></p>

You pay [Meta's price for authentication messages](https://developers.facebook.com/docs/whatsapp/pricing) and nothing
else.

## Is it for you?

| Yes                                       | No                                               |
| ----------------------------------------- | ------------------------------------------------ |
| A Node.js server, version 24.15 or newer  | Vercel, Lambda and others without a lasting disk |
| One machine, with any number of processes | Several machines behind a load balancer          |
| Your visitors use WhatsApp                | You need SMS as well                             |

It uses the SQLite that comes with Node, so there is no database to install.

Already making and checking codes yourself, for example with Better Auth or Supabase? Use
[only the sender](docs/reference.md#only-sending).

## How it works

<p align="center"><img src="docs/flow.svg" width="860" alt="The visitor asks your app for a code; whatsapp-otp-kit sends it through Meta to WhatsApp; the visitor types it and the number is proven" /></p>

## Add it to your app

**1. Install it, and create it once**, in a file only the server loads. Never in `main.js` of a Vue or React project:
that file goes to the browser, and your token with it.

This one needs no Meta account yet. It prints the codes instead of sending them, and only starts when `NODE_ENV` is
`development` or `test`:

```sh
npm install whatsapp-otp-kit # or: yarn add whatsapp-otp-kit
```

```ts
import { createTestWhatsAppOtp } from 'whatsapp-otp-kit/testing'

export const otp = createTestWhatsAppOtp({ onCode: ({ to, code }) => console.log(to, code) })
```

**2. Send and check**, in two routes of your app:

```ts
const sent = await otp.start({ to: phone, client: req.ip ?? '' })

if (sent.canEnterCode) session.otpToken = sent.token // and show the code field
```

```ts
const result = await otp.check({ token: session.otpToken ?? '', code })

if (result.verified) signIn(result.to) // the number that was proven
```

`phone` needs the country code, as in `+90 532 123 45 67` or `0090 532…`. Without it, or when it is empty, `sent.reason`
is `invalid_number`, so tell your visitor. Keep `token` in their session: whoever has it can try codes. Behind a proxy,
[make sure `client` is the visitor](docs/frameworks.md#the-visitors-address), or everybody shares one limit.

**3. Mount the dashboard.** Add `panel: { password }` to the options, with 16 characters or more. This is Express;
[Nuxt, Next.js and others](docs/frameworks.md) are as short.

```ts
import { nodeHandler } from 'whatsapp-otp-kit/node'

app.use(nodeHandler(otp)) // before express.json(); opens /whatsapp-otp/panel
```

**4. Send real messages.** [Set up Meta](docs/setup.md) shows how to fill in `.env`. This creates the message template
and checks the account:

```sh
npx whatsapp-otp-kit setup --env .env
```

Then create the real one instead. The rest of your code stays as it is:

```ts
import { createWhatsAppOtp } from 'whatsapp-otp-kit'

export const otp = createWhatsAppOtp({
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID!,
  accessToken: process.env.WHATSAPP_ACCESS_TOKEN!,
  secret: process.env.WHATSAPP_OTP_SECRET!,
  // A language Meta approved
  template: { name: process.env.WHATSAPP_OTP_TEMPLATE!, language: 'en_US' },
  dailySendLimit: 500,
  panel: { password: process.env.WHATSAPP_OTP_PANEL_PASSWORD! }
})
```

Every page of it, with "send again" and "change number", is in
[examples/express](https://github.com/mustafacagri/whatsapp-otp-kit/tree/main/examples/express), which also comes with
the package.

## Let an AI add it

The whole guide comes with the package, so an assistant such as Claude Code, Codex or Cursor can read it. Paste this:

```text
Add phone verification to this project with the npm package whatsapp-otp-kit.

1. Install it. Before you write code, read these in node_modules/whatsapp-otp-kit:
   README.md, docs/frameworks.md, docs/reference.md, examples/express/server.js.
   Use only what is written there.
2. Start with createTestWhatsAppOtp: it needs no Meta account and prints the codes.
3. Build the phone form, the code form, "send again" and "change number", and tell
   the visitor about every answer that can come back. Mount the dashboard.
4. Run it, and sign in once with a printed code.
5. Prepare createWhatsAppOtp with the variables of docs/setup.md. Leave the secrets
   in .env empty and list what I have to do at Meta, in order.

Never ask me to paste a token or a password into this chat.
```

An assistant cannot do Meta's side for you: the account, the documents, the card and the token are yours.

## Getting through Meta's setup

The code above takes minutes; Meta's side is where days can go. This order worked for us in December 2026:

1. Create the app, then [verify your business](docs/setup.md#a-new-business-has-to-wait) with the exact legal name on
   your documents.
2. Add a number of your own. [No spare one?](docs/setup.md#no-spare-number) Meta may give you a virtual number, without
   a SIM card.
3. Create the permanent token for **that** number's account, and add a payment method to the same account.
4. Run `setup`, then `doctor`, then `send` to your own phone.

What stopped us, and what helped:

| What you see                                            | Why                                                                                      | What to do                                                                                        |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `setup` is refused with `(10)`                          | The account of Meta's test number got no template, verified or not                       | Add your own number and use its account. Ours was approved within seconds                         |
| "Something went wrong" when you scan Meta's QR code     | The number was in use in the WhatsApp Business app. Meta does not say what is wrong      | Do not keep trying. Use a number that is not on WhatsApp, or Meta's virtual number                |
| `doctor` says "does not exist" or "missing permissions" | The token on Meta's test page only reaches the test account                              | Take the one under **Production setup → Send message**. Meta asks for your two-factor code        |
| `doctor` says that there is a payment error             | A card belongs to one account, not to the whole business                                 | Add it to the new account too                                                                     |
| "Meta accepted it", but no code arrives                 | Meta can still stop a message after that. Ours went out a minute after we added the card | Try again after a few minutes. [The webhook](docs/dashboard.md#the-webhook) tells the real reason |
| WhatsApp on the computer shows no code                  | It hides codes there on purpose                                                          | Look on the phone                                                                                 |

`doctor` changes nothing and costs nothing, so run it after every step. [The whole guide](docs/setup.md)

## Or let the visitor write to you

Meta makes new businesses [wait for the template](docs/setup.md#a-new-business-has-to-wait) that codes need. This way
needs none: your page shows a link that opens WhatsApp with a message already written, the visitor presses send, and
Meta tells your server which number it came from.

```ts
export const otp = createWhatsAppOtp({
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID!,
  secret: process.env.WHATSAPP_OTP_SECRET!,
  methods: ['inbound'], // for both, ['outbound', 'inbound'] and the options of the first example
  inboundNumber: '+90 850 123 45 67', // your WhatsApp number
  webhook: {
    appSecret: process.env.WHATSAPP_APP_SECRET!,
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN!
  }
})
```

```ts
const text = 'Sign in to Acme: {code}'
const asked = await otp.startInbound({ to: phone, client: req.ip ?? '', text })

// Show `asked.link`, on a computer also as a QR code
if (asked.status === 'ready') session.otpToken = asked.token
```

```ts
// Your page asks this route every few seconds
const result = await otp.checkInbound({ token: session.otpToken ?? '' })

if (result.verified) signIn(result.to)
```

It needs [the webhook](docs/dashboard.md#the-webhook), so a public HTTPS address.
[What else to know](docs/reference.md#startinbound-and-checkinbound)

## The life of a code

<p align="center"><img src="docs/life.svg" width="860" alt="A code is open for five minutes and five attempts, and ends as verified, exhausted, expired or inactive" /></p>

## Documentation

|                                            |                                                     |
| ------------------------------------------ | --------------------------------------------------- |
| [Set up Meta](docs/setup.md)               | From an empty account to the first message          |
| [Reference](docs/reference.md)             | Every call, answer, option and error                |
| [Frameworks](docs/frameworks.md)           | Express, Nuxt, Next.js                              |
| [Production](docs/production.md)           | Backups, stopping, moving to your real number       |
| [Dashboard and webhook](docs/dashboard.md) | Access, settings, delivery news, your own dashboard |
| [Security](SECURITY.md)                    | What is stored, what is protected and what is not   |

A code proves control of a WhatsApp account, which can outlive the SIM card. Do not make it the only factor for
high-value actions.

## License

MIT; the dashboard's font, Bricolage Grotesque, is under the [SIL Open Font License](LICENSE-FONT.txt). Not affiliated
with Meta or WhatsApp.
