import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ENCODING } from '../../src/shared/constants.ts'

const GUIDES = [
  'README.md',
  'docs/dashboard.md',
  'docs/frameworks.md',
  'docs/production.md',
  'docs/reference.md',
  'docs/setup.md'
]

/** Every way to ask for a code. */
const CALLS = /otp\.(?:start|resend|startInbound)\(\{.*?\}\)/gs
const METHODS = 3
const NAMES_CLIENT = /\bclient\s*[:,}]/

describe('the README and the guides', () => {
  it('pass `client`, without which nothing is sent', () => {
    const guides = GUIDES.map(file => readFileSync(path.join(import.meta.dirname, '../..', file), ENCODING.UTF8)).join(
      '\n'
    )

    const calls = guides.match(CALLS) ?? []

    expect(new Set(calls.map(call => call.split('(', 1)[0])).size).toBe(METHODS)

    expect(calls.filter(call => !NAMES_CLIENT.test(call))).toEqual([])
  })
})
