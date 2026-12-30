# Contributing

You need Node 24.15 or newer. `npm install --global corepack && corepack enable` gives you the right Yarn.

```sh
yarn install
yarn format # rewrites the files
yarn format:check
yarn lint
yarn typecheck
yarn coverage # runs every test
yarn build
```

`node src/cli.ts demo` opens the sign-in page and the dashboard with example data, without a build.

The last five must pass; CI runs them on Linux and macOS. The tests never contact Meta.

`tests/snapshots` holds what a release promises: the exported names, the tables and the request to Meta. If you change
one on purpose, run `yarn test --update` and read what it changed.

## Releasing

Change `version` in `package.json` and `CHANGELOG.md`, wait until CI has passed on `main`, then push a tag such as
`v1.0.1`. The release workflow runs the checks once more on Linux and publishes with provenance. It needs the package's
trusted publisher on npm to be this repository's `release.yml`. The very first version is published by hand, because npm
only offers that for a package that exists.

## What fits

- Fixes, with a test that fails without them.
- Languages for the dashboard: copy `src/panel/locales/tr.ts`, translate the values, keep the `{placeholders}` and add
  it to `PANEL_MESSAGES` in `src/panel/translate.ts`.
- For anything larger, open an issue first.

## What stays out

These keep the package small, and are not oversights:

- Other channels, such as SMS or email.
- Other databases than SQLite.
- Runtime dependencies.
- Browser JavaScript in the dashboard.
- Options that weaken a code: its length, lifetime and attempts are fixed.

## Style

The linter holds most of it: arrow functions, named constants instead of repeated words, blank lines around blocks. A
comment says why, not what.

Changing a table in `src/storage/schema.ts` after the first release also needs a new `SCHEMA_VERSION` and a step that
upgrades existing files.
