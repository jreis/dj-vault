import type { Track } from "../types.ts"

/** First library row. Playback starts here when nothing is selected. */
export function firstTrackId(tracks: readonly { id: string }[]): string | null {
  return tracks[0]?.id ?? null
}

/**
 * The old score-desc track list, including its reverse-title tie break.
 * Used once so a saved vault keeps the rows people already see.
 */
export function legacyVoteOrder<T extends { score: number; title: string }>(
  tracks: readonly T[],
): T[] {
  return [...tracks].sort((a, b) => {
    const byScore = b.score - a.score
    if (byScore !== 0) return byScore
    return b.title.localeCompare(a.title)
  })
}

/**
 * Move `fromId` onto `toId`'s slot.
 * Returns the same array when either id is missing or they are the same row.
 */
export function reorderIds(
  ids: readonly string[],
  fromId: string,
  toId: string,
): string[] {
  const from = ids.indexOf(fromId)
  const to = ids.indexOf(toId)
  if (from < 0 || to < 0 || from === to) return ids as string[]
  const next = [...ids]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item!)
  return next
}

/**
 * Move `id` one step among the rows on screen.
 * Hidden rows stay where they are. The two visible rows trade places
 * in the full list.
 */
export function moveIdByOne(
  ids: readonly string[],
  id: string,
  direction: -1 | 1,
  visibleIds: readonly string[],
): string[] {
  const index = visibleIds.indexOf(id)
  if (index < 0) return ids as string[]
  const target = visibleIds[index + direction]
  if (!target) return ids as string[]
  return reorderIds(ids, id, target)
}

export function reorderTracks(
  tracks: readonly Track[],
  fromId: string,
  toId: string,
): Track[] {
  const from = tracks.findIndex((track) => track.id === fromId)
  const to = tracks.findIndex((track) => track.id === toId)
  if (from < 0 || to < 0 || from === to) return tracks as Track[]
  const next = [...tracks]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item!)
  return next
}

export function moveTracks(
  tracks: readonly Track[],
  id: string,
  direction: -1 | 1,
  visibleIds: readonly string[],
): Track[] {
  const index = visibleIds.indexOf(id)
  if (index < 0) return tracks as Track[]
  const target = visibleIds[index + direction]
  if (!target) return tracks as Track[]
  return reorderTracks(tracks, id, target)
}
