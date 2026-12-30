import { describe, expect, it } from 'vitest'
import { ENCODING } from '../../src/shared/constants.ts'
import { Keys } from '../../src/storage/keys.ts'
import { OTHER_SECRET, PHONE, SECRET } from '../helpers/fixtures.ts'

const ROW_ID = 'row'
const OTHER_ROW_ID = 'other row'
const keys = new Keys(SECRET)

describe('a sealed number', () => {
  it('looks different each time, and opens to the same number', () => {
    const [one, other] = [keys.seal(ROW_ID, PHONE), keys.seal(ROW_ID, PHONE)]

    expect(one).not.toEqual(other)
    expect([one, other].map(box => keys.open(ROW_ID, box))).toEqual([PHONE, PHONE])
  })

  it('opens neither in another row nor with another secret', () => {
    const box = keys.seal(ROW_ID, PHONE)
    const other = new Keys(OTHER_SECRET)

    expect(() => keys.open(OTHER_ROW_ID, box)).toThrow()
    expect(() => other.open(ROW_ID, box)).toThrow()
  })

  it('does not open when any byte of it was changed', () => {
    const box = keys.seal(ROW_ID, PHONE)

    for (const index of box.keys()) {
      const changed = Buffer.from(box)

      changed[index] = (changed[index] ?? 0) ^ 1
      expect(() => keys.open(ROW_ID, changed)).toThrow()
    }
  })
})

describe('a secret', () => {
  it('is the same in hex and in base64', () => {
    const base64 = Buffer.from(SECRET, ENCODING.HEX).toString(ENCODING.BASE64)

    expect(new Keys(base64).open(ROW_ID, keys.seal(ROW_ID, PHONE))).toBe(PHONE)
  })

  it.each(['', `${SECRET}a`, `${SECRET}!`, 'YWJj'])('is refused as %j', secret => {
    expect(() => new Keys(secret)).toThrow('`secret`')
  })
})
