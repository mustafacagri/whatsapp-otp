const page = body => `<!doctype html>
<html lang="en">
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Sign in</title>
  <main>${body}</main>
</html>`

const note = message => (message ? `<p role="status">${message}</p>` : '')

export const phonePage = message =>
  page(`${note(message)}
  <form method="post" action="/code">
    <label>Phone, with country code <input name="phone" type="tel" autocomplete="tel" required /></label>
    <button>Send me a code on WhatsApp</button>
  </form>`)

const waitNote = seconds => (seconds > 0 ? `possible in ${seconds} seconds` : '')

export const codePage = ({ message, waitSeconds = 0 } = {}) =>
  page(`${note(message)}
  <form method="post" action="/check">
    <label>Code
      <input name="code" inputmode="numeric" autocomplete="one-time-code" required autofocus />
    </label>
    <button>Continue</button>
  </form>
  <p>Nothing arrived? Check the number, and that it is on WhatsApp.</p>
  <form method="post" action="/number/change"><button>Change number</button></form>
  <form method="post" action="/code/again"><button>Send again</button>
    ${waitNote(waitSeconds)}</form>`)

export const welcomePage = phone => page(`<h1>Signed in as ${phone}</h1>`)
