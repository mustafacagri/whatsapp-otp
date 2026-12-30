import { toChallenge } from '../codes/verification.ts'
import type { Context, CurrentContext } from '../options/settings.ts'
import { assertBetween, assertDistinct, assertPositive, assertStrings, assertValid } from '../shared/assert.ts'
import {
  DELIVERY_STATE,
  RECEIPT_STATUS,
  VERIFICATION_STATES,
  WITHHELD_REASONS,
  type ValueOf
} from '../shared/constants.ts'
import { sumOf } from '../shared/numbers.ts'
import type { Range } from '../shared/time.ts'
import {
  numberIn,
  numberOrNullIn,
  textIn,
  textOrNullIn,
  timesByName,
  type Database,
  type Params,
  type Row
} from '../storage/database.ts'
import { COLUMN } from '../storage/schema.ts'
import type {
  CancelInput,
  CodeStatus,
  DeliveryState,
  Dispatch,
  DispatchKind,
  ListOptions,
  Verification,
  VerificationPage,
  VerificationState
} from '../types.ts'
import { STARTED_IN_RANGE, STATE } from './state.ts'

export const PAGE_SIZE = { DEFAULT: 25, MAX: 100 } as const

const SELECT_DISPATCHES = `
  SELECT d.id, d.kind, d.reserved, d.accepted, d.refusal, d.wamid_mac,
    (SELECT json_group_object(r.status, r.received) FROM receipt r WHERE r.wamid_mac = d.wamid_mac) AS receipts,
    (SELECT r.error FROM receipt r
      WHERE r.wamid_mac = d.wamid_mac AND r.status = '${RECEIPT_STATUS.FAILED}') AS error
  FROM dispatch d WHERE d.vid = $rowId
  ORDER BY d.reserved, d.id`

const SELECT_FIRST_CREATED = `
  SELECT min(created) AS created FROM (
    SELECT min(created) AS created FROM verification UNION ALL SELECT min(created) FROM inbound
  )`

const SELECT_STATUS = `
  SELECT v.row_id, v.expires, ${STATE} AS state FROM verification v
  WHERE v.token_mac = $token AND v.purpose = $purpose`

/** What the page filters by, and the condition each filter adds. A filter's value has the filter's name. */
const FILTERS = {
  ref: 'v.ref = $ref',
  purpose: 'v.purpose = $purpose',
  language: 'v.language = $language',
  search: '(v.last4 = $search OR v.ref = $search)',
  since: 'v.created >= $since',
  until: 'v.created <= $until',
  id: 'v.row_id = $id',
  sameNumberAs: 'v.phone_mac = (SELECT phone_mac FROM verification WHERE row_id = $sameNumberAs)'
} as const satisfies Partial<Record<keyof ListOptions, string>>

const HAS_STATE = `${STATE} = $state`
const SAME_PHONE = 'v.phone_mac = $phone'
const REPORTED = '(v.reported_at IS NOT NULL) = $reported'

/** Meta's statuses arrive in any order; the furthest one tells how it went. */
const FURTHEST_FIRST = [
  DELIVERY_STATE.READ,
  DELIVERY_STATE.DELIVERED,
  DELIVERY_STATE.FAILED,
  DELIVERY_STATE.SENT
] as const

const TIME_FILTERS: ReadonlySet<FilterName> = new Set(['since', 'until'])
const FILTER_NAMES = Object.keys(FILTERS) as FilterName[]

/** When Meta reported each status. */
type Receipts = Partial<Record<ValueOf<typeof RECEIPT_STATUS>, number>>

type FilterName = keyof typeof FILTERS

interface Filter {
  condition: string
  params: Params
}

const whereOf = (conditions: readonly string[]): string =>
  conditions.length === 0 ? '' : `WHERE ${conditions.join(' AND ')}`

const selectPage = (conditions: readonly string[]): string => `
  SELECT v.*, ${STATE} AS state FROM verification v
  ${whereOf(conditions)}
  ORDER BY v.created DESC, v.row_id DESC
  LIMIT $limit OFFSET $skip`

const countStates = (conditions: readonly string[]): string => `
  SELECT ${STATE} AS state, count(*) AS times FROM verification v
  ${whereOf(conditions)}
  GROUP BY 1`

const stateOf = (row: Row): VerificationState => textIn(row, COLUMN.STATE) as VerificationState

const deliveryOf = (row: Row, receipts: Receipts): DeliveryState => {
  const refusal = row[COLUMN.REFUSAL]

  if (WITHHELD_REASONS.has(refusal)) return DELIVERY_STATE.WITHHELD

  if (refusal !== null) return DELIVERY_STATE.REJECTED

  if (row[COLUMN.WAMID_MAC] === null) return DELIVERY_STATE.UNKNOWN

  return FURTHEST_FIRST.find(status => status in receipts) ?? DELIVERY_STATE.ACCEPTED
}

const errorCodeOf = (row: Row, delivery: DeliveryState): string | undefined => {
  if (delivery === DELIVERY_STATE.REJECTED) return textIn(row, COLUMN.REFUSAL)

  return delivery === DELIVERY_STATE.FAILED ? (textOrNullIn(row, COLUMN.ERROR) ?? undefined) : undefined
}

const dispatchOf = (row: Row): Dispatch => {
  const receipts = JSON.parse(textIn(row, COLUMN.RECEIPTS)) as Receipts
  const delivery = deliveryOf(row, receipts)
  const errorCode = errorCodeOf(row, delivery)

  return {
    id: textIn(row, COLUMN.ID),
    kind: textIn(row, COLUMN.KIND) as DispatchKind,
    at: numberIn(row, COLUMN.RESERVED),
    delivery,
    acceptedAt: numberOrNullIn(row, COLUMN.ACCEPTED),
    deliveredAt: receipts.delivered ?? null,
    readAt: receipts.read ?? null,
    failedAt: receipts.failed ?? null,
    ...(errorCode !== undefined && { errorCode })
  }
}

const dispatchesOf = (db: Database, rowId: string): Dispatch[] => db.all(SELECT_DISPATCHES, { rowId }).map(dispatchOf)

const verificationOf = ({ db }: Context, row: Row): Verification => {
  const rowId = textIn(row, COLUMN.ROW_ID)
  const ref = textOrNullIn(row, COLUMN.REF)

  return {
    id: rowId,
    last4: textIn(row, COLUMN.LAST4),
    purpose: textIn(row, COLUMN.PURPOSE),
    ...(ref !== null && { ref }),
    template: textIn(row, COLUMN.TEMPLATE),
    language: textIn(row, COLUMN.LANGUAGE),
    state: stateOf(row),
    createdAt: numberIn(row, COLUMN.CREATED),
    expiresAt: numberIn(row, COLUMN.EXPIRES),
    verifiedAt: numberOrNullIn(row, COLUMN.VERIFIED_AT),
    reportedAt: numberOrNullIn(row, COLUMN.REPORTED_AT),
    cancelledAt: numberOrNullIn(row, COLUMN.CANCELLED_AT),
    failedAttempts: numberIn(row, COLUMN.MISSES),
    dispatches: dispatchesOf(db, rowId)
  }
}

/** For the page where the code is typed: whether the code still counts and what became of its latest message. */
export const status = (context: Context, input: CancelInput): CodeStatus | null => {
  const challenge = toChallenge(context, input)
  const { db } = context

  return db.read(() => {
    const row = db.get(SELECT_STATUS, { ...challenge, now: context.now() })
    const last = row && dispatchesOf(db, textIn(row, COLUMN.ROW_ID)).at(-1)

    if (row === undefined || last === undefined) return null

    return {
      state: stateOf(row),
      delivery: last.delivery,
      ...(last.errorCode !== undefined && { errorCode: last.errorCode }),
      expiresAt: numberIn(row, COLUMN.EXPIRES)
    }
  })
}

const filtersOf = ({ keys }: Context, options: ListOptions): Filter[] => {
  const { reported, to } = options

  const named = FILTER_NAMES.flatMap(name => {
    const value = options[name]

    if (value === undefined) return []

    if (TIME_FILTERS.has(name)) {
      assertValid(Number.isFinite(value), `\`${name}\` must be a time in Unix milliseconds`)
    } else {
      assertStrings({ [name]: value })
      assertDistinct({ [name]: String(value) })
    }

    return [{ condition: FILTERS[name], params: { [name]: value } }]
  })

  const others = [
    to !== undefined && { condition: SAME_PHONE, params: { phone: keys.phoneMac(to) } },
    reported !== undefined && { condition: REPORTED, params: { reported: Number(reported) } }
  ]

  return [...named, ...others.filter(filter => filter !== false)]
}

export const list = (context: CurrentContext, options: ListOptions = {}): VerificationPage => {
  const { page = 1, limit = PAGE_SIZE.DEFAULT, state, reported } = options

  assertPositive({ page })
  assertBetween({ limit }, 1, PAGE_SIZE.MAX)
  assertValid(state === undefined || VERIFICATION_STATES.includes(state), '`state` is not a state of a verification')
  assertValid(reported === undefined || typeof reported === 'boolean', '`reported` must be true or false')

  const filters = filtersOf(context, options)
  const conditions = filters.map(({ condition }) => condition)
  const params = Object.assign({ now: context.now() }, ...filters.map(filter => filter.params)) as Params

  // Every state is counted, so the state asked for only narrows the page itself.
  const ofPage = state === undefined ? conditions : [...conditions, HAS_STATE]

  return context.db.read(() => {
    const states = timesByName(VERIFICATION_STATES, context.db.all(countStates(conditions), params), COLUMN.STATE)

    const rows = context.db.all(selectPage(ofPage), {
      ...params,
      ...(state && { state }),
      limit,
      skip: (page - 1) * limit
    })

    return {
      items: rows.map(row => verificationOf(context, row)),
      total: state === undefined ? sumOf(Object.values(states)) : states[state],
      states
    }
  })
}

const namesOf = (column: string): string =>
  `SELECT DISTINCT v.${column} AS name FROM verification v WHERE ${STARTED_IN_RANGE} ORDER BY 1`

const NAMES = { PURPOSE: namesOf(COLUMN.PURPOSE), LANGUAGE: namesOf(COLUMN.LANGUAGE) } as const

/** Every purpose and language there is to filter by. */
export const choicesIn = ({ db }: Context, { from, to }: Range): { purposes: string[]; languages: string[] } => {
  const read = (sql: string): string[] => db.all(sql, { from, to }).map(row => textIn(row, COLUMN.NAME))

  return { purposes: read(NAMES.PURPOSE), languages: read(NAMES.LANGUAGE) }
}

/** When the first verification that is still kept started. */
export const firstCreated = ({ db }: Context): number | null =>
  numberOrNullIn(db.get(SELECT_FIRST_CREATED), COLUMN.CREATED)
