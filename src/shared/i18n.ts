const PLACEHOLDER = /\{([^{}]+)\}/g
const BRACE = /[{}]/

/** English texts, which also say which keys and which `{placeholders}` there are. */
type Source = Readonly<Record<string, string>>

/** The names between braces in a text, read from its type, so a forgotten value does not compile. */
export type Placeholder<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Placeholder<Rest>
  : never

type Value = number | string

type Values<Text extends string> = Readonly<Record<Placeholder<Text>, Value>>

/** A text, or a function where a language needs more, such as one of several plural forms. */
type Message<Text extends string = string> = string | ((values: Values<Text>) => string)

/** Every text of a source in another language. */
export type Translation<Texts extends Source> = { readonly [Key in keyof Texts]: Message<Texts[Key]> }

/** Some of the texts; one that is `undefined` counts as left out. */
export type PartialTranslation<Texts extends Source> = {
  readonly [Key in keyof Texts]?: Message<Texts[Key]> | undefined
}

/** Refuses a text that names a placeholder the original does not have. */
type Checked<Texts extends Source, Own> = {
  readonly [Key in keyof Own]: Key extends keyof Texts
    ? Own[Key] extends string
      ? Placeholder<Own[Key]> extends Placeholder<Texts[Key]>
        ? Own[Key]
        : never
      : Own[Key]
    : never
}

export type TranslateOf<Texts extends Source> = <Key extends keyof Texts>(
  key: Key,
  ...values: [Placeholder<Texts[Key]>] extends [never] ? [] : [Values<Texts[Key]>]
) => string

/** A function that takes translations of `Texts` and has the compiler check their keys and placeholders. */
export const translationsOf =
  <Texts extends Source>() =>
  <const Own extends PartialTranslation<Texts>>(own: Checked<Texts, Own> & Own): Own =>
    own

export const placeholdersIn = (text: string): string[] => text.match(PLACEHOLDER) ?? []

/** `{{days}}` would keep one pair of its braces. */
export const hasLooseBrace = (text: string): boolean => BRACE.test(text.replaceAll(PLACEHOLDER, ''))

/** Fills in texts of one language. Numbers are written the way `locale` writes them. */
export const translator =
  <Texts extends Source>(locale: string, messages: Translation<Texts>): TranslateOf<Texts> =>
  (key, ...[values]) => {
    const message = messages[key]
    const given = (values ?? {}) as Values<Texts[typeof key]>

    if (typeof message === 'function') return message(given)

    const known = new Map(Object.entries<Value>(given))

    return message.replaceAll(PLACEHOLDER, (placeholder, name: string) => {
      const value = known.get(name) ?? placeholder

      return typeof value === 'number' ? value.toLocaleString(locale) : value
    })
  }
