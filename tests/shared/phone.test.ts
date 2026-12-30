import { describe, expect, it } from 'vitest'
import { parsePhone } from '../../src/shared/phone.ts'
import { FOREIGN_PHONE, PHONE } from '../helpers/fixtures.ts'

describe('a phone number', () => {
  it.each([
    ['+90 532 123 45 67', PHONE],
    ['\u202A+90 532 123 45 67\u202C', PHONE],
    ['+90\u2011532\u2013123\u00A045 67', PHONE],
    ['0090 532 123 45 67', PHONE],
    ['+90 (0) 532 123 45 67', PHONE],
    ['+49 0151 12345678', FOREIGN_PHONE],
    ['+39 06 1234 5678', '+390612345678'],
    ['000905321234567', null],
    ['', null],
    ['+90 (0) 0532 123 45 67', '+90005321234567'],
    ['05321234567', null],
    ['+90532123456789012', null]
  ])('is read from %s as %s', (input, expected) => {
    expect(parsePhone(input)).toBe(expected)
  })
})
