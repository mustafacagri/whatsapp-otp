import { assertObjects, assertText, assertValid } from '../shared/assert.ts'
import type { Template } from '../types.ts'

const LANGUAGE = /^[a-z]{2,3}(?:_[A-Za-z]{2,4})?$/

/** As Meta names templates. */
const TEMPLATE_NAME = /^[a-z0-9_]{1,512}$/

export const languageOf = (language: string): string => {
  assertText({ language })
  assertValid(LANGUAGE.test(language), `\`language\` must be a Meta language code such as tr or en_US, not ${language}`)

  return language
}

export const templateNameOf = (name: string): string => {
  assertText({ template: name })
  assertValid(TEMPLATE_NAME.test(name), `A template name has only a-z, 0-9 and _, unlike ${name}`)

  return name
}

export const templateOf = (template: Template | null | undefined): Template => {
  assertObjects({ template })

  const { name = '', language = '' }: Partial<Template> = template ?? {}

  return { name: templateNameOf(name), language: languageOf(language) }
}
