/**
 * Read a YouTube video's public title and channel without the Data API.
 * oEmbed is the paste-link path, so it stays up when search quota is spent.
 *
 * GET /api/youtube/oembed?id=
 */

import { parseYouTubeId } from "../../src/lib/youtube.ts"

export type YouTubeOEmbedHit = {
  youtubeId: string
  title: string
  channelTitle: string
}

export type YouTubeOEmbedResult = {
  status: number
  body: YouTubeOEmbedHit | { error: string; code: "bad_request" | "not_found" | "upstream" }
  cacheControl?: string
}

export async function handleYouTubeOEmbed(
  params: URLSearchParams,
  fetchImpl: typeof fetch = fetch,
): Promise<YouTubeOEmbedResult> {
  const youtubeId = parseYouTubeId(params.get("id") ?? "")
  if (!youtubeId) {
    return {
      status: 400,
      body: { error: "Need a YouTube video id.", code: "bad_request" },
    }
  }

  const endpoint = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${youtubeId}`,
  )}`

  let res: Response
  try {
    res = await fetchImpl(endpoint, {
      headers: {
        Accept: "application/json",
        "User-Agent": "dj-vault",
      },
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    return {
      status: 502,
      body: { error: "Couldn't reach YouTube.", code: "upstream" },
    }
  }

  if (res.status === 401 || res.status === 403 || res.status === 404) {
    return {
      status: 404,
      body: { error: "Couldn't read that video.", code: "not_found" },
    }
  }
  if (!res.ok) {
    return {
      status: 502,
      body: { error: "Couldn't read that video.", code: "upstream" },
    }
  }

  let json: unknown
  try {
    json = await res.json()
  } catch {
    return {
      status: 502,
      body: { error: "Bad response from YouTube.", code: "upstream" },
    }
  }

  if (!json || typeof json !== "object") {
    return {
      status: 502,
      body: { error: "Bad response from YouTube.", code: "upstream" },
    }
  }

  const title = (json as { title?: unknown }).title
  const author = (json as { author_name?: unknown }).author_name
  if (typeof title !== "string" || !title.trim()) {
    return {
      status: 404,
      body: { error: "Couldn't read that video.", code: "not_found" },
    }
  }

  return {
    status: 200,
    cacheControl: "public, max-age=86400",
    body: {
      youtubeId,
      title: title.trim(),
      channelTitle: typeof author === "string" ? author.trim() : "",
    },
  }
}
