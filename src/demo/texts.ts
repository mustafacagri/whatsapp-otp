import type { PanelMessages } from '../panel/translate.ts'
import { translationsOf, translator, type TranslateOf, type Translation } from '../shared/i18n.ts'

/** Texts of the demo site, in the languages the dashboard speaks. */
const en = {
  shop: 'Your site',
  demo: 'Demo: everything runs on this computer and nothing is sent.',
  'demo.signIn': 'Password of the demo: `{phrase}`',
  dashboard: 'Open the dashboard',
  'phone.title': 'Sign in',
  'phone.hint': 'Any mobile number works, and nothing is sent. One that ends in 00 plays a number without WhatsApp.',
  'phone.label': 'Phone number',
  'phone.button': 'Send me a code',
  'phone.invalid': 'Write the full number with its country code, such as +90 532 123 45 67.',
  'phone.refused': 'No message could be sent.',
  'code.title': 'Enter the code',
  'code.sentTo': 'Sent on WhatsApp to',
  'code.label': '{digits}-digit code',
  'code.button': 'Continue',
  'code.resend': 'Send again',
  'code.change': 'Change number',
  'code.tooLate': 'This code ends in a few seconds. Then ask for a new one.',
  'code.undelivered': 'The message did not arrive. Is this number on WhatsApp?',
  'code.wrong': 'Wrong code. Attempts left: {count}',
  'code.wait': 'You can ask again in {time}.',
  'code.again': 'The same code was sent again.',
  'code.ended': 'This code has ended. Ask for a new one.',
  'done.title': 'Signed in',
  'done.text': 'The code proved this number:',
  'done.next': 'You are now the first row in the dashboard.',
  'done.again': 'Start over',
  'device.waiting': 'The message will appear here',
  'device.message': 'is your verification code. For your security, do not share this code.',
  'device.copy': 'Copy code',
  call: 'What your server just did'
} as const

const tr = translationsOf<typeof en>()({
  shop: 'Senin siten',
  demo: 'Demo: her şey bu bilgisayarda çalışır, hiçbir mesaj gönderilmez.',
  'demo.signIn': 'Demo şifresi: `{phrase}`',
  dashboard: 'Paneli aç',
  'phone.title': 'Giriş yap',
  'phone.hint':
    'Her cep telefonu numarası olur, hiçbir şey gönderilmez. Sonu 00 olan, WhatsApp’ı olmayan bir numarayı canlandırır.',
  'phone.label': 'Telefon numarası',
  'phone.button': 'Bana kod gönder',
  'phone.invalid': 'Numarayı ülke koduyla yaz, örneğin +90 532 123 45 67.',
  'phone.refused': 'Mesaj gönderilemedi.',
  'code.title': 'Kodu gir',
  'code.sentTo': 'WhatsApp’tan şu numaraya gönderildi:',
  'code.label': '{digits} haneli kod',
  'code.button': 'Devam et',
  'code.resend': 'Yeniden gönder',
  'code.change': 'Numarayı değiştir',
  'code.tooLate': 'Bu kodun süresi birkaç saniye içinde doluyor. Sonra yenisini iste.',
  'code.undelivered': 'Mesaj ulaşmadı. Bu numara WhatsApp’ta mı?',
  'code.wrong': 'Kod yanlış. {count} deneme kaldı.',
  'code.wait': '{time} sonra yeniden isteyebilirsin.',
  'code.again': 'Aynı kod yeniden gönderildi.',
  'code.ended': 'Bu kod artık geçersiz. Yenisini iste.',
  'done.title': 'Giriş yapıldı',
  'done.text': 'Kod bu numarayı doğruladı:',
  'done.next': 'Artık panelin ilk satırında sen varsın.',
  'done.again': 'Baştan başla',
  'device.waiting': 'Mesaj burada görünecek',
  'device.message': 'doğrulama kodunuz. Güvenliğiniz için bu kodu paylaşmayın.',
  'device.copy': 'Kodu kopyala',
  call: 'Sunucunun az önce yaptığı'
}) satisfies Translation<typeof en>

export const DEMO_TEXTS = { en, tr } as const
const SIGN_IN_HINT = 'signIn.hint'

export type TranslateDemo = TranslateOf<typeof en>

export type DemoLanguage = keyof typeof DEMO_TEXTS

export const isDemoLanguage = (value: string): value is DemoLanguage => Object.hasOwn(DEMO_TEXTS, value)

export const DEMO_LANGUAGES = Object.keys(DEMO_TEXTS).filter(isDemoLanguage)

export const demoTranslator = (language: DemoLanguage): TranslateDemo =>
  translator<typeof en>(language, DEMO_TEXTS[language])

const dashboardTextsIn = (language: DemoLanguage, phrase: string): PanelMessages => {
  const t = demoTranslator(language)

  return { testMode: t('demo'), [SIGN_IN_HINT]: t('demo.signIn', { phrase }) }
}

/** What the dashboard says differently in the demo, by language. */
export const dashboardTexts = (phrase: string): Record<string, PanelMessages> =>
  Object.fromEntries(DEMO_LANGUAGES.map(language => [language, dashboardTextsIn(language, phrase)]))
