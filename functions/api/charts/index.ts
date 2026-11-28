/**
 * GET /api/charts — Apple Music + Deezer genre charts, optional X mentions.
 */

import { handleCharts, type ChartsEnv } from "../../_lib/charts.ts"

interface Env extends ChartsEnv {}

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
}

type PagesContext = {
  request: Request
  env: Env
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const result = await handleCharts(context.env)
  const headers: Record<string, string> = { ...JSON_HEADERS }
  if (result.cacheControl) headers["Cache-Control"] = result.cacheControl
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers,
  })
}
