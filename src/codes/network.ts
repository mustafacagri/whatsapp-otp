import { isIPv6 } from 'node:net'
import { ENCODING, PROTOCOL } from '../shared/constants.ts'

const NETWORK_GROUPS = 4
const ADDRESS_GROUPS = 8
const SEPARATOR = ':'
const GAP = '::'
const ZERO = '0'

/** What follows it names a network card of this machine. */
const ZONE = '%'

/** How an IPv4 address begins when it is written as IPv6, as a server that listens on both sees it. */
const MAPPED = '0:0:0:0:0:ffff'
const MAPPED_GROUPS = 6
const GROUP_DIGITS = 4
const DOT = '.'

const groupsIn = (part: string): string[] => (part === '' ? [] : part.split(SEPARATOR))

/** The one way to write an address; the URL parser knows it. */
const canonical = (address: string): string => new URL(`${PROTOCOL.PLAIN}//[${address}]`).hostname.slice(1, -1)

/** All eight groups of an address, the ones its `::` leaves out included. */
const expanded = (address: string): string[] => {
  const [head = '', tail = ''] = canonical(address).split(GAP)
  const before = groupsIn(head)
  const after = groupsIn(tail)
  const zeros = Array.from({ length: ADDRESS_GROUPS - before.length - after.length }, () => ZERO)

  return [...before, ...zeros, ...after]
}

/** `192.0.2.1` for the groups `c000` and `201`. */
const dotted = (groups: readonly string[]): string => {
  const digits = groups.map(group => group.padStart(GROUP_DIGITS, ZERO)).join('')

  return Buffer.from(digits, ENCODING.HEX).join(DOT)
}

/**
 * The network of an IPv6 address: one visitor owns all of its 2^64 addresses and could count as somebody new with each.
 * An IPv4 address counts by itself, however it is written. Anything else stays as it is.
 */
export const networkOf = (client: string): string => {
  const [address = ''] = client.split(ZONE)

  if (!isIPv6(address)) return client

  const groups = expanded(address)
  const isMapped = groups.slice(0, MAPPED_GROUPS).join(SEPARATOR) === MAPPED

  return isMapped ? dotted(groups.slice(MAPPED_GROUPS)) : groups.slice(0, NETWORK_GROUPS).join(SEPARATOR)
}
