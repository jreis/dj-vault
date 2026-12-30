/**
 * Shared YouTube similar-search core for CF Pages + Vite dev middleware.
 *
 * Cost guardrails:
 * - YOUTUBE_DISCOVERY_ENABLED=false|0|off|no hard-disables API calls (key can stay set)
 * - On quotaExceeded / dailyLimitExceeded, trip a circuit breaker until midnight Pacific
 *   (YouTube free quota reset) so we stop burning units / risking paid overages
 */

import { decodeHtmlEntities } from "../../src/lib/youtubeDiscover.ts"
import {
  pickSignatureVideo,
  signatureSongs,
} from "../../src/lib/signatureSongs.ts"

export type SimilarSearchResult = {
  status: number
  body: Record<string, unknown>
  cacheControl?: string
}

export type DiscoveryEnv = {
  YOUTUBE_API_KEY?: string
  /** Set to false/0/off/no to hard-disable discovery without removing the API key. */
  YOUTUBE_DISCOVERY_ENABLED?: string
}

/** In-process breaker (per isolate / Node process). */
let quotaBlockedUntilMs = 0

const QUOTA_CACHE_URL = "https://dj-vault.internal/youtube-discovery-quota-blocked"

function parseFlagOff(value: string | undefined): boolean {
  if (value == null || value === "") return false
  const v = value.trim().toLowerCase()
  return v === "0" || v === "false" || v === "off" || v === "no" || v === "disabled"
}

/** True when discovery should call YouTube (key present and not hard-disabled). */
export function isDiscoveryEnabled(env: DiscoveryEnv): boolean {
  if (parseFlagOff(env.YOUTUBE_DISCOVERY_ENABLED)) return false
  return Boolean(env.YOUTUBE_API_KEY?.trim())
}

/** Next midnight America/Los_Angeles (YouTube Data API daily quota reset). */
export function nextMidnightPacificMs(fromMs = Date.now()): number {
  const dayKey = (ms: number) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(ms))

  const today = dayKey(fromMs)
  const step = 15 * 60 * 1000
  let t = fromMs
  while (dayKey(t) === today && t - fromMs < 48 * 60 * 60 * 1000) {
    t += step
  }
  // Refine to the first ms of the new Pacific calendar day
  let lo = t - step
  let hi = t
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2)
    if (dayKey(mid) === today) lo = mid
    else hi = mid
  }
  return hi
}

export function isQuotaExceededMessage(status: number, message?: string): boolean {
  if (status !== 403 && status !== 429) return false
  const m = (message ?? "").toLowerCase()
  return (
    m.includes("quotaexceeded") ||
    m.includes("daily limit") ||
    m.includes("dailylimitexceeded") ||
    m.includes("quota") ||
    m.includes("rate limit") ||
    m.includes("userratelimitexceeded")
  )
}

function memoryBlocked(): boolean {
  return Date.now() < quotaBlockedUntilMs
}

function tripMemoryBreaker(): void {
  quotaBlockedUntilMs = nextMidnightPacificMs()
}

type CacheStorageLike = {
  default?: {
    match: (req: Request) => Promise<Response | undefined>
    put: (req: Request, res: Response) => Promise<void>
  }
}

function cachesDefault() {
  const cachesApi = (globalThis as unknown as { caches?: CacheStorageLike })
    .caches
  return cachesApi?.default
}

/** Optional Cache API so CF isolates share the “quota burned” flag. */
async function cacheGetBlocked(): Promise<boolean> {
  try {
    const cache = cachesDefault()
    if (!cache) return false
    const hit = await cache.match(new Request(QUOTA_CACHE_URL))
    return Boolean(hit)
  } catch {
    return false
  }
}

async function cacheTripBreaker(): Promise<void> {
  const until = nextMidnightPacificMs()
  quotaBlockedUntilMs = until
  const maxAge = Math.max(60, Math.floor((until - Date.now()) / 1000))
  try {
    const cache = cachesDefault()
    if (!cache) return
    await cache.put(
      new Request(QUOTA_CACHE_URL),
      new Response("1", {
        headers: {
          "Cache-Control": `public, max-age=${maxAge}`,
          "Content-Type": "text/plain",
        },
      }),
    )
  } catch {
    // ignore — memory breaker still holds in this isolate
  }
}

export async function isQuotaCircuitOpen(): Promise<boolean> {
  if (memoryBlocked()) return true
  if (await cacheGetBlocked()) {
    // Align in-memory so subsequent checks in this isolate are free
    tripMemoryBreaker()
    return true
  }
  return false
}

export async function tripQuotaCircuit(): Promise<void> {
  await cacheTripBreaker()
}

function disabledResult(reason: "disabled" | "quota_exceeded"): SimilarSearchResult {
  if (reason === "disabled") {
    return {
      status: 503,
      body: {
        error:
          "YouTube discovery is disabled (YOUTUBE_DISCOVERY_ENABLED). Vault similar + search links still work.",
        code: "disabled",
      },
    }
  }
  return {
    status: 503,
    body: {
      error:
        "YouTube free API quota is exhausted for today. Discovery is paused until the daily reset (midnight Pacific). Vault similar + search links still work.",
      code: "quota_exceeded",
    },
    // Avoid clients hammering while blocked
    cacheControl: "public, max-age=300",
  }
}

function buildSearchQuery(
  artist: string,
  title: string,
  genre: string,
  year: string,
): string {
  const parts = [`songs like ${artist} ${title}`.trim()]
  if (genre) parts.push(genre)
  if (year && /^\d{4}$/.test(year)) parts.push(year)
  return parts.join(" ").replace(/\s+/g, " ").slice(0, 200)
}

/**
 * Heuristic for "this looks like just an artist name" (e.g. "Charli XCX")
 * rather than a song search (e.g. "Evanescence About Us"). One- or two-word,
 * digit-free queries bias toward the artist's most popular tracks. Three or
 * more words are passed through as a literal search so artist+title queries
 * are not rewritten to "… top songs".
 */
function looksLikeArtistQuery(q: string): boolean {
  const words = q.trim().split(/\s+/).filter(Boolean)
  return words.length > 0 && words.length <= 2 && !/\d/.test(q)
}

const ARTIST_STOP = new Set(["the", "a", "an", "of", "and", "dj"])

function artistTokens(q: string): string[] {
  const tokens = q
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 1 && !ARTIST_STOP.has(t))
  return tokens.length > 0
    ? tokens
    : q.toLowerCase().split(/\s+/).filter(Boolean)
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length
  const row: number[] = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + cost)
      prev = cur
    }
  }
  return row[b.length]!
}

/** Token matches a hay word, including 1-edit typos on longer names. */
function tokenMatchesHay(token: string, hay: string, words: string[]): boolean {
  if (hay.includes(token)) return true
  for (const w of words) {
    if (w === token || w.includes(token)) return true
    if (token.length < 5) continue
    if (Math.abs(w.length - token.length) <= 1 && levenshtein(token, w) <= 1) {
      return true
    }
    if (w.length > token.length + 1) {
      const lo = token.length - 1
      const hi = token.length + 1
      for (let len = Math.max(4, lo); len <= Math.min(w.length, hi); len++) {
        for (let i = 0; i + len <= w.length; i++) {
          if (levenshtein(w.slice(i, i + len), token) <= 1) return true
        }
      }
    }
  }
  return false
}

function foldMarks(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
}

/** Keep videos that actually name the artist in the title or channel. */
export function videoMatchesArtistQuery(
  item: { title: string; channelTitle: string },
  q: string,
): boolean {
  const hay = foldMarks(`${item.title} ${item.channelTitle}`)
  const words = hay.split(/[^a-z0-9]+/).filter(Boolean)
  const need = artistTokens(q).map((token) => foldMarks(token))
  return need.length > 0 && need.every((t) => tokenMatchesHay(t, hay, words))
}

function parseExcludeIds(raw: string): Set<string> {
  return new Set(
    raw
      .split(",")
      .map((id) => id.trim())
      .filter((id) => /^[\w-]{11}$/.test(id)),
  )
}

/**
 * Call YouTube Data API search.list for `q`, mapping results and quota
 * errors the same way regardless of how the query was built. Never calls
 * Google when disabled or the quota circuit is open.
 */
async function runYouTubeSearch(
  q: string,
  exclude: Set<string>,
  env: DiscoveryEnv,
  order: "relevance" | "viewCount" = "relevance",
  keep = 12,
  artistFilter?: string,
): Promise<SimilarSearchResult> {
  if (parseFlagOff(env.YOUTUBE_DISCOVERY_ENABLED)) {
    return disabledResult("disabled")
  }

  const apiKey = env.YOUTUBE_API_KEY?.trim()
  if (!apiKey) {
    return {
      status: 503,
      body: {
        error:
          "YouTube discovery is not configured (missing YOUTUBE_API_KEY).",
        code: "missing_key",
      },
    }
  }

  if (await isQuotaCircuitOpen()) {
    return disabledResult("quota_exceeded")
  }

  const ytUrl = new URL("https://www.googleapis.com/youtube/v3/search")
  ytUrl.searchParams.set("part", "snippet")
  ytUrl.searchParams.set("type", "video")
  const fetchCount = Math.min(50, artistFilter ? Math.max(keep * 2, 25) : keep)
  ytUrl.searchParams.set("maxResults", String(fetchCount))
  ytUrl.searchParams.set("q", q)
  ytUrl.searchParams.set("videoEmbeddable", "true")
  ytUrl.searchParams.set("videoCategoryId", "10") // Music
  ytUrl.searchParams.set("safeSearch", "none")
  ytUrl.searchParams.set("order", order)
  ytUrl.searchParams.set("key", apiKey)

  let upstream: Response
  try {
    upstream = await fetch(ytUrl.toString(), {
      headers: { Accept: "application/json" },
    })
  } catch {
    return {
      status: 502,
      body: { error: "Failed to reach YouTube API", code: "upstream" },
    }
  }

  let data: {
    items?: Array<{
      id?: { videoId?: string }
      snippet?: {
        title?: string
        channelTitle?: string
        thumbnails?: {
          medium?: { url?: string }
          default?: { url?: string }
        }
      }
    }>
    error?: { message?: string; errors?: Array<{ reason?: string }> }
  }
  try {
    data = (await upstream.json()) as typeof data
  } catch {
    return {
      status: 502,
      body: {
        error: "Invalid response from YouTube API",
        code: "upstream",
      },
    }
  }

  if (!upstream.ok) {
    const msg =
      data?.error?.message ?? `YouTube API error (${upstream.status})`
    const reasons = (data?.error?.errors ?? [])
      .map((e) => e.reason ?? "")
      .join(" ")
    if (isQuotaExceededMessage(upstream.status, `${msg} ${reasons}`)) {
      await tripQuotaCircuit()
      return disabledResult("quota_exceeded")
    }
    return {
      status: 502,
      body: { error: msg, code: "upstream" },
    }
  }

  const items = (data.items ?? [])
    .map((item) => {
      const youtubeId = item.id?.videoId
      if (!youtubeId || exclude.has(youtubeId)) return null
      const sn = item.snippet
      if (!sn?.title) return null
      return {
        youtubeId,
        title: decodeHtmlEntities(sn.title),
        channelTitle: decodeHtmlEntities(sn.channelTitle ?? ""),
        thumbnailUrl:
          sn.thumbnails?.medium?.url ??
          sn.thumbnails?.default?.url ??
          `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`,
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .filter((item) =>
      artistFilter ? videoMatchesArtistQuery(item, artistFilter) : true,
    )
    .slice(0, keep)

  return {
    status: 200,
    body: { items, query: q },
    // Cut quota burn when the same track is opened repeatedly
    cacheControl: "public, max-age=1800",
  }
}

/**
 * Run "similar to this track" search, built from a seed's artist/title/genre/year.
 */
export async function handleSimilarSearch(
  params: URLSearchParams,
  env: DiscoveryEnv,
): Promise<SimilarSearchResult> {
  const artist = (params.get("artist") ?? "").trim().slice(0, 120)
  const title = (params.get("title") ?? "").trim().slice(0, 120)
  const genre = (params.get("genre") ?? "").trim().slice(0, 40)
  const year = (params.get("year") ?? "").trim().slice(0, 4)
  const excludeRaw = (params.get("exclude") ?? "").trim().slice(0, 800)

  if (!artist && !title) {
    return {
      status: 400,
      body: { error: "artist or title is required", code: "bad_request" },
    }
  }

  const exclude = parseExcludeIds(excludeRaw)
  const q = buildSearchQuery(artist, title, genre, year)
  return runYouTubeSearch(q, exclude, env)
}

/**
 * Run a literal free-text video search (e.g. "Charli XCX Vroom Vroom"),
 * used by the add-track flow instead of the "similar to a seed" search above.
 */
export async function handleTrackSearch(
  params: URLSearchParams,
  env: DiscoveryEnv,
): Promise<SimilarSearchResult> {
  const q = (params.get("q") ?? "").trim().slice(0, 150)
  const excludeRaw = (params.get("exclude") ?? "").trim().slice(0, 800)

  if (!q) {
    return {
      status: 400,
      body: { error: "q is required", code: "bad_request" },
    }
  }

  const exclude = parseExcludeIds(excludeRaw)

  // Play best of a known artist: their signature songs, not the most-viewed
  // upload (a live show often beats the hit).
  if (params.get("best") === "1") {
    const songs = signatureSongs(q)
    if (songs && songs.length > 0) {
      const signature = await searchSignatureSongs(q, songs, exclude, env)
      if (signature) return signature
    }
  }

  // Bare artist name: bias toward their most-viewed (i.e. best-known) tracks
  // instead of raw relevance, which mixes in remixes, covers, and deep cuts.
  const artistLike = looksLikeArtistQuery(q)
  const searchQuery = artistLike ? `${q} top songs` : q
  const order = artistLike ? "viewCount" : "relevance"

  let result = await runYouTubeSearch(
    searchQuery,
    exclude,
    env,
    order,
    artistLike ? 15 : 12,
    artistLike ? q : undefined,
  )
  const empty =
    result.status === 200 &&
    Array.isArray(result.body.items) &&
    result.body.items.length === 0
  if (artistLike && empty) {
    result = await runYouTubeSearch(q, exclude, env, "relevance", 15, q)
  }
  if (result.status === 200) {
    result.body.query = q
  }
  return result
}

type SearchVideo = {
  youtubeId: string
  title: string
  channelTitle: string
  thumbnailUrl: string
}

async function searchSignatureSongs(
  artist: string,
  songs: readonly string[],
  exclude: Set<string>,
  env: DiscoveryEnv,
): Promise<SimilarSearchResult | null> {
  const items: SearchVideo[] = []
  const seen = new Set(exclude)
  for (const song of songs) {
    const result = await runYouTubeSearch(
      `${artist} ${song}`,
      seen,
      env,
      "relevance",
      8,
      artist,
    )
    if (result.status !== 200) {
      if (items.length > 0) break
      return result
    }
    const videos = (result.body.items ?? []) as SearchVideo[]
    const hit = pickSignatureVideo(videos, artist, song)
    if (!hit) continue
    seen.add(hit.youtubeId)
    items.push(hit)
  }
  if (items.length === 0) return null
  return {
    status: 200,
    body: { items, query: artist },
    cacheControl: "public, max-age=1800",
  }
}
