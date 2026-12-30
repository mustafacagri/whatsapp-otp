import { CALLING_PROBLEM, SENDING } from '../meta/vocabulary.ts'
import { codeOf, isRecord, records, text, type Json } from '../shared/guards.ts'
import { failed, ok, skipped, UNKNOWN, type Check } from './check.ts'

/** What Meta gives as the cause, with its advice. */
const reasonOf = ({ error_description: description, possible_solution: solution }: Json): string =>
  [text(description), text(solution)].filter(Boolean).join(' ')

/** Problems with calls stand in the same list, and say nothing about messages. */
const isAboutMessages = ({ error_code: code }: Json): boolean => !CALLING_PROBLEM.test(codeOf(code) ?? '')

/** What is wrong, then what Meta only remarks, such as a display name still under review. */
const reasonsIn = ({ errors, additional_info: remarks }: Json): string[] => [
  ...records(errors).filter(isAboutMessages).map(reasonOf),
  ...(Array.isArray(remarks) ? remarks.map(remark => text(remark) ?? '') : [])
]

/** The reasons of everything between the business and the number that is in this state. */
const reasonsFor = (entities: readonly Json[], state: string): string[] =>
  entities
    .filter(({ can_send_message: sending }) => sending === state)
    .flatMap(reasonsIn)
    .filter(Boolean)

/** The verdict alone, for when nothing in between explains it. */
const verdictOn = (state: string | undefined): Check => {
  switch (state) {
    case SENDING.AVAILABLE: {
      return ok('Meta lets this account send')
    }

    case SENDING.BLOCKED: {
      return failed('Meta blocks sending and does not say why; look in WhatsApp Manager')
    }

    default: {
      return skipped(`Meta calls sending ${state ?? UNKNOWN}`)
    }
  }
}

/** Meta's own answer to whether messages can go out. A block and a limit can stand side by side. */
export const checkHealth = ({ health_status: health }: Json): Check[] => {
  if (!isRecord(health)) return [skipped('Meta did not say whether this account can send')]

  const entities = records(health.entities)
  const verdict = text(health.can_send_message)
  const blocks = reasonsFor(entities, SENDING.BLOCKED).map(reason => failed(`Meta blocks sending: ${reason}`))
  const limits = reasonsFor(entities, SENDING.LIMITED).map(reason => skipped(`Meta limits sending: ${reason}`))
  const reasons = [...blocks, ...limits]

  // A limit that is explained must not hide a block that is not.
  const isUnexplained = reasons.length === 0 || (verdict === SENDING.BLOCKED && blocks.length === 0)

  return isUnexplained ? [verdictOn(verdict), ...reasons] : reasons
}
