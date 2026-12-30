import { getSimilarArtists } from "./artistRelations.ts"

export interface VaultOffer {
  /** An artist who is not already in the vault. */
  artist: string
  /** Vault artists this came from, most songs first. */
  because: string[]
}

interface Neighbor {
  artist: string
  weight: number
  rank: number
  because: { name: string; count: number }[]
}

/**
 * Artists the vault points toward who are not already in it.
 * Artists they have more songs by count more. A name that more of
 * the vault points at wins a tie. Otherwise the similar-artist list
 * of the strongest vault artist breaks it.
 */
function rankNeighbors(tracks: { artist: string }[]): Neighbor[] {
  const counts = new Map<string, { name: string; count: number }>()
  for (const track of tracks) {
    const name = track.artist.trim()
    if (!name) continue
    const key = name.toLowerCase()
    const existing = counts.get(key)
    if (existing) existing.count += 1
    else counts.set(key, { name, count: 1 })
  }
  if (counts.size === 0) return []

  const owned = new Set(counts.keys())
  const sources = [...counts.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  )

  const candidates = new Map<string, Neighbor>()
  for (const source of sources) {
    getSimilarArtists(source.name).forEach((artist, index) => {
      const key = artist.toLowerCase()
      if (owned.has(key)) return
      const existing = candidates.get(key)
      if (existing) {
        existing.weight += source.count
        existing.because.push({ name: source.name, count: source.count })
        return
      }
      candidates.set(key, {
        artist,
        weight: source.count,
        rank: index,
        because: [{ name: source.name, count: source.count }],
      })
    })
  }

  return [...candidates.values()].sort(
    (a, b) =>
      b.weight - a.weight ||
      b.because.length - a.because.length ||
      a.rank - b.rank ||
      a.artist.localeCompare(b.artist),
  )
}

/** One artist the vault points toward who is not already in it. */
export function offerFromVault(tracks: { artist: string }[]): VaultOffer | null {
  const best = rankNeighbors(tracks)[0]
  if (!best) return null

  const because = [...best.because].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  )
  return {
    artist: best.artist,
    because: because.map((source) => source.name),
  }
}

/** Same order as the arrival offer, for the longer Discover list. */
export function suggestionsFromVault(tracks: { artist: string }[]): string[] {
  return rankNeighbors(tracks).map((neighbor) => neighbor.artist)
}

const PLAYING_NEIGHBOR_CAP = 6

export type OfferTrackAction =
  | { type: "click"; trackId: string }
  | { type: "play"; trackId: string; previousId: string | null }
  | { type: "stop" }

/**
 * Library track "You might not know" follows, or null for the arrival offer.
 * A click follows that song, including while another song is playing.
 * Starting a different library song follows the song you hear.
 * Resuming the song already playing keeps a click.
 * A preview, or any song that is not in the library, leaves the choice alone.
 * Stopping playback returns to the arrival offer.
 */
export function offerTrackAfter(
  tracks: readonly { id: string }[],
  trackId: string | null,
  action: OfferTrackAction,
): string | null {
  if (action.type === "stop") return null
  const inLibrary = tracks.some((track) => track.id === action.trackId)
  if (!inLibrary) return trackId
  if (action.type === "click") return action.trackId
  if (trackId && action.previousId === action.trackId) return trackId
  return action.trackId
}

/**
 * Bands similar to the artist that is playing, skipping anyone already
 * in the vault. Order is the similar-artist list, not the whole-vault vote.
 */
export function neighborsOf(
  artist: string,
  tracks: readonly { artist: string }[],
): string[] {
  const owned = new Set(
    tracks.map((track) => track.artist.trim().toLowerCase()).filter(Boolean),
  )
  const names: string[] = []
  for (const name of getSimilarArtists(artist)) {
    const key = name.toLowerCase()
    if (owned.has(key) || names.some((picked) => picked.toLowerCase() === key)) {
      continue
    }
    names.push(name)
    if (names.length >= PLAYING_NEIGHBOR_CAP) break
  }
  return names
}

/** "Because you have Nirvana, Pearl Jam, and Soundgarden". */
export function becauseLine(artists: string[]): string {
  const names = artists.filter(Boolean)
  if (names.length === 0) return ""
  if (names.length === 1) return `Because you have ${names[0]}`
  if (names.length === 2) {
    return `Because you have ${names[0]} and ${names[1]}`
  }
  const shown = names.slice(0, 3)
  const tail = names.length > 3 ? ", and others" : `, and ${shown[2]}`
  const head = names.length > 3 ? shown.join(", ") : shown.slice(0, 2).join(", ")
  return `Because you have ${head}${tail}`
}
