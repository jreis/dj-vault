import { guessTrackMeta } from "./guessTrackMeta.ts"

export type ClipMeta = {
  title: string
  channelTitle: string
}

export type ClipMetaErrorCode = "bad_request" | "not_found" | "upstream" | "network"

export class ClipMetaError extends Error {
  code: ClipMetaErrorCode
  constructor(message: string, code: ClipMetaErrorCode) {
    super(message)
    this.name = "ClipMetaError"
    this.code = code
  }
}

/** Title, artist, genre, year, and era guessed from an oEmbed title and channel. */
export function draftFromClipMeta(meta: ClipMeta) {
  return guessTrackMeta({
    query: "",
    videoTitle: meta.title,
    channelTitle: meta.channelTitle,
  })
}

interface ClipMetaResponse {
  title?: string
  channelTitle?: string
  error?: string
  code?: ClipMetaErrorCode
}

/** Look up a pasted video. Does not use the YouTube Data API quota. */
export async function fetchYouTubeClipMeta(
  youtubeId: string,
  signal?: AbortSignal,
): Promise<ClipMeta> {
  let res: Response
  try {
    res = await fetch(
      `/api/youtube/oembed?id=${encodeURIComponent(youtubeId)}`,
      { signal },
    )
  } catch (err) {
    if (signal?.aborted) throw err
    throw new ClipMetaError("Couldn't reach YouTube.", "network")
  }

  let data: ClipMetaResponse
  try {
    data = (await res.json()) as ClipMetaResponse
  } catch {
    throw new ClipMetaError("Bad response from YouTube.", "upstream")
  }

  if (!res.ok) {
    throw new ClipMetaError(
      data.error ?? "Couldn't read that video.",
      data.code === "bad_request" || data.code === "not_found" || data.code === "upstream"
        ? data.code
        : "upstream",
    )
  }

  if (!data.title?.trim()) {
    throw new ClipMetaError("Couldn't read that video.", "not_found")
  }

  return {
    title: data.title,
    channelTitle: data.channelTitle ?? "",
  }
}
