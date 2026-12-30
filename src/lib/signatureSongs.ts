import { normalizeChartName } from "./chartRank.ts"

/**
 * Songs people mean by "best of" this artist, in play order.
 * A view-count search is the wrong list when live shows outrank the hits.
 */
const SIGNATURE_SONGS: Record<string, readonly string[]> = {
  motorhead: ["Ace of Spades", "Overkill"],
}

export function signatureSongs(artist: string): readonly string[] | null {
  const key = normalizeChartName(artist)
  return SIGNATURE_SONGS[key] ?? null
}

function isBundle(title: string): boolean {
  const raw = title.toLowerCase()
  return (
    raw.includes("full album") ||
    raw.includes("full concert") ||
    raw.includes("full show") ||
    raw.includes("greatest hits") ||
    raw.includes("top songs") ||
    raw.includes("compilation")
  )
}

/** First video that is this song by this artist, skipping albums and concerts. */
export function pickSignatureVideo<
  T extends { title: string; channelTitle: string },
>(videos: readonly T[], artist: string, song: string): T | null {
  const artistKey = normalizeChartName(artist)
  const songKey = normalizeChartName(song)
  if (!artistKey || !songKey) return null
  const matches = videos.filter((video) => {
    const hay = normalizeChartName(`${video.title} ${video.channelTitle}`)
    return hay.includes(artistKey) && hay.includes(songKey)
  })
  return matches.find((video) => !isBundle(video.title)) ?? matches[0] ?? null
}
