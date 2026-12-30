import type { ValueOf } from '../shared/constants.ts'

/** For a value Meta left out. */
export const UNKNOWN = 'UNKNOWN'
export const CHECK_STATUS = { OK: 'OK', FAILED: 'FAILED', WAITING: 'WAITING', SKIPPED: 'SKIPPED' } as const

/** One line of a report. */
export interface Check {
  status: ValueOf<typeof CHECK_STATUS>
  message: string
}

export const ok = (message: string): Check => ({ status: CHECK_STATUS.OK, message })

export const failed = (message: string): Check => ({ status: CHECK_STATUS.FAILED, message })

export const waiting = (message: string): Check => ({ status: CHECK_STATUS.WAITING, message })

export const skipped = (message: string): Check => ({ status: CHECK_STATUS.SKIPPED, message })
