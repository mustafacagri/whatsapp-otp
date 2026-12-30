# Running in production

## The database

It is one SQLite file, `./data/whatsapp-otp.sqlite` unless you set `database`. It must survive a new release of your
app, so in Docker put it on a volume. A network disk does not lock SQLite files reliably: use a local one.

Any number of processes on one machine can share the file. Several machines cannot.

**To back it up,** do not copy the file while your app runs, because the newest rows are in the `-wal` file beside it.
Save this as `backup.mjs`. It makes a complete copy at any time, and fails if the file is not one of this package:

```js
import { linkSync, mkdtempDisposableSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

const [from, to] = process.argv.slice(2)

if (!to) throw new Error('Name a new file for the copy')

process.umask(0o077) // the copy is for your eyes only, like the original

using db = new DatabaseSync(from, { readOnly: true })

const { application_id: owner } = db.prepare('PRAGMA application_id').get()

if (owner !== 0x776f7470) throw new Error('This is not a database of whatsapp-otp-kit')

using folder = mkdtempDisposableSync(`${to}-`)
const unfinished = `${folder.path}/copy`

db.prepare('VACUUM INTO ?').run(unfinished)
linkSync(unfinished, to) // fails when there is such a file already
```

```sh
node backup.mjs data/whatsapp-otp.sqlite "backup-$(date +%F-%H%M).sqlite"
```

**To restore it,** stop your app, move the database and its `-wal` and `-shm` files away, and put the copy in its place.
The app then knows only what the copy knew, so mind two things:

- **Wait until the copy is at least five minutes old** before you start the app. A code that was open in it, and used
  since, would work a second time.
- **No limit counts what was sent since,** and settings changed since are gone. Open the dashboard first: stop sending
  there until the next day in UTC, or lower the daily limit there. A limit in your code does not help if the dashboard
  has its own.

Keep `secret` somewhere else. A copy also keeps what you erase later, so delete old ones. Tools that follow the `-wal`
file, such as Litestream, do not work here: the package empties that file itself, so that erased rows do not stay in it.

## The first start

Call `await otp.ready()` before you listen. A wrong secret or permission, or a folder that cannot be made, then stops
the start, and not your first visitor. A new file name is no error, only an empty database: if limits and history are
gone, look at `database` first.

## Stopping

A send may be waiting for Meta's answer. Stop taking requests, then let it finish. `server.close()` alone keeps serving
browsers and proxies that hold their connection open, so close those as they fall idle:

```ts
const stop = () => {
  const idle = setInterval(() => server.closeIdleConnections(), 100)

  server.close(() => {
    clearInterval(idle)
    otp.close()
  })
}

process.once('SIGTERM', stop) // Docker, systemd
process.once('SIGINT', stop) // PM2, Ctrl+C
```

`close()` waits for the calls and requests in progress, but not for your own `onProblem`: if that does something slow,
wait for it yourself. A send waits for Meta up to `timeoutMs`, 15 seconds by default; requests that are still arriving
and a busy database can take longer. With that default, give it 30 seconds before your process manager kills it:
`stop_grace_period: 30s` in Docker Compose, `kill_timeout: 30000` in PM2. Their own values are 10 and 1.6 seconds.

If the process is killed all the same, the database stays whole. A send that was cut off shows as `unknown`, and that
visitor has no `token` yet, so they ask again after the pause. To save them that, keep a random `requestId` in the
session before you call `start`, and repeat the same call with it: they get their `token`, and can enter the code if it
arrived or ask for another. [Nuxt and Next.js](frameworks.md) have their own place for `ready()`, and Nuxt for
`close()`.

## From Meta's test number to your own

The file belongs to one `phoneNumberId` and one `secret`, and refuses others with `DATABASE_MISMATCH`. Name another file
when you move to your real number, or when a secret has leaked. The new file starts empty: open codes end, limits start
again and the history stays in the old one.

## How much it can take

A request to send or check a code takes a few milliseconds, besides waiting for Meta. Reports are read on the same
thread, so your app answers nobody else meanwhile. With 1,000 codes a day, a dashboard page needs about a quarter of a
second for 30 days and more than a second for a year. If you have many more, set a shorter `historyDays`.

## What to watch

- `onProblem` tells you what Meta complains about, such as the token, the payment or the template, and when the daily
  limit is near. Send it to where you will see it.
- `await otp.health()` is for your own monitoring. Its `lastFailure` also has what `onProblem` does not hear of, such as
  a network that is down.
- `list({ reported: true })` finds the people who said that they did not ask for a code.
