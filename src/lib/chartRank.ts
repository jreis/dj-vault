import type { Genre } from "../types.ts"

/**
 * Public-chart candidates. Playback stays on the provider's 30s preview
 * or a YouTube embed. This module never fetches audio files.
 */

export const CHART_SOURCE_LABELS = {
  "apple-rock": "Apple Music · Rock",
  "apple-metal": "Apple Music · Metal",
  "apple-alternative": "Apple Music · Alternative",
  "deezer-rock": "Deezer · Rock",
  "deezer-metal": "Deezer · Metal",
  "deezer-alternative": "Deezer · Alternative",
  x: "X",
} as const

export type ChartSourceId = keyof typeof CHART_SOURCE_LABELS

export interface ChartCandidate {
  title: string
  artist: string
  source: ChartSourceId
  /** 1-based place inside that source. */
  rank: number
  /**
   * When set, replaces chart-position points. X mentions use this so a
   * single post does not outrank a song that is #1 on two charts.
   */
  points?: number
  previewUrl?: string | null
  artworkUrl?: string | null
  pageUrl?: string | null
  youtubeId?: string | null
}

export interface ChartSourceRef {
  id: ChartSourceId
  label: string
  rank: number
  pageUrl: string | null
}

export interface RankedChartTrack {
  key: string
  title: string
  artist: string
  score: number
  sources: ChartSourceRef[]
  previewUrl: string | null
  artworkUrl: string | null
  youtubeId: string | null
}

export interface ChartsPayload {
  updatedAt: string
  /** True when an X bearer token was set and recent-post search succeeded. */
  xEnabled: boolean
  tracks: RankedChartTrack[]
}

const HOLIDAY_TITLE =
  /\b(christmas|xmas|santa|jingle|silent night|deck the halls|little drummer|merry little|feliz navidad|rudolph|frosty the snowman|sleigh ride|winter wonderland|let it snow|holly jolly|first noel|o holy night)\b/i

export function isHolidayTitle(title: string): boolean {
  return HOLIDAY_TITLE.test(title)
}

/** Fold artist + title so "The Goo Goo Dolls" / "Iris (Remastered)" match. */
export function normalizeChartName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/&/g, " and ")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

export function chartKey(artist: string, title: string): string {
  return `${normalizeChartName(artist)}|${normalizeChartName(title)}`
}

export function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (!trimmed.startsWith("https://")) return null
  try {
    const url = new URL(trimmed)
    return url.protocol === "https:" ? url.toString() : null
  } catch {
    return null
  }
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/

export function extractYoutubeIds(text: string): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (id: string | null | undefined) => {
    if (!id || !YT_ID.test(id) || seen.has(id)) return
    seen.add(id)
    ids.push(id)
  }

  for (const raw of text.match(/https?:\/\/[^\s)]+/g) ?? []) {
    let url: URL
    try {
      url = new URL(raw.replace(/[.,)]+$/, ""))
    } catch {
      continue
    }
    const host = url.hostname.replace(/^www\./, "")
    if (host === "youtu.be") {
      add(url.pathname.split("/").filter(Boolean)[0])
      continue
    }
    if (
      host === "youtube.com" ||
      host === "m.youtube.com" ||
      host === "music.youtube.com"
    ) {
      add(url.searchParams.get("v"))
      const parts = url.pathname.split("/").filter(Boolean)
      if (parts[0] === "embed" || parts[0] === "shorts") add(parts[1])
    }
  }
  return ids
}

export interface XMention {
  youtubeId: string
  likes: number
}

/** Likes across posts that link the same video. Highest likes first. */
export function parseXMentions(payload: unknown): XMention[] {
  if (!payload || typeof payload !== "object") return []
  const data = (payload as { data?: unknown }).data
  if (!Array.isArray(data)) return []

  const totals = new Map<string, number>()
  for (const tweet of data) {
    if (!tweet || typeof tweet !== "object") continue
    const row = tweet as {
      text?: unknown
      entities?: {
        urls?: Array<{ expanded_url?: unknown; unwound_url?: unknown }>
      }
      public_metrics?: { like_count?: unknown }
    }
    const blobs: string[] = []
    if (typeof row.text === "string") blobs.push(row.text)
    for (const link of row.entities?.urls ?? []) {
      if (typeof link.expanded_url === "string") blobs.push(link.expanded_url)
      if (typeof link.unwound_url === "string") blobs.push(link.unwound_url)
    }
    const likes =
      typeof row.public_metrics?.like_count === "number"
        ? row.public_metrics.like_count
        : 0
    const ids = new Set<string>()
    for (const blob of blobs) {
      for (const id of extractYoutubeIds(blob)) ids.add(id)
    }
    for (const id of ids) totals.set(id, (totals.get(id) ?? 0) + likes)
  }

  return [...totals.entries()]
    .map(([youtubeId, likes]) => ({ youtubeId, likes }))
    .sort((a, b) => b.likes - a.likes || a.youtubeId.localeCompare(b.youtubeId))
}

/** Base 6, plus up to 6 for likes. A viral post ties a #1 chart slot, it does not bury it. */
export function xMentionPoints(likes: number): number {
  const safe = Number.isFinite(likes) && likes > 0 ? likes : 0
  const bonus = Math.min(6, Math.round(Math.log10(safe + 1) * 2))
  return 6 + bonus
}

function positionPoints(rank: number): number {
  const place = Number.isFinite(rank) ? Math.max(1, Math.floor(rank)) : 1
  return Math.max(1, 13 - place)
}

function preferPreview(
  current: string | null,
  next: string | null,
  source: ChartSourceId,
): string | null {
  if (!next) return current
  if (!current) return next
  const nextIsDeezer = source.startsWith("deezer")
  const currentIsDeezer = current.includes("dzcdn.net")
  if (nextIsDeezer && !currentIsDeezer) return next
  return current
}

/**
 * Merge chart rows and X mentions. Songs on more than one chart rise.
 * Seasonal covers take an 8-point hit so a December rock chart is not
 * only Christmas titles.
 */
export function rankChartCandidates(
  candidates: ChartCandidate[],
  limit = 12,
): RankedChartTrack[] {
  const byKey = new Map<
    string,
    {
      title: string
      artist: string
      score: number
      bestRank: number
      sources: ChartSourceRef[]
      previewUrl: string | null
      artworkUrl: string | null
      youtubeId: string | null
    }
  >()

  for (const candidate of candidates) {
    const title = candidate.title.trim()
    const artist = candidate.artist.trim()
    if (!title || !artist) continue
    const key = chartKey(artist, title)
    const [keyArtist, keyTitle] = key.split("|")
    if (!keyArtist || !keyTitle) continue

    const holiday = isHolidayTitle(title) ? 8 : 0
    const points =
      (candidate.points ?? positionPoints(candidate.rank)) - holiday
    const sourceRef: ChartSourceRef = {
      id: candidate.source,
      label: CHART_SOURCE_LABELS[candidate.source],
      rank: candidate.rank,
      pageUrl: httpsUrl(candidate.pageUrl),
    }
    const previewUrl = httpsUrl(candidate.previewUrl)
    const artworkUrl = httpsUrl(candidate.artworkUrl)
    const youtubeId =
      candidate.youtubeId && YT_ID.test(candidate.youtubeId)
        ? candidate.youtubeId
        : null

    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, {
        title,
        artist,
        score: points,
        bestRank: candidate.rank,
        sources: [sourceRef],
        previewUrl,
        artworkUrl,
        youtubeId,
      })
      continue
    }

    existing.score += points
    if (candidate.rank < existing.bestRank) {
      existing.bestRank = candidate.rank
      existing.title = title
      existing.artist = artist
    }
    if (!existing.sources.some((source) => source.id === candidate.source)) {
      existing.sources.push(sourceRef)
    }
    existing.previewUrl = preferPreview(
      existing.previewUrl,
      previewUrl,
      candidate.source,
    )
    if (!existing.artworkUrl && artworkUrl) existing.artworkUrl = artworkUrl
    if (!existing.youtubeId && youtubeId) existing.youtubeId = youtubeId
  }

  return [...byKey.entries()]
    .map(([key, row]) => ({ key, ...row }))
    .filter((row) => row.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.bestRank - b.bestRank ||
        a.artist.localeCompare(b.artist) ||
        a.title.localeCompare(b.title),
    )
    .slice(0, limit)
    .map((row) => ({
      key: row.key,
      title: row.title,
      artist: row.artist,
      score: row.score,
      sources: [...row.sources].sort((a, b) => a.rank - b.rank),
      previewUrl: row.previewUrl,
      artworkUrl: row.artworkUrl,
      youtubeId: row.youtubeId,
    }))
}

export function genreHintForSources(ids: readonly string[]): Genre {
  if (ids.some((id) => id.endsWith("metal"))) return "Metal"
  if (ids.some((id) => id.includes("alternative"))) return "Alternative"
  if (ids.some((id) => id.includes("rock") || id === "x")) return "Hard Rock"
  return "Other"
}

function labelOf(value: unknown): string {
  if (!value || typeof value !== "object") return ""
  const label = (value as { label?: unknown }).label
  return typeof label === "string" ? label.trim() : ""
}

/** One Apple RSS topsongs feed (`feed.entry`). */
export function parseAppleChart(
  payload: unknown,
  source: ChartSourceId,
): ChartCandidate[] {
  if (!payload || typeof payload !== "object") return []
  const feed = (payload as { feed?: { entry?: unknown } }).feed
  const entry = feed?.entry
  const rows = Array.isArray(entry) ? entry : entry ? [entry] : []
  const out: ChartCandidate[] = []

  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== "object") continue
    const item = row as {
      "im:name"?: unknown
      "im:artist"?: unknown
      "im:image"?: Array<{ label?: unknown }>
      link?: unknown
      id?: { label?: unknown }
    }
    const title = labelOf(item["im:name"])
    const artist = labelOf(item["im:artist"])
    if (!title || !artist) continue

    const links = Array.isArray(item.link)
      ? item.link
      : item.link
        ? [item.link]
        : []
    let previewUrl: string | null = null
    let pageUrl: string | null = null
    for (const link of links) {
      if (!link || typeof link !== "object") continue
      const attributes = (link as { attributes?: Record<string, unknown> })
        .attributes
      if (!attributes) continue
      const href = httpsUrl(attributes.href)
      const rel = typeof attributes.rel === "string" ? attributes.rel : ""
      const type = typeof attributes.type === "string" ? attributes.type : ""
      const linkTitle =
        typeof attributes.title === "string" ? attributes.title : ""
      if (!previewUrl && (linkTitle === "Preview" || type.startsWith("audio/"))) {
        previewUrl = href
      }
      if (!pageUrl && rel === "alternate" && type.startsWith("text/html")) {
        pageUrl = href
      }
    }
    if (!pageUrl) pageUrl = httpsUrl(item.id?.label)

    const images = item["im:image"] ?? []
    const artworkUrl = httpsUrl(images[images.length - 1]?.label)

    out.push({
      title,
      artist,
      source,
      rank: index + 1,
      previewUrl,
      artworkUrl,
      pageUrl,
    })
  }
  return out
}

/** Deezer `GET /chart/{genre}/tracks`. */
export function parseDeezerChart(
  payload: unknown,
  source: ChartSourceId,
): ChartCandidate[] {
  if (!payload || typeof payload !== "object") return []
  const data = (payload as { data?: unknown }).data
  if (!Array.isArray(data)) return []
  const out: ChartCandidate[] = []

  for (const [index, row] of data.entries()) {
    if (!row || typeof row !== "object") continue
    const item = row as {
      title?: unknown
      title_short?: unknown
      position?: unknown
      preview?: unknown
      link?: unknown
      artist?: { name?: unknown }
      album?: { cover_medium?: unknown; cover_big?: unknown }
    }
    const title =
      (typeof item.title_short === "string" && item.title_short.trim()) ||
      (typeof item.title === "string" && item.title.trim()) ||
      ""
    const artist =
      typeof item.artist?.name === "string" ? item.artist.name.trim() : ""
    if (!title || !artist) continue
    const rank =
      typeof item.position === "number" && item.position > 0
        ? item.position
        : index + 1
    out.push({
      title,
      artist,
      source,
      rank,
      previewUrl: httpsUrl(item.preview),
      artworkUrl: httpsUrl(
        item.album?.cover_medium ?? item.album?.cover_big,
      ),
      pageUrl: httpsUrl(item.link),
    })
  }
  return out
}
