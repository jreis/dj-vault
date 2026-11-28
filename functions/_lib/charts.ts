/**
 * Best-right-now feed for DJ Vault.
 *
 * Official chart APIs only: Apple Music RSS and Deezer genre charts.
 * Optional X recent search (X_BEARER_TOKEN) adds posts that already link
 * a YouTube video. Previews are the provider's short clips. Full playback
 * is the vault's YouTube embed. This module does not download or store audio.
 */

import { guessTitleArtist } from "../../src/lib/youtubeDiscover.ts"
import {
  parseAppleChart,
  parseDeezerChart,
  parseXMentions,
  rankChartCandidates,
  xMentionPoints,
  type ChartCandidate,
  type ChartSourceId,
  type ChartsPayload,
} from "../../src/lib/chartRank.ts"

export type ChartsEnv = {
  /** X API v2 app bearer. Absent → charts only, no post search. */
  X_BEARER_TOKEN?: string
}

export type ChartsResult = {
  status: number
  body: ChartsPayload | { error: string; code: "upstream" }
  cacheControl?: string
}

const CACHE_MS = 30 * 60 * 1000
const X_QUERY =
  "(rock OR metal OR grunge OR punk) (url:youtube.com OR url:youtu.be) -is:retweet lang:en"

const FEEDS: Array<{ source: ChartSourceId; url: string; kind: "apple" | "deezer" }> =
  [
    {
      source: "apple-rock",
      kind: "apple",
      url: "https://itunes.apple.com/us/rss/topsongs/limit=15/genre=21/json",
    },
    {
      source: "apple-metal",
      kind: "apple",
      url: "https://itunes.apple.com/us/rss/topsongs/limit=12/genre=1153/json",
    },
    {
      source: "apple-alternative",
      kind: "apple",
      url: "https://itunes.apple.com/us/rss/topsongs/limit=12/genre=20/json",
    },
    {
      source: "deezer-rock",
      kind: "deezer",
      url: "https://api.deezer.com/chart/152/tracks?limit=10",
    },
    {
      source: "deezer-metal",
      kind: "deezer",
      url: "https://api.deezer.com/chart/464/tracks?limit=10",
    },
    {
      source: "deezer-alternative",
      kind: "deezer",
      url: "https://api.deezer.com/chart/85/tracks?limit=10",
    },
  ]

let memory: { expires: number; body: ChartsPayload } | null = null

export function resetChartsCache(): void {
  memory = null
}

async function readJson(res: Response): Promise<unknown> {
  return (await res.json()) as unknown
}

async function fetchFeed(
  fetchImpl: typeof fetch,
  feed: (typeof FEEDS)[number],
): Promise<ChartCandidate[]> {
  const res = await fetchImpl(feed.url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "dj-vault",
    },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error(`${feed.source} ${res.status}`)
  const json = await readJson(res)
  return feed.kind === "apple"
    ? parseAppleChart(json, feed.source)
    : parseDeezerChart(json, feed.source)
}

async function lookupOEmbed(
  fetchImpl: typeof fetch,
  youtubeId: string,
): Promise<{ title: string; artist: string } | null> {
  const endpoint = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${youtubeId}`,
  )}`
  const res = await fetchImpl(endpoint, {
    headers: { "User-Agent": "dj-vault" },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) return null
  const json = await readJson(res)
  if (!json || typeof json !== "object") return null
  const title = (json as { title?: unknown }).title
  const author = (json as { author_name?: unknown }).author_name
  if (typeof title !== "string" || !title.trim()) return null
  return guessTitleArtist(title, typeof author === "string" ? author : "")
}

async function fetchXCandidates(
  fetchImpl: typeof fetch,
  token: string,
): Promise<ChartCandidate[]> {
  const url = new URL("https://api.x.com/2/tweets/search/recent")
  url.searchParams.set("query", X_QUERY)
  url.searchParams.set("max_results", "15")
  url.searchParams.set("tweet.fields", "entities,public_metrics")

  const res = await fetchImpl(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": "dj-vault",
    },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error(`x ${res.status}`)
  const mentions = parseXMentions(await readJson(res)).slice(0, 6)
  const resolved = await Promise.all(
    mentions.map(async (mention, index) => {
      const meta = await lookupOEmbed(fetchImpl, mention.youtubeId)
      if (!meta?.title || !meta.artist) return null
      const candidate: ChartCandidate = {
        title: meta.title,
        artist: meta.artist,
        source: "x",
        rank: index + 1,
        points: xMentionPoints(mention.likes),
        youtubeId: mention.youtubeId,
        pageUrl: `https://www.youtube.com/watch?v=${mention.youtubeId}`,
      }
      return candidate
    }),
  )
  return resolved.filter((row): row is ChartCandidate => row !== null)
}

export async function collectChartCandidates(
  fetchImpl: typeof fetch,
  env: ChartsEnv,
): Promise<{ candidates: ChartCandidate[]; xEnabled: boolean }> {
  const settled = await Promise.allSettled(
    FEEDS.map((feed) => fetchFeed(fetchImpl, feed)),
  )
  const candidates = settled.flatMap((result) =>
    result.status === "fulfilled" ? result.value : [],
  )
  const anyChart = settled.some((result) => result.status === "fulfilled")

  let xEnabled = false
  const token = env.X_BEARER_TOKEN?.trim()
  if (token) {
    try {
      candidates.push(...(await fetchXCandidates(fetchImpl, token)))
      xEnabled = true
    } catch (err) {
      console.error(
        "[charts] X search failed",
        err instanceof Error ? err.message : err,
      )
    }
  }

  if (!anyChart && !xEnabled) {
    throw new Error("charts unavailable")
  }
  return { candidates, xEnabled }
}

export async function handleCharts(
  env: ChartsEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<ChartsResult> {
  const now = Date.now()
  // Custom fetch is the test seam. Skip the process cache so cases stay isolated.
  const useCache = fetchImpl === fetch
  if (useCache && memory && memory.expires > now) {
    return {
      status: 200,
      body: memory.body,
      cacheControl: "public, max-age=1800",
    }
  }

  try {
    const { candidates, xEnabled } = await collectChartCandidates(fetchImpl, env)
    const body: ChartsPayload = {
      updatedAt: new Date(now).toISOString(),
      xEnabled,
      tracks: rankChartCandidates(candidates, 12),
    }
    if (useCache) memory = { expires: now + CACHE_MS, body }
    return {
      status: 200,
      body,
      cacheControl: "public, max-age=1800",
    }
  } catch (err) {
    console.error(
      "[charts] sources failed",
      err instanceof Error ? err.message : err,
    )
    return {
      status: 502,
      body: {
        error: "Charts are unavailable right now.",
        code: "upstream",
      },
    }
  }
}
