import { assertSenderId, createSender } from '../meta/sender.ts'
import { FIELDS, optionsOf } from '../options/input.ts'
import { methodsOf, type Context } from '../options/settings.ts'
import { assertValid } from '../shared/assert.ts'
import { METHOD, PACKAGE_NAME } from '../shared/constants.ts'
import { methodOffError } from '../shared/errors.ts'
import { IN_MEMORY } from '../storage/database.ts'
import type { WhatsAppOtp, WhatsAppOtpOptions } from '../types.ts'
import { createInstance } from './instance.ts'

/** For a site that sends nothing, which therefore needs no token. */
const sendNothing: Context['deliver'] = () => Promise.reject(methodOffError(METHOD.OUTBOUND))

const senderOf = (options: WhatsAppOtpOptions): Context['deliver'] => {
  const { phoneNumberId, accessToken = '', apiVersion, timeoutMs, fetch } = options
  const sender = createSender({ phoneNumberId, accessToken, apiVersion, timeoutMs, fetch })

  return ({ to, code, template, language, callbackData }) => sender.send({ to, code, template, language, callbackData })
}

/** An instance that sends through Meta. */
export const createLive = (options: WhatsAppOtpOptions): WhatsAppOtp => {
  assertSenderId(options.phoneNumberId)

  const sendsCodes = methodsOf(options.methods).includes(METHOD.OUTBOUND)
  const deliver = sendsCodes ? senderOf(options) : sendNothing

  return createInstance(options, { now: Date.now, deliver, isTesting: false })
}

/** Phone verification over WhatsApp. Create it once, on the server. */
export const createWhatsAppOtp = (options: WhatsAppOtpOptions): WhatsAppOtp => {
  // Read once, so that what was checked is what is used.
  const own = optionsOf(options, FIELDS.OPTIONS)

  // Limits that vanish with the process would not limit the bill.
  assertValid(own.database !== IN_MEMORY, `\`database\` must be a file; use ${PACKAGE_NAME}/testing in tests`)

  return createLive(own)
}
