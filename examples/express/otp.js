import { createWhatsAppOtp } from 'whatsapp-otp-kit'

const { env } = process

/** Only while developing. The real one comes from the environment and is never in the code. */
const DEVELOPMENT_PHRASE = 'only-for-development'

/** The first of the template's languages, as `whatsapp-otp-kit setup` reads them too. */
const defaultLanguage = () =>
  (env.WHATSAPP_OTP_LANGUAGES ?? '')
    .split(',')
    .map(language => language.trim())
    .find(Boolean)

/** Real messages with your Meta account, or codes in the terminal while you develop. */
const create = async () => {
  if (env.NODE_ENV === 'development') {
    const { createTestWhatsAppOtp } = await import('whatsapp-otp-kit/testing')

    return createTestWhatsAppOtp({
      onCode: ({ to, code }) => console.log(`Code for ${to}: ${code}`),
      panel: { password: DEVELOPMENT_PHRASE }
    })
  }

  return createWhatsAppOtp({
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
    accessToken: env.WHATSAPP_ACCESS_TOKEN,
    secret: env.WHATSAPP_OTP_SECRET,
    template: { name: env.WHATSAPP_OTP_TEMPLATE, language: defaultLanguage() },
    dailySendLimit: 500,
    panel: { password: env.WHATSAPP_OTP_PANEL_PASSWORD }
  })
}

export const otp = await create()
