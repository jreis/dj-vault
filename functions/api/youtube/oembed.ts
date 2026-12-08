/**
 * GET /api/youtube/oembed?id=
 * Public title and channel for a pasted YouTube link. No Data API key.
 */

import { handleYouTubeOEmbed } from "../../_lib/youtubeOembed.ts"

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
}

type PagesContext = {
  request: Request
}

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const url = new URL(context.request.url)
  const result = await handleYouTubeOEmbed(url.searchParams)

  const headers: Record<string, string> = { ...JSON_HEADERS }
  if (result.cacheControl) {
    headers["Cache-Control"] = result.cacheControl
  }

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers,
  })
}
