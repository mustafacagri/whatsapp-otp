# Security

## Reporting a vulnerability

Please report it privately: on this repository's **Security** tab, choose **Report a vulnerability**. Do not open a
public issue. Say what an attacker can do and how, with a small example if you can. You should hear back within a week.

Only the latest version gets fixes.

## What this package protects against

- **A leaked database file.** Codes are never stored. Numbers are encrypted while a code is open and removed as soon as
  it is used, cancelled, reported or exhausted; a cleanup every minute does the same for codes that expired. For the
  limits and look-ups, numbers, clients and their networks, request ids, verification tokens and message ids are also
  kept as keyed digests. The rest is readable: the last four digits, your `ref`, purpose, template, language, results
  and times.
- **Guessing.** A code has 6 digits, 5 minutes and 5 attempts, so each code allows five guesses in a million. With the
  default limits a number gets at most 10 sends in any 24 hours, resent and refused ones included.
- **A code that the page shows.** With the method `inbound`, the visitor sends the code from WhatsApp, and only a
  message that Meta signed, from the number in question, counts. Typing that code proves nothing. The whole message has
  to be the one your site wrote, so what it confirms stands in front of whoever sends it.
- **Bill abuse.** `dailySendLimit` is required for sending and counts every send, across processes that share the file.
- **Forged webhooks.** Every event must carry Meta's signature over its raw bytes.
- **A public dashboard.** It does not exist without a `password` or your own `authorize`, and nothing is read before
  that agrees. Its forms are taken only from its own pages.

## What it cannot protect against

- **A leaked `secret`** together with the database, so keep it out of the backups: open codes can then be computed, the
  numbers of open codes read, and every other number found by trying numbers against its digest.
- **A leaked access token**, which lets its holder send as you without this package.
- **Somebody using up another person's limits** by requesting codes for their number, and so locking them out for the
  hour or, with patience, for the day. `limits` moves the balance between that and unwanted messages.
- **A person who hands their code over**, or is talked into sending somebody else's to you, or whose WhatsApp account
  has been taken.
- **Repeated password attempts** on the dashboard. They are not slowed down, because that would also lock you out. Use a
  long random password, limit attempts in your proxy, or use your own sign-in.
- **Whoever may open the dashboard** can also raise limits there, unless you set `editable: false`.

## In detail

- Signing in to the dashboard sets an `HttpOnly` cookie. Signing out removes the cookie from that browser only.
- The cleanup also deletes rows older than `historyDays` (two years unless you set it). Every day of that time is kept
  whole, so some rows of the day before can stay a little longer. It works in batches, once your app has used the
  package; a stopped app cleans nothing.
- Erased and forgotten records are also overwritten in the database file. While another process uses the file, copies
  can stay in the `-wal` file beside it until a later cleanup.
- A code sent over WhatsApp proves control of a WhatsApp account, which can outlive the SIM card. Do not make it the
  only factor for high-value actions.
