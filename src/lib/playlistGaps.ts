import { chartKey } from "./chartRank.ts"
import type { EraChartTrack, EraShelfId } from "./eraCharts.ts"

/**
 * Curated sets that have a chart of songs people already know.
 * Metal and the other crates do not: those radio lists are not a metal canon.
 */
const GAP_SHELF_BY_PLAYLIST: Record<string, EraShelfId> = {
  "jason-grunge": "grunge",
  "jason-punk-energy": "punk",
}

export function playlistGapShelf(playlistId: string): EraShelfId | null {
  return GAP_SHELF_BY_PLAYLIST[playlistId] ?? null
}

/** Chart rows whose song is not already in the vault. Chart order stays. */
export function songsMissingFromVault(
  chart: readonly EraChartTrack[],
  owned: readonly { artist: string; title: string }[],
): EraChartTrack[] {
  const have = new Set(owned.map((song) => chartKey(song.artist, song.title)))
  return chart.filter(
    (song) => !have.has(chartKey(song.artist, song.title)),
  )
}
