import { describe, expect, it } from 'vitest'
import { wholePercent } from '../../src/shared/numbers.ts'

describe('a share in whole percent', () => {
  it.each([
    { part: 29, whole: 200, percent: 15 },
    { part: -29, whole: 200, percent: -15 },
    { part: 1, whole: 3, percent: 33 },
    { part: 2, whole: 3, percent: 67 }
  ])('of $part in $whole is $percent', ({ part, whole, percent }) => {
    expect(wholePercent(part, whole)).toBe(percent)
  })
})
