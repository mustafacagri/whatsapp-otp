# Sign-in with Express

Ask for a code, send it again, change the number, check it: everything a sign-in page needs.

```sh
cd examples/express
npm install
npm run dev      # sends nothing: codes appear in this terminal
```

Open http://localhost:3000, and the dashboard at http://localhost:3000/whatsapp-otp/panel with the password
`only-for-development`. For real messages, fill in a `.env` in this folder as in [Set up Meta](../../docs/setup.md) and
use `npm start`. It listens on this machine only, unless you set `HOST`: put an HTTPS proxy such as Caddy or nginx in
front and set `BEHIND_PROXY=yes`, so that each visitor gets their own limit.
