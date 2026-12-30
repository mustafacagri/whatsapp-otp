import { HEADER, HTTP_METHOD, HTTP_STATUS, SAME_ORIGIN } from '../shared/constants.ts'

/** What the addresses that take forms or events allow. */
export const GET_AND_POST = `${HTTP_METHOD.GET}, ${HTTP_METHOD.POST}`

/** For pages that run no script, stay out of frames and are never stored. */
export const PAGE_HEADERS = {
  [HEADER.CACHE_CONTROL]: 'no-store',
  [HEADER.CONTENT_SECURITY_POLICY]:
    "default-src 'none'; style-src 'self'; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  [HEADER.CROSS_ORIGIN_RESOURCE_POLICY]: SAME_ORIGIN,
  [HEADER.REFERRER_POLICY]: SAME_ORIGIN,
  [HEADER.CONTENT_TYPE_OPTIONS]: 'nosniff',
  [HEADER.FRAME_OPTIONS]: 'DENY'
}

/** An answer that says everything with its status. */
export const emptyResponse = (status: number): Response => new Response(null, { status })

export const methodNotAllowed = (allowed: string, headers: Record<string, string> = {}): Response =>
  new Response(null, { status: HTTP_STATUS.METHOD_NOT_ALLOWED, headers: { ...headers, [HEADER.ALLOW]: allowed } })
