import express from 'express'
import { BLOCK_REASON, CHECK_REASON, DISPATCH_STATUS, StorageBusyError } from 'whatsapp-otp-kit'
import { nodeHandler } from 'whatsapp-otp-kit/node'
import { otp } from './otp.js'
import { codePage, phonePage, welcomePage } from './pages.js'

const COOKIE = 'verification'
const SECONDS_PER_MINUTE = 60
const IDLE_CHECK_MS = 100
const COOKIE_OPTIONS = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' }
const LOOPBACK = '127.0.0.1'

/** While developing, nobody else on the network may connect. */
const HOST = process.env.NODE_ENV === 'development' ? LOOPBACK : process.env.HOST || LOOPBACK
const DEFAULT_PORT = 3000
const STATUS = { BAD_REQUEST: 400, FORBIDDEN: 403, TOO_MANY_REQUESTS: 429, UNAVAILABLE: 503 }
const ENDED = 'That code has ended. Ask for a new one.'

const RESENT = {
  [DISPATCH_STATUS.ACCEPTED]: 'We sent the same code again.',
  [DISPATCH_STATUS.UNKNOWN]: 'We tried to send the same code again. It may take a moment.'
}

const REFUSED = {
  [BLOCK_REASON.INVALID_NUMBER]: 'Please start with + and your country code, such as +90.',
  [BLOCK_REASON.CALLING_CODE]: 'We do not send codes to this country.',
  [BLOCK_REASON.PAUSED]: 'We are not sending codes right now. Please try again later.'
}

const app = express()

app.disable('x-powered-by')

// `req.ip` must be the visitor. Behind a proxy on this machine or in a container beside it, its address is a private one:
if (process.env.BEHIND_PROXY === 'yes') app.set('trust proxy', 'loopback, uniquelocal')

app.use(nodeHandler(otp)) // the dashboard and the webhook, before any body parser

app.use(express.urlencoded({ extended: false, limit: '4kb' }))

/** Another site must not make its visitors ask for codes here, at your cost. Every current browser sends this header. */
app.use((req, res, next) => {
  if (req.method === 'POST' && req.get('sec-fetch-site') !== 'same-origin') res.sendStatus(STATUS.FORBIDDEN)
  else next()
})

const TOKEN = new RegExp(String.raw`(?:^|; )${COOKIE}=([\w-]+)`)

/** The token of the visitor's open code. It lives in a cookie that scripts cannot read. */
const tokenOf = req => TOKEN.exec(req.headers.cookie ?? '')?.[1] ?? ''

const minutes = seconds => `${Math.ceil(seconds / SECONDS_PER_MINUTE)} min`

app.get('/', (_req, res) => res.send(phonePage()))

app.post('/code', async (req, res) => {
  const phone = String(req.body?.phone ?? '').trim()

  if (phone === '') {
    res.status(STATUS.BAD_REQUEST).send(phonePage('Please type your number with its country code.'))

    return
  }

  const sent = await otp.start({ to: phone, client: req.ip ?? '' })

  if (sent.canEnterCode) {
    res.cookie(COOKIE, sent.token, COOKIE_OPTIONS).send(codePage({ waitSeconds: sent.retryAfterSeconds }))
  } else if (sent.status === DISPATCH_STATUS.LIMITED) {
    res.status(STATUS.TOO_MANY_REQUESTS).send(phonePage(`Please try again in ${minutes(sent.retryAfterSeconds)}.`))
  } else {
    res
      .status(STATUS.BAD_REQUEST)
      .send(
        phonePage(
          REFUSED[sent.reason] ??
            'We could not send a code. Is this number on WhatsApp? If it is, please try again later.'
        )
      )
  }
})

/** What to tell about a second message, and when a third is possible. */
const noteOn = sent => {
  if (sent.status === DISPATCH_STATUS.LIMITED) return { waitSeconds: sent.retryAfterSeconds }

  if (sent.status === DISPATCH_STATUS.TOO_LATE)
    return { message: 'This code ends in a few seconds. Then ask for a new one.' }

  return {
    message:
      RESENT[sent.status] ?? REFUSED[sent.reason] ?? 'Sending it again failed. An earlier message may still arrive.',
    waitSeconds: sent.retryAfterSeconds
  }
}

app.post('/code/again', async (req, res) => {
  const sent = await otp.resend({ token: tokenOf(req), client: req.ip ?? '' })

  // The first message may still arrive, so the code field stays as long as its code works.
  if (sent.canEnterCode) res.send(codePage(noteOn(sent)))
  else res.send(phonePage(ENDED))
})

app.post('/number/change', async (req, res) => {
  await otp.cancel({ token: tokenOf(req) })
  res.clearCookie(COOKIE, COOKIE_OPTIONS).send(phonePage())
})

app.post('/check', async (req, res) => {
  const result = await otp.check({ token: tokenOf(req), code: String(req.body?.code ?? '') })

  if (result.verified) {
    // Sign the person in here. `result.to` is the number that was proven; never trust one from a form.
    res.clearCookie(COOKIE, COOKIE_OPTIONS).send(welcomePage(result.to))
  } else if (result.reason === CHECK_REASON.WRONG_CODE) {
    res.send(codePage({ message: `That is not the code. Attempts left: ${result.attemptsLeft}` }))
  } else {
    res.send(phonePage(ENDED))
  }
})

/** Another process keeps the database busy, which passes. */
app.use((error, _req, res, next) => {
  if (error instanceof StorageBusyError)
    res.status(STATUS.UNAVAILABLE).set('retry-after', error.retryAfterSeconds).send('Please go back and try again.')
  else next(error)
})

// A wrong secret or permission stops the start, and not your first visitor.
await otp.ready()

// By default only this machine can connect, so visitors come through your HTTPS proxy and nobody can go around it.
const server = app.listen(Number(process.env.PORT || DEFAULT_PORT), HOST, error => {
  if (error) throw error

  const { port } = server.address()

  console.log(`http://localhost:${port}  dashboard: http://localhost:${port}${otp.basePath}/panel`)
})

/** Finishes what is in progress. Browsers and proxies keep connections open, so those are closed as they fall idle. */
const stop = () => {
  const idle = setInterval(() => server.closeIdleConnections(), IDLE_CHECK_MS)

  server.close(() => {
    clearInterval(idle)
    otp.close()
  })
}

process.once('SIGTERM', stop)

process.once('SIGINT', stop)
