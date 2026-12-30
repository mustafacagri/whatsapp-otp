import { BUSY_RETRY_SECONDS, ERROR_CODE, type METHOD, type ValueOf } from './constants.ts'

/** A failure of this package that a caller may want to tell apart, by its `code`. */
export class WhatsAppOtpError extends Error {
  override readonly name: string = 'WhatsAppOtpError'
  readonly code: ValueOf<typeof ERROR_CODE>

  constructor(code: ValueOf<typeof ERROR_CODE>, message: string) {
    super(message)
    this.code = code
  }
}

/** Another process kept the database locked. Nothing was sent, though a send may already count against a limit; try again shortly. */
export class StorageBusyError extends WhatsAppOtpError {
  override readonly name = 'StorageBusyError'
  readonly retryAfterSeconds = BUSY_RETRY_SECONDS

  constructor() {
    super(ERROR_CODE.STORAGE_BUSY, 'The WhatsApp OTP database is busy')
  }
}

export const methodOffError = (method: ValueOf<typeof METHOD>): WhatsAppOtpError =>
  new WhatsAppOtpError(ERROR_CODE.METHOD_OFF, `This needs \`${method}\` in the \`methods\` option`)

export const closedError = (): WhatsAppOtpError =>
  new WhatsAppOtpError(ERROR_CODE.CLOSED, 'This WhatsApp OTP instance is closed')
