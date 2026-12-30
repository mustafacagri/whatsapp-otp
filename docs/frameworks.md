# Frameworks

Mount `otp.handler`, a standard `(Request) => Promise<Response>`. It serves `/whatsapp-otp/panel` and
`/whatsapp-otp/webhook`.

## The visitor's address

`client` must be the visitor's own address. Behind a proxy such as nginx, the connection comes from the proxy: without
the lines below everybody shares one limit, and sign-in stops for all after 20 codes an hour.

Let the proxy **replace** these headers, so that a visitor cannot write them. Your app must be reachable only through
the proxy. In nginx:

```nginx
proxy_set_header Host $http_host; # with the port, if there is one
proxy_set_header X-Forwarded-Host $http_host;
proxy_set_header X-Forwarded-Proto $scheme; # what `req.secure` in Express goes by
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $remote_addr; # the one Express reads
client_max_body_size 3m; # Meta's webhooks can be that large
```

| Framework | `client`                                                     |
| --------- | ------------------------------------------------------------ |
| Express   | `req.ip ?? ''`, after `app.set('trust proxy', …)`, see below |
| Nuxt      | `getRequestHeader(event, 'x-real-ip') ?? ''`                 |
| Next.js   | `(await headers()).get('x-real-ip') ?? ''`                   |

Express has to know its proxy: `'loopback'` when both run on one machine, `'loopback, uniquelocal'` when either runs in
a container. **Check it once** on your real site: the address you store or log must be your own, not `127.0.0.1` or
`172.…`.

On your own computer there is no proxy, so the last two give `''` and all share one limit. That is fine there.

## Express

```ts
import { nodeHandler } from 'whatsapp-otp-kit/node'

app.use(nodeHandler(otp)) // before express.json()
app.use(express.json())
```

If parsers have to come first, keep the bytes they read. Both forms are needed: JSON from Meta, and the dashboard's own.

```ts
import type { IncomingMessage } from 'node:http'

const raw = new WeakMap<IncomingMessage, Buffer>()
const verify = (req: IncomingMessage, _res: unknown, bytes: Buffer) => void raw.set(req, bytes)

app.use(express.json({ limit: '3mb', verify }))
app.use(express.urlencoded({ extended: false, verify }))
app.use(nodeHandler(otp, { rawBody: req => raw.get(req) }))
```

## Nuxt

Nuxt imports `otp` and `toWebRequest` by itself:

```ts
// server/utils/otp.ts
import { createTestWhatsAppOtp } from 'whatsapp-otp-kit/testing'

export const otp = createTestWhatsAppOtp({ onCode: ({ to, code }) => console.log(to, code) }) // later, the real one
```

```ts
// server/routes/whatsapp-otp/[...].ts
export default defineEventHandler(event => otp.handler(toWebRequest(event)))
```

```ts
// server/plugins/otp.ts
export default defineNitroPlugin(nitro => {
  void otp.ready() // a wrong path or secret shows at the start
  nitro.hooks.hook('close', () => otp.close())
})
```

## Next.js, self-hosted

```ts
// lib/otp.ts: created on first use, because `next build` loads this file without your secrets
import { createWhatsAppOtp, type WhatsAppOtp, type WhatsAppOtpOptions } from 'whatsapp-otp-kit'

const optionsOf = (): WhatsAppOtpOptions => ({
  // the same options as in the README
})
const shared = globalThis as typeof globalThis & { whatsAppOtp?: WhatsAppOtp }

export const otp = () => (shared.whatsAppOtp ??= createWhatsAppOtp(optionsOf()))
```

```ts
// app/whatsapp-otp/[...path]/route.ts
import { otp } from '@/lib/otp'

const handle = (request: Request) => otp().handler(request)
export { handle as GET, handle as POST }
```

```ts
// instrumentation.ts: a wrong path or secret stops the start
export const register = async () => {
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('@/lib/otp')).otp().ready()
}
```

## Anything else

Whatever gives you a standard `Request` and takes a `Response` works: `otp.handler(request)`. For a plain Node server
use `nodeHandler`, which answers 404 to what is not its own, or calls `next` when you give it one.
