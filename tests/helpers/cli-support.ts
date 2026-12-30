import { VARIABLE } from '../../src/cli/account.ts'
import type { Terminal } from '../../src/cli/commands.ts'
import {
  COMPONENT,
  EDGE,
  OTP_TYPE,
  OTP_TYPE_PARAMETER,
  SENDING,
  TEMPLATE_CATEGORY,
  TEMPLATE_STATUS
} from '../../src/meta/vocabulary.ts'
import { LIFETIME_MS } from '../../src/options/policy.ts'
import { HTTP_METHOD } from '../../src/shared/constants.ts'
import { SECOND_MS } from '../../src/shared/time.ts'
import { ACCESS_TOKEN, LANGUAGE, OTHER_LANGUAGE, PHONE_NUMBER_ID, SECRET, TEMPLATE_NAME } from './fixtures.ts'
import { bodyOf } from './support.ts'

export const env = {
  [VARIABLE.PHONE_NUMBER_ID]: PHONE_NUMBER_ID,
  [VARIABLE.ACCESS_TOKEN]: ACCESS_TOKEN,
  [VARIABLE.BUSINESS_ACCOUNT_ID]: '7',
  [VARIABLE.TEMPLATE]: TEMPLATE_NAME,
  [VARIABLE.LANGUAGES]: `${LANGUAGE}, ${OTHER_LANGUAGE}`,
  [VARIABLE.SECRET]: SECRET
}

export const CALLING = 'Calling is not enabled.'
export const NO_PAYMENT = 'There is an error with the payment method.'
export const ADD_PAYMENT = 'Please add a new payment method.'
export const NOT_VERIFIED = 'The Business has not passed business verification.'
export const NEW_ID = '1'
export const NEXT_CURSOR = 'next'
export const APP_ID = '55'

/** The state of a number that can send. */
export const CONNECTED = 'CONNECTED'
export const NEXT_PAGE = 'more'

interface Account {
  /** `null` when Meta does not tell. */
  senderStatus?: string | null
  quality?: string
  templates?: object[]
  apps?: object[]
  create?: () => Response
  health?: object
}

/** A stored template, whose OTP button Meta has turned into a link. */
export const template = (language: string, kind: string = OTP_TYPE) => ({
  name: TEMPLATE_NAME,
  language,
  status: TEMPLATE_STATUS.APPROVED,
  category: TEMPLATE_CATEGORY,
  message_send_ttl_seconds: LIFETIME_MS / SECOND_MS,
  components: [
    {
      type: COMPONENT.BUTTONS,
      buttons: [{ type: 'URL', url: `https://www.whatsapp.com/otp/code/?${OTP_TYPE_PARAMETER}=${kind}&code=otp{{1}}` }]
    }
  ]
})

export const BOTH_TRANSLATIONS = [template(LANGUAGE), template(OTHER_LANGUAGE)]

/** As Meta answered for a new business: the number is fine, the account and the business are not. */
export const healthOf = (state: string, business = state) => ({
  health_status: {
    can_send_message: state,
    entities: [
      { entity_type: 'PHONE_NUMBER', can_send_message: SENDING.AVAILABLE, errors: [{ error_description: CALLING }] },
      {
        entity_type: 'WABA',
        can_send_message: state,
        errors: [{ error_description: NO_PAYMENT, possible_solution: ADD_PAYMENT }]
      },
      { entity_type: 'BUSINESS', can_send_message: business, errors: [{ error_description: NOT_VERIFIED }] }
    ]
  }
})

export const addressOf = (input: Request | URL | string): string =>
  input instanceof Request ? input.url : input.toString()

export const terminal = (
  answer: boolean,
  {
    templates = [template(LANGUAGE)],
    apps = [{ whatsapp_business_api_data: { id: APP_ID } }],
    create = () => Response.json({ id: NEW_ID, status: TEMPLATE_STATUS.PENDING }),
    senderStatus = CONNECTED,
    quality = 'GREEN',
    health = healthOf(SENDING.AVAILABLE)
  }: Account = {}
) => {
  const lines: string[] = []
  const created: string[] = []

  const answerTo = (address: string, init: RequestInit | undefined): Response => {
    if (init?.method === HTTP_METHOD.POST) {
      created.push(bodyOf<{ language: string }>(init).language)

      return create()
    }

    if (address.includes('fields=health_status')) return Response.json(health)

    if (address.includes(`/${EDGE.TEMPLATES}`))
      return Response.json({ data: [...templates, ...created.map(language => template(language))] })

    if (address.includes(`/${EDGE.SUBSCRIBED_APPS}`)) return Response.json({ data: apps })

    if (!address.includes(`/${EDGE.PHONE_NUMBERS}`)) return Response.json({ data: [] })

    if (address.includes(`after=${NEXT_CURSOR}`))
      return Response.json({ data: [{ id: PHONE_NUMBER_ID, quality_rating: quality, status: senderStatus }] })

    return Response.json({ data: [{ id: '99' }], paging: { next: NEXT_PAGE, cursors: { after: NEXT_CURSOR } } })
  }

  const shell: Terminal = {
    env,
    fetch: (input, init) => Promise.resolve(answerTo(addressOf(input), init)),
    print: line => {
      lines.push(line)
    },
    confirm: () => Promise.resolve(answer),
    untilStopped: () => Promise.resolve()
  }

  return { shell, created, output: () => lines.join('\n') }
}
