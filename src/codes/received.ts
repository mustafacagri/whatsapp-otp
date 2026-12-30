import { RECEIPT_STATUS } from '../shared/constants.ts'
import { sqlList } from '../storage/schema.ts'

/** The statuses of a message that arrived. */
export const ARRIVED: ReadonlySet<string> = new Set([RECEIPT_STATUS.DELIVERED, RECEIPT_STATUS.READ])

/** SQL that is true for a message `d` which Meta has reported one of the statuses for. */
const received = (...statuses: readonly string[]): string => `EXISTS (
  SELECT 1 FROM receipt r
  WHERE r.wamid_mac = d.wamid_mac AND r.status IN (${sqlList(statuses)}))`

export const DELIVERED = received(...ARRIVED)

/** A message that arrived after all has not failed. */
export const DELIVERY_FAILED = `(${received(RECEIPT_STATUS.FAILED)} AND NOT ${DELIVERED})`
