import { describe, expect, it } from 'vitest'
import { EXIT, runCommand } from '../../src/cli/commands.ts'
import { NOT_PERMITTED, SENDING } from '../../src/meta/vocabulary.ts'
import { COMMAND } from '../../src/shared/constants.ts'
import {
  ADD_PAYMENT,
  BOTH_TRANSLATIONS,
  CALLING,
  healthOf,
  NO_PAYMENT,
  NOT_VERIFIED,
  terminal
} from '../helpers/cli-support.ts'
import { META_ERROR, refused } from '../helpers/support.ts'

const NAME_IN_REVIEW = 'Your display name has not been approved yet.'

/** As Meta answered for a number of a few minutes old. */
const NEW_NUMBER = {
  health_status: {
    can_send_message: SENDING.LIMITED,
    entities: [
      {
        entity_type: 'PHONE_NUMBER',
        can_send_message: SENDING.LIMITED,
        errors: [{ error_code: 138_024, error_description: CALLING }],
        additional_info: [NAME_IN_REVIEW]
      }
    ]
  }
}

const examined = async (health: object) => {
  const { shell, output } = terminal(false, { templates: BOTH_TRANSLATIONS, health })
  const exitCode = await runCommand(COMMAND.DOCTOR, [], shell)

  return { exitCode, output: output() }
}

describe('an account Meta does not let create templates yet', () => {
  it('hears what is missing, and that verification comes first', async () => {
    const { shell, output } = terminal(true, {
      create: () => refused(Number(NOT_PERMITTED)),
      health: healthOf(SENDING.BLOCKED)
    })

    await expect(runCommand(COMMAND.SETUP, [], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain('verified business first')
    expect(output()).toContain(NOT_VERIFIED)
  })

  it('hears nothing about verification when another thing is wrong', async () => {
    const { shell, output } = terminal(true, { create: () => refused(META_ERROR.PAYMENT) })

    await expect(runCommand(COMMAND.SETUP, [], shell)).resolves.toBe(EXIT.FAILED)
    expect(output()).toContain('was not created')
    expect(output()).not.toContain('verified business')
  })
})

describe('whether Meta lets the account send', () => {
  it('fails with every reason Meta gives, and only those that stop sending', async () => {
    const { exitCode, output } = await examined(healthOf(SENDING.BLOCKED))

    expect(exitCode).toBe(EXIT.FAILED)
    expect(output).toContain(`Meta blocks sending: ${NO_PAYMENT} ${ADD_PAYMENT}`)
    expect(output).toContain(`Meta blocks sending: ${NOT_VERIFIED}`)
    expect(output).not.toContain(CALLING)
  })

  it('tells of a limit beside a block, as Meta answers once the profile is complete', async () => {
    const { exitCode, output } = await examined(healthOf(SENDING.BLOCKED, SENDING.LIMITED))

    expect(exitCode).toBe(EXIT.FAILED)
    expect(output).toContain(`Meta blocks sending: ${NO_PAYMENT}`)
    expect(output).toContain(`Meta limits sending: ${NOT_VERIFIED}`)
  })

  it('names a display name under review, and leaves out what is only about calls', async () => {
    const { exitCode, output } = await examined(NEW_NUMBER)

    expect(exitCode).toBe(EXIT.OK)
    expect(output).toContain(`Meta limits sending: ${NAME_IN_REVIEW}`)
    expect(output).not.toContain(CALLING)
  })

  it.each([
    ['no reason', {}],
    ['a limit as the only reason', NEW_NUMBER.health_status]
  ])('fails when everything is blocked with %s', async (_name, reasons) => {
    const { exitCode, output } = await examined({ health_status: { ...reasons, can_send_message: SENDING.BLOCKED } })

    expect(exitCode).toBe(EXIT.FAILED)
    expect(output).toContain('does not say why')
  })

  it.each([
    [healthOf(SENDING.AVAILABLE), 'Meta lets this account send'],
    [healthOf(SENDING.LIMITED), `Meta limits sending: ${NO_PAYMENT}`],
    [healthOf('A_NEW_WORD'), 'Meta calls sending A_NEW_WORD'],
    [{}, 'did not say whether this account can send']
  ])('is no failure in case %#', async (health, message) => {
    const { exitCode, output } = await examined(health)

    expect(exitCode).toBe(EXIT.OK)
    expect(output).toContain(message)
  })
})
