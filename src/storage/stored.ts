import { bytesIn, bytesOrNullIn, numberIn, numberOrNullIn, textIn, textOrNullIn, type Row } from './database.ts'
import { COLUMN } from './schema.ts'

/** A verification as it is stored, read once, so that no other code meets a column. */
export interface StoredVerification {
  rowId: string
  phoneMac: Uint8Array
  /** The encrypted number, kept only while the code is open. */
  phoneBox: Uint8Array | null
  purpose: string
  ref: string | null
  template: string
  language: string
  /** The same when the application chose it, `null` when it took the usual one. */
  chosenLanguage: string | null
  expiresAt: number
  misses: number
  verifiedAt: number | null
  reportedAt: number | null
  cancelledAt: number | null
}

export const storedOf = (row: Row): StoredVerification => ({
  rowId: textIn(row, COLUMN.ROW_ID),
  phoneMac: bytesIn(row, COLUMN.PHONE_MAC),
  phoneBox: bytesOrNullIn(row, COLUMN.PHONE_BOX),
  purpose: textIn(row, COLUMN.PURPOSE),
  ref: textOrNullIn(row, COLUMN.REF),
  template: textIn(row, COLUMN.TEMPLATE),
  language: textIn(row, COLUMN.LANGUAGE),
  chosenLanguage: textOrNullIn(row, COLUMN.CHOSEN_LANGUAGE),
  expiresAt: numberIn(row, COLUMN.EXPIRES),
  misses: numberIn(row, COLUMN.MISSES),
  verifiedAt: numberOrNullIn(row, COLUMN.VERIFIED_AT),
  reportedAt: numberOrNullIn(row, COLUMN.REPORTED_AT),
  cancelledAt: numberOrNullIn(row, COLUMN.CANCELLED_AT)
})
