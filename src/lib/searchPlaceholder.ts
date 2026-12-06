const EXAMPLE_COUNT = 3

/**
 * Grey hint in the library search box. Names come from this vault, with the
 * artists who have the most songs first.
 */
export function vaultSearchPlaceholder(
  tracks: readonly { artist: string }[],
): string {
  const byName = new Map<
    string,
    { name: string; count: number; index: number }
  >()
  for (const track of tracks) {
    const name = track.artist.trim()
    if (!name) continue
    const key = name.toLowerCase()
    const existing = byName.get(key)
    if (existing) {
      existing.count += 1
    } else {
      byName.set(key, { name, count: 1, index: byName.size })
    }
  }

  const names = [...byName.values()]
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .slice(0, EXAMPLE_COUNT)
    .map((entry) => entry.name)

  if (names.length === 0) return "Search the vault"
  return `${names.join(", ")}…`
}
