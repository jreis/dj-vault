/**
 * GET /api/era-charts?shelf=80s — Billboard lists via Wikipedia.
 */

import { handleEraCharts } from "../../_lib/eraCharts.ts"

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
}

type PagesContext = {
  request: Request
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const shelf = new URL(context.request.url).searchParams.get("shelf")
  const result = await handleEraCharts(shelf)
  const headers: Record<string, string> = { ...JSON_HEADERS }
  if (result.cacheControl) headers["Cache-Control"] = result.cacheControl
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers,
  })
}
