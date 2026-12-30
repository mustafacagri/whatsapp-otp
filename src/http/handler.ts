import type { Context } from '../options/settings.ts'
import { handlePanel, PANEL_ROUTES } from '../panel/handler.ts'
import { HEADER, HTTP_STATUS, ROUTE } from '../shared/constants.ts'
import { emptyResponse } from './response.ts'
import { handleWebhook } from './webhook.ts'

export const handle = (context: Context, request: Request): Promise<Response> | Response => {
  const { basePath, webhook, panel } = context.settings
  const url = new URL(request.url)
  const route = url.pathname.startsWith(basePath) ? url.pathname.slice(basePath.length) : ''
  const panelRoute = PANEL_ROUTES.find(known => known === route)

  if (webhook !== undefined && route === ROUTE.WEBHOOK) return handleWebhook(context, webhook, request)

  if (panel !== undefined && panelRoute !== undefined)
    return handlePanel({ context, panel, request, url, route: panelRoute })

  // Only a slash too many at the end.
  if (panel !== undefined && PANEL_ROUTES.some(known => `${known}/` === route))
    return new Response(null, {
      status: HTTP_STATUS.PERMANENT_REDIRECT,
      headers: { [HEADER.LOCATION]: `${url.pathname.slice(0, -1)}${url.search}` }
    })

  return emptyResponse(HTTP_STATUS.NOT_FOUND)
}
