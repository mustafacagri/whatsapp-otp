import { PERCENT } from './constants.ts'

export const sumOf = (numbers: readonly number[]): number => numbers.reduce((sum, number) => sum + number, 0)

/** In whole percent, a half away from zero. Multiplied before it is divided, because 0.145 * 100 is less than 14.5. */
export const wholePercent = (part: number, whole: number): number =>
  Math.sign(part) * Math.round((Math.abs(part) * PERCENT) / whole)
