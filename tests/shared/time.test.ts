import { describe, expect, it } from 'vitest'
import { daysBetween, HOUR_MS, HOURS_PER_DAY, localToday, type Day } from '../../src/shared/time.ts'
import { BERLIN } from '../helpers/fixtures.ts'

const HAVANA = 'America/Havana'
const SPRING_DAY_HOURS = 23
const AUTUMN_DAY_HOURS = 25

/** The local day in which `at` falls. */
const dayOf = (at: number, zone: string): Day | undefined => {
  const today = localToday(at, zone)

  return daysBetween(today, today, zone)[0]
}

describe('a local day', () => {
  it.each([
    ['2026-03-29T12:00:00Z', BERLIN, SPRING_DAY_HOURS, '2026-03-29'],
    ['2026-10-25T12:00:00Z', BERLIN, AUTUMN_DAY_HOURS, '2026-10-25'],
    ['2026-12-26T22:30:00Z', 'Europe/Istanbul', HOURS_PER_DAY, '2026-12-27']
  ])('at %s in %s has %i hours', (at, zone, hours, day) => {
    const today = dayOf(Date.parse(at), zone)

    expect(((today?.to ?? 0) - (today?.from ?? 0)) / HOUR_MS).toBe(hours)
    expect(today?.day).toBe(day)
  })

  it.each([
    ['America/Santiago', '2026-09-06'],
    [HAVANA, '2026-03-08'],
    ['Asia/Amman', '2021-10-29'],
    [HAVANA, '2026-11-01']
  ])('begins where its date begins, though midnight is skipped or comes twice: %s %s', (zone, day) => {
    const found = dayOf(Date.parse(`${day}T18:00:00Z`), zone)

    const dateAt = (at: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(at)

    const from = found?.from ?? 0

    expect(found?.day).toBe(day)
    expect(dateAt(from)).toBe(day)
    expect(dateAt(from - 1)).not.toBe(day)
  })
})
