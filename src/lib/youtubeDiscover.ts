import type { Track } from "../types.ts"

export interface DiscoverVideo {
  youtubeId: string
  title: string
  channelTitle: string
  thumbnailUrl: string
}

export type DiscoverErrorCode =
  | "missing_key"
  | "disabled"
  | "quota_exceeded"
  | "upstream"
  | "bad_request"
  | "network"

export class DiscoverError extends Error {
  code: DiscoverErrorCode
  constructor(message: string, code: DiscoverErrorCode) {
    super(message)
    this.name = "DiscoverError"
    this.code = code
  }
}

interface DiscoverApiResponse {
  items?: DiscoverVideo[]
  query?: string
  error?: string
  code?: DiscoverErrorCode
}

/** sessionStorage key: epoch ms until client should stop hitting the discover API. */
const CLIENT_BLOCK_UNTIL_KEY = "dj-vault-yt-discover-blocked-until"

function clientBlockUntil(): number {
  try {
    const raw = sessionStorage.getItem(CLIENT_BLOCK_UNTIL_KEY)
    if (!raw) return 0
    const n = Number(raw)
    return Number.isFinite(n) ? n : 0
  } catch {
    return 0
  }
}

/** Remember not to call the discover API until `untilMs` (session-scoped). */
export function blockDiscoverClientUntil(untilMs: number): void {
  try {
    sessionStorage.setItem(CLIENT_BLOCK_UNTIL_KEY, String(untilMs))
  } catch {
    // private mode / quota — ignore
  }
}

/**
 * Pause client-side discover calls until ~midnight Pacific (quota reset)
 * or a few hours as a safe default.
 */
export function blockDiscoverForQuotaDay(): void {
  // ~16h is enough to cover “rest of today PT” without needing TZ math in the browser.
  // Server already circuits until true midnight Pacific.
  const until = Date.now() + 16 * 60 * 60 * 1000
  blockDiscoverClientUntil(until)
}

export function isDiscoverClientBlocked(): boolean {
  return Date.now() < clientBlockUntil()
}

/**
 * One or two words, no digits — "Elvis", "Charli XCX" — not a song title
 * like "Evanescence About Us".
 */
export function looksLikeArtistQuery(q: string): boolean {
  const words = q.trim().split(/\s+/).filter(Boolean)
  return words.length > 0 && words.length <= 2 && !/\d/.test(q)
}

/**
 * Enter in the vault search box. Lookup-only: never dumps YouTube results
 * into the library. "Play best of" is a separate, explicit button.
 */
export function youtubeSearchFromEnter(query: string): {
  query: string
  playBestOf: false
} {
  return { query: query.trim(), playBestOf: false }
}

export function titleCaseQuery(q: string): string {
  return q
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ")
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: "\u00a0",
  quot: '"',
}

/**
 * YouTube snippet text is HTML-escaped (`&quot;`, `&#39;`, `&amp;`), sometimes
 * twice (`&amp;quot;`). Turn that back into the characters in the song title.
 */
export function decodeHtmlEntities(raw: string): string {
  let out = raw
  for (let pass = 0; pass < 2; pass++) {
    const next = out.replace(
      /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
      (entity, body: string) => {
        if (body.startsWith("#")) {
          const hex = body[1] === "x" || body[1] === "X"
          const code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10)
          if (
            !Number.isInteger(code) ||
            code < 0 ||
            code > 0x10ffff ||
            (code >= 0xd800 && code <= 0xdfff)
          ) {
            return entity
          }
          return String.fromCodePoint(code)
        }
        return HTML_ENTITIES[body.toLowerCase()] ?? entity
      },
    )
    if (next === out) break
    out = next
  }
  return out
}

/** " “ ” « » and a title wrapped in single quotes. Apostrophes inside a word stay. */
const DOUBLE_QUOTES = /["“”„«»‟❝❞]/g

/** Song titles are stored and shown without quotation marks. */
export function stripTitleQuotes(raw: string): string {
  const decoded = decodeHtmlEntities(raw).replace(DOUBLE_QUOTES, " ")
  const collapsed = decoded.replace(/\s{2,}/g, " ").trim()
  const unwrapped = collapsed.replace(/^['‘’]+|['‘’]+$/g, "").trim()
  return unwrapped || collapsed
}

const UPLOAD_NOISE = new Set([
  "official",
  "audio",
  "lyric",
  "lyrics",
  "video",
  "music",
  "hd",
  "hq",
  "4k",
  "remaster",
  "remastered",
  "visualizer",
  "visualiser",
  "topic",
  "original",
  "studio",
  "recording",
])

/** A 4-digit release year inside an upload note, e.g. 1984 in [Original 1984 Studio Recording]. */
function isUploadYear(word: string): boolean {
  return /^(19|20)\d{2}$/.test(word)
}

/** True when a parenthetical is upload metadata, not part of the song name. */
function isUploadNoise(inner: string): boolean {
  const words = inner.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  return (
    words.length > 0 &&
    words.every((word) => UPLOAD_NOISE.has(word) || isUploadYear(word))
  )
}

/**
 * Drop (Official Lyric Video), [Official Audio], [Original 1984 Studio Recording],
 * and a broken leftover like "(Official" when the closing half was already removed.
 * (feat. Kimbra) and (Live) stay.
 */
function stripUploadNoise(raw: string): string {
  let out = raw
  for (let i = 0; i < 6; i++) {
    const next = out.replace(
      /[([{]\s*([^)\]}]+)\s*[)\]}]/g,
      (whole, inner: string) => (isUploadNoise(inner) ? " " : whole),
    )
    if (next === out) break
    out = next
  }
  return out.replace(/[([{]\s*([^)\]}]*)$/, (whole, inner: string) =>
    isUploadNoise(inner) ? " " : whole,
  )
}

/** Strip common YouTube title noise for vault metadata. */
export function cleanVideoTitle(raw: string): string {
  return stripTitleQuotes(stripUploadNoise(decodeHtmlEntities(raw)))
}

function normSongText(s: string): string {
  return decodeHtmlEntities(s)
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

/** Artist + cleaned title so lyric videos and remasters match the vault copy. */
export function songIdentity(title: string, artist: string): string {
  return `${normSongText(artist)}\t${normSongText(cleanVideoTitle(title))}`
}

export function isSameSong(
  a: { title: string; artist: string },
  b: { title: string; artist: string },
): boolean {
  return songIdentity(a.title, a.artist) === songIdentity(b.title, b.artist)
}

/** True when a YouTube hit is the same song, even if title parsing splits oddly. */
export function videoLooksLikeSong(
  seed: { title: string; artist: string },
  video: DiscoverVideo,
): boolean {
  const meta = guessTitleArtist(video.title, video.channelTitle)
  if (isSameSong(seed, meta)) return true
  const hay = `${video.title} ${video.channelTitle}`.toLowerCase()
  const title = seed.title.toLowerCase().trim()
  const artist = seed.artist.toLowerCase().trim()
  if (title.length < 4 || artist.length < 3) return false
  return hay.includes(title) && hay.includes(artist)
}

/** Canonical Never Gonna Give You Up upload. It only belongs on that song. */
export const RICKROLL_YOUTUBE_ID = "dQw4w9WgXcQ"

/**
 * Real videos for songs that were saved on the rickroll upload.
 * Keyed loosely via songIdentity so quotes and capitalization still match.
 */
const RICKROLL_REPLACEMENTS: Array<{
  title: string
  artist: string
  youtubeId: string
}> = [
  {
    title: "The Outside",
    artist: "Phoebe Bridgers",
    youtubeId: "MwONYYlnBiM",
  },
  {
    title: "See You On The Other Side",
    artist: "Ozzy Osbourne",
    youtubeId: "-9yYJ6ZAYns",
  },
  {
    title: "Somebody That I Used to Know (feat. Kimbra)",
    artist: "Gotye",
    youtubeId: "8UVNT4wvIGY",
  },
  {
    title: "Don't Stop",
    artist: "Fleetwood Mac",
    youtubeId: "QV9JJmSCiI8",
  },
]

export function isNeverGonnaGiveYouUp(song: {
  title: string
  artist: string
}): boolean {
  const title = normSongText(cleanVideoTitle(song.title))
  if (title !== "never gonna give you up") return false
  const artist = normSongText(song.artist)
  return artist.length === 0 || artist.includes("astley")
}

/** True when this upload is the rickroll and the track is a different song. */
export function isMisassignedRickroll(track: {
  title: string
  artist: string
  youtubeId: string
}): boolean {
  return (
    track.youtubeId === RICKROLL_YOUTUBE_ID && !isNeverGonnaGiveYouUp(track)
  )
}

/**
 * Point songs that were saved on the rickroll upload at their own videos.
 * A track that actually is Never Gonna Give You Up keeps that upload.
 * Later references win over the built-in list, except a reference that is
 * itself the rickroll upload.
 */
export function repairMisassignedRickrolls<
  T extends { title: string; artist: string; youtubeId: string },
>(
  tracks: T[],
  references: Array<{ title: string; artist: string; youtubeId: string }> = [],
): T[] {
  const bySong = new Map<string, string>()
  for (const ref of [...RICKROLL_REPLACEMENTS, ...references]) {
    if (!ref.youtubeId || ref.youtubeId === RICKROLL_YOUTUBE_ID) continue
    bySong.set(songIdentity(ref.title, ref.artist), ref.youtubeId)
  }
  let changed = false
  const next = tracks.map((track) => {
    if (!isMisassignedRickroll(track)) return track
    const fixed = bySong.get(songIdentity(track.title, track.artist))
    if (!fixed || fixed === track.youtubeId) return track
    changed = true
    return { ...track, youtubeId: fixed }
  })
  return changed ? next : tracks
}

/**
 * First search hit that is the same song and not an already-failed upload.
 * Used when the chosen video can't embed — keep the song, swap the video.
 */
export function pickAlternateVideo(
  seed: { title: string; artist: string; youtubeId: string },
  items: DiscoverVideo[],
  triedIds: ReadonlySet<string> = new Set(),
): DiscoverVideo | null {
  const blocked = new Set(triedIds)
  blocked.add(seed.youtubeId)
  for (const video of items) {
    if (blocked.has(video.youtubeId)) continue
    if (
      isMisassignedRickroll({
        title: seed.title,
        artist: seed.artist,
        youtubeId: video.youtubeId,
      })
    ) {
      continue
    }
    if (videoLooksLikeSong(seed, video)) return video
  }
  return null
}

function takeUniqueVideos(
  items: DiscoverVideo[],
  taken: Set<string>,
): DiscoverVideo[] {
  const kept: DiscoverVideo[] = []
  for (const video of items) {
    if (taken.has(video.youtubeId)) continue
    const meta = guessTitleArtist(video.title, video.channelTitle)
    const key = songIdentity(meta.title, meta.artist)
    if (taken.has(key)) continue
    taken.add(video.youtubeId)
    taken.add(key)
    kept.push(video)
  }
  return kept
}

/** One row per song in a YouTube search (Walk official + lyrics + audio → Walk). */
export function uniqueDiscoverVideos(items: DiscoverVideo[]): DiscoverVideo[] {
  return takeUniqueVideos(items, new Set())
}

/** Same-song collapse once titles are already parsed (best-of ingest). */
export function uniqueSongs<
  T extends { title: string; artist: string; youtubeId: string },
>(items: T[]): T[] {
  const seen = new Set<string>()
  const kept: T[] = []
  for (const item of items) {
    if (seen.has(item.youtubeId)) continue
    const key = songIdentity(item.title, item.artist)
    if (seen.has(key)) continue
    seen.add(item.youtubeId)
    seen.add(key)
    kept.push(item)
  }
  return kept
}

/**
 * Drop YouTube hits that are the seed, already in the library, or repeats of
 * each other — even when the video id differs (lyric video, remaster, VEVO).
 */
export function filterNewDiscoveries(
  items: DiscoverVideo[],
  seed: { title: string; artist: string; youtubeId: string },
  library: Array<{ title: string; artist: string; youtubeId: string }>,
): DiscoverVideo[] {
  const taken = new Set<string>([
    seed.youtubeId,
    songIdentity(seed.title, seed.artist),
  ])
  for (const t of library) {
    if (t.youtubeId) taken.add(t.youtubeId)
    taken.add(songIdentity(t.title, t.artist))
  }
  return takeUniqueVideos(items, taken)
}

/**
 * Guess title + artist from a YouTube video title and channel name.
 * Handles "Artist - Song", "Artist: Song", "Song by Artist", otherwise uses channel as artist.
 */
export function guessTitleArtist(
  videoTitle: string,
  channelTitle: string,
): { title: string; artist: string } {
  const cleaned = cleanVideoTitle(videoTitle)

  const byMatch = cleaned.match(/^(.+?)\s+by\s+(.+)$/i)
  if (byMatch) {
    return { title: byMatch[1].trim(), artist: byMatch[2].trim() }
  }

  const dash = cleaned.match(/^(.+?)\s*[-–—:]\s+(.+)$/)
  if (dash) {
    const left = dash[1].trim()
    const right = dash[2].trim()
    if (left.length <= 40) {
      return { artist: left, title: right }
    }
  }

  const artist =
    decodeHtmlEntities(channelTitle)
      .replace(/\s*[-–—]\s*Topic\s*$/i, "")
      .replace(/\s*VEVO\s*$/i, "")
      .trim() || "Unknown"

  return { title: cleaned || videoTitle, artist }
}

/**
 * Fetch similar videos via the Cloudflare Pages Function (or Vite dev proxy).
 * Absolute path so the SPA under /djvault/ still hits site-root /api.
 *
 * Skips the network call when the client knows discovery is disabled / out of quota.
 */
export async function fetchSimilarVideos(
  seed: Track,
  library: Track[],
  signal?: AbortSignal,
): Promise<{ items: DiscoverVideo[]; query: string }> {
  if (isDiscoverClientBlocked()) {
    throw new DiscoverError(
      "YouTube discovery is paused (quota or disabled). Try again after the daily reset, or use the search links.",
      "quota_exceeded",
    )
  }

  const exclude = new Set<string>([seed.youtubeId])
  for (const t of library) {
    if (t.youtubeId) exclude.add(t.youtubeId)
  }

  const params = new URLSearchParams({
    artist: seed.artist,
    title: seed.title,
    genre: seed.genre,
    year: String(seed.year),
    exclude: [...exclude].slice(0, 60).join(","),
  })

  let res: Response
  try {
    res = await fetch(`/api/youtube/similar?${params}`, { signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new DiscoverError("Network error reaching discovery API", "network")
  }

  let data: DiscoverApiResponse
  try {
    data = (await res.json()) as DiscoverApiResponse
  } catch {
    throw new DiscoverError("Bad response from discovery API", "upstream")
  }

  if (!res.ok) {
    const code = data.code ?? "upstream"
    if (code === "quota_exceeded" || code === "disabled") {
      blockDiscoverForQuotaDay()
    }
    throw new DiscoverError(
      data.error ?? `Discovery failed (${res.status})`,
      code,
    )
  }

  return {
    items: filterNewDiscoveries(
      decodeDiscoverVideos(data.items ?? []),
      seed,
      library,
    ),
    query: data.query ?? "",
  }
}

/**
 * Songs from a YouTube search that the vault already has.
 * When the search itself comes back empty, match the query against the vault
 * instead — those hits were often excluded because they are already saved.
 */
export function ownedSongsForSearch<
  T extends { id: string; title: string; artist: string; youtubeId: string },
>(results: readonly { youtubeId: string }[], tracks: readonly T[], query: string): T[] {
  const byId = new Map(tracks.map((track) => [track.youtubeId, track]))
  const seen = new Set<string>()
  const fromResults: T[] = []
  for (const video of results) {
    const track = byId.get(video.youtubeId)
    if (!track || seen.has(track.id)) continue
    seen.add(track.id)
    fromResults.push(track)
  }
  if (fromResults.length > 0 || results.length > 0) return fromResults

  const needle = query.trim().toLowerCase()
  if (!needle) return []
  return tracks.filter(
    (track) =>
      track.artist.toLowerCase().includes(needle) ||
      track.title.toLowerCase().includes(needle),
  )
}

/**
 * Search YouTube by a literal free-text query (artist, title, or both) for
 * the add-track flow. Shares the same server-side quota budget and
 * client-side backoff as fetchSimilarVideos.
 */
export async function searchYouTubeVideos(
  query: string,
  exclude: Set<string>,
  signal?: AbortSignal,
  opts?: { uniqueBySong?: boolean; bestOf?: boolean },
): Promise<{ items: DiscoverVideo[]; query: string }> {
  if (isDiscoverClientBlocked()) {
    throw new DiscoverError(
      "YouTube search is paused (quota or disabled). Try again after the daily reset, or paste a YouTube link.",
      "quota_exceeded",
    )
  }

  const params = new URLSearchParams({
    q: query,
    exclude: [...exclude].slice(0, 60).join(","),
  })
  if (opts?.bestOf) params.set("best", "1")

  let res: Response
  try {
    res = await fetch(`/api/youtube/search?${params}`, { signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new DiscoverError("Network error reaching search API", "network")
  }

  let data: DiscoverApiResponse
  try {
    data = (await res.json()) as DiscoverApiResponse
  } catch {
    throw new DiscoverError("Bad response from search API", "upstream")
  }

  if (!res.ok) {
    const code = data.code ?? "upstream"
    if (code === "quota_exceeded" || code === "disabled") {
      blockDiscoverForQuotaDay()
    }
    throw new DiscoverError(data.error ?? `Search failed (${res.status})`, code)
  }

  const items = decodeDiscoverVideos(data.items ?? [])
  return {
    items: opts?.uniqueBySong === false ? items : uniqueDiscoverVideos(items),
    query: data.query ?? "",
  }
}

function decodeDiscoverVideos(items: DiscoverVideo[]): DiscoverVideo[] {
  return items.map((video) => {
    const title = decodeHtmlEntities(video.title)
    const channelTitle = decodeHtmlEntities(video.channelTitle)
    if (title === video.title && channelTitle === video.channelTitle) {
      return video
    }
    return { ...video, title, channelTitle }
  })
}

/** Fix titles already saved with YouTube escapes, quotes, or upload notes. */
export function repairHtmlEntities<T extends { title: string; artist: string }>(
  tracks: T[],
): T[] {
  let changed = false
  const next = tracks.map((track) => {
    const title = cleanVideoTitle(track.title)
    const artist = decodeHtmlEntities(track.artist)
    if (title === track.title && artist === track.artist) return track
    changed = true
    return { ...track, title, artist }
  })
  return changed ? next : tracks
}

/**
 * Another embeddable-looking upload of the same song, or null if search is
 * blocked / empty / only already-tried ids. Caller persists the new youtubeId.
 */
export async function fetchEmbedAlternate(
  seed: { title: string; artist: string; youtubeId: string },
  triedIds: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<DiscoverVideo | null> {
  const q = `${seed.artist} ${seed.title}`.trim()
  if (q.length < 2) return null
  try {
    const exclude = new Set(triedIds)
    exclude.add(seed.youtubeId)
    const res = await searchYouTubeVideos(q, exclude, signal, {
      uniqueBySong: false,
    })
    return pickAlternateVideo(seed, res.items, exclude)
  } catch (e) {
    if (signal?.aborted) throw e
    return null
  }
}
