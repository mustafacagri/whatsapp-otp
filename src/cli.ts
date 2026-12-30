#!/usr/bin/env node
import { PACKAGE_NAME } from './shared/constants.ts'

/** As `engines` in package.json says. */
const OLDEST = { MAJOR: 24, MINOR: 15 } as const
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
const isNewEnough = major > OLDEST.MAJOR || (major === OLDEST.MAJOR && minor >= OLDEST.MINOR)

// The rest is loaded only now: an older Node stops at the first module it lacks, without saying what to do.
if (isNewEnough) await import('./cli/main.ts')
else {
  console.error(
    `${PACKAGE_NAME} needs Node ${OLDEST.MAJOR}.${OLDEST.MINOR} or newer, and this is ${process.versions.node}. Get it from https://nodejs.org`
  )

  process.exitCode = 1
}
