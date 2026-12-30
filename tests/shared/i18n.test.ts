import { describe, expect, it } from 'vitest'
import { DEMO_TEXTS } from '../../src/demo/texts.ts'
import { PANEL_MESSAGES, panelMessages } from '../../src/index.ts'
import { hasLooseBrace, placeholdersIn, translator } from '../../src/shared/i18n.ts'
import { WEEKDAYS } from '../../src/shared/time.ts'
import { liveOtp, OPEN_PANEL, panelPageOf } from '../helpers/support.ts'

const SOURCE = { greeting: 'Hello {name}, {count} new' } as const
const POLISH = 'pl'
const LAST_DAYS_KEY = 'period.last'

const placeholdersOf = (texts: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, new Set(placeholdersIn(text))]))

describe('a built-in language', () => {
  it.each([
    ['dashboard', PANEL_MESSAGES],
    ['demo site', DEMO_TEXTS]
  ])('of the %s uses every placeholder of the English texts', (_name, { en, tr }) => {
    expect(placeholdersOf(tr)).toEqual(placeholdersOf(en))
    expect([...Object.values(en), ...Object.values(tr)].filter(hasLooseBrace)).toEqual([])
  })
})

describe('a text', () => {
  it('has no placeholder without a name', () => {
    expect(hasLooseBrace('{}')).toBe(true)
  })

  it('writes numbers the way its language does, and values as they are', () => {
    const say = translator<typeof SOURCE>('de', SOURCE)

    expect(say('greeting', { name: '{count}', count: 1234 })).toBe('Hello {count}, 1.234 new')
  })

  it('can be a function, for languages with several plural forms', async () => {
    const rules = new Intl.PluralRules(POLISH)

    const polish = panelMessages({
      [LAST_DAYS_KEY]: ({ days }) => (rules.select(Number(days)) === 'many' ? `${days} dni` : `${days} dzień`)
    })

    const { otp } = liveOtp({ panel: { ...OPEN_PANEL, locale: POLISH, messages: { [POLISH]: polish } } })

    await expect(panelPageOf(otp)).resolves.toContain(`${WEEKDAYS} dni`)
  })

  it('does not compile with an unknown key or placeholder', () => {
    // @ts-expect-error the English text has no {hours}
    expect(panelMessages({ [LAST_DAYS_KEY]: '{hours} Stunden' })).toHaveProperty(LAST_DAYS_KEY)
    // @ts-expect-error there is no such text
    expect(panelMessages({ titel: 'x' })).toHaveProperty('titel')
  })
})
