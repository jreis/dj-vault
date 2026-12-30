import { useEffect, useState } from "react"
import {
  looksLikeArtistQuery,
  titleCaseQuery,
} from "../lib/youtubeDiscover"
import { useVaultStore } from "../store/useVaultStore"
import { ChartsPanel } from "./ChartsPanel"
import { DiscoveryPanel } from "./DiscoveryPanel"
import { EraChartsPanel } from "./EraChartsPanel"
import { YoutubeSearchPanel } from "./YoutubeSearchPanel"

/**
 * Songs outside the vault. The library stays the home screen; this view
 * is opened on purpose and keeps the player beside it.
 */
export function DiscoverScreen() {
  const setDiscoverOpen = useVaultStore((s) => s.setDiscoverOpen)
  const requestYoutubeSearch = useVaultStore((s) => s.requestYoutubeSearch)
  const youtubeSearchQuery = useVaultStore((s) => s.youtubeSearchQuery)
  const [draft, setDraft] = useState(youtubeSearchQuery ?? "")

  useEffect(() => {
    setDraft(youtubeSearchQuery ?? "")
  }, [youtubeSearchQuery])

  useEffect(() => {
    document
      .getElementById("discover-screen")
      ?.scrollIntoView({ block: "start", behavior: "smooth" })
  }, [])

  const artistQuery = looksLikeArtistQuery(draft)
  const artistLabel = titleCaseQuery(draft)

  function search(playBestOf = false) {
    const query = draft.trim()
    if (!query) return
    requestYoutubeSearch(query, { playBestOf })
  }

  return (
    <div id="discover-screen" className="scroll-mt-24 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-vault-amber">
            Discover
          </h2>
          <p className="mt-1 text-sm text-vault-text">
            Songs outside the vault. Preview one, then add it.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDiscoverOpen(false)}
          className="shrink-0 rounded-lg border border-vault-border px-2.5 py-1.5 text-xs text-vault-muted hover:border-vault-amber hover:text-vault-amber"
        >
          Library
        </button>
      </div>

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          search(false)
        }}
      >
        <label className="min-w-0 flex-1 basis-40">
          <span className="sr-only">Search YouTube</span>
          <input
            id="discover-search"
            type="search"
            value={draft}
            placeholder="Artist or song"
            onChange={(event) => setDraft(event.target.value)}
            className="w-full rounded-lg border border-vault-border bg-vault-elevated px-3 py-2 text-sm text-vault-text placeholder:text-vault-muted/60 focus:border-vault-amber focus:outline-none"
          />
        </label>
        <button
          type="submit"
          disabled={!draft.trim()}
          className="rounded-lg border border-vault-border px-3 py-2 text-sm font-medium text-vault-text hover:border-vault-amber hover:text-vault-amber disabled:cursor-not-allowed disabled:opacity-40"
        >
          Search
        </button>
        {artistQuery && (
          <button
            type="button"
            onClick={() => search(true)}
            className="rounded-lg bg-vault-amber px-3 py-2 text-sm font-medium text-vault-ink hover:brightness-110"
          >
            Play best of {artistLabel}
          </button>
        )}
      </form>

      <YoutubeSearchPanel discover />
      <DiscoveryPanel defaultExpanded />
      <ChartsPanel />
      <EraChartsPanel />
    </div>
  )
}
