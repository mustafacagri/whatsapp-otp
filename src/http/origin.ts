import { HEADER, PROTOCOL, SAME_ORIGIN } from '../shared/constants.ts'

/**
 * Whether a form was sent from our own pages, and not by another site that knows its address. Browsers say so
 * themselves, except over plain HTTP, where the sender's address has to do.
 */
export const isFromOwnPage = ({ headers }: Request, { host, protocol }: URL): boolean => {
  const site = headers.get(HEADER.FETCH_SITE)

  if (site !== null) return site === SAME_ORIGIN

  const sender = URL.parse(headers.get(HEADER.ORIGIN) ?? '')

  // Behind a proxy that ends the encryption, the visitor's page is HTTPS while the request looks like plain HTTP.
  return sender?.host === host && (sender.protocol === protocol || sender.protocol === PROTOCOL.SECURE)
}
