import { useEffect, useRef, useState } from "react"
import {
  ERA_SHELVES,
  eraShelf,
  type EraChartTrack,
  type EraChartsPayload,
  type EraShelfId,
} from "../lib/eraCharts"
import { fetchEraCharts } from "../lib/eraChartsApi"
import { chartKey } from "../lib/chartRank"
import { eraFromYear, guessTrackMeta } from "../lib/guessTrackMeta"
import { DiscoverError, searchYouTubeVideos } from "../lib/youtubeDiscover"
import { useToastStore } from "../store/useToastStore"
import { useVaultStore } from "../store/useVaultStore"
import type { Genre } from "../types"

type LoadStatus = "loading" | "ready" | "error"

export function EraChartsPanel() {
  const addTrack = useVaultStore((s) => s.addTrack)
  const play = useVaultStore((s) => s.play)
  const showToast = useToastStore((s) => s.show)

  const [shelfId, setShelfId] = useState<EraShelfId>("90s")
  const [status, setStatus] = useState<LoadStatus>("loading")
  const [payload, setPayload] = useState<EraChartsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [addingKey, setAddingKey] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    const ac = new AbortController()
    setStatus("loading")
    setError(null)
    fetchEraCharts(shelfId, ac.signal)
      .then((next) => {
        if (ac.signal.aborted) return
        setPayload(next)
        setStatus("ready")
      })
      .catch((err: unknown) => {
        if (ac.signal.aborted) return
        setError(
          err instanceof Error ? err.message : "That chart is unavailable right now.",
        )
        setStatus("error")
      })
    return () => ac.abort()
  }, [shelfId, reloadKey])

  function scrollToPlayer() {
    queueMicrotask(() => {
      document
        .querySelector('[aria-label="Player and queue"]')
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    })
  }

  async function playInVault(track: EraChartTrack) {
    const library = useVaultStore.getState().tracks
    const existing = library
      .filter((row) => chartKey(row.artist, row.title) === track.key)
      .sort((a, b) => b.score - a.score)[0]
    if (existing) {
      play(existing.id)
      showToast(`Playing “${existing.title}” from your vault`, "info")
      scrollToPlayer()
      return
    }

    const shelf = eraShelf(shelfId)
    setAddingKey(track.key)
    try {
      const found = await searchYouTubeVideos(
        `${track.artist} ${track.title}`,
        new Set(library.map((row) => row.youtubeId)),
      )
      const video = found.items[0]
      if (!video) {
        showToast(`No playable video for “${track.title}”.`, "error")
        return
      }
      if (!alive.current) return

      const meta = guessTrackMeta({
        query: `${track.artist} ${track.title} ${shelf.label}`,
        videoTitle: video.title,
        channelTitle: video.channelTitle,
      })
      const genre: Genre = shelf.genre ?? meta.genre
      const year = track.year ?? shelf.fallbackYear
      const added = addTrack({
        title: track.title,
        artist: track.artist,
        genre,
        era: eraFromYear(year),
        year,
        youtubeId: video.youtubeId,
        notes: `Most popular · ${shelf.label} · ${track.detail}`,
      })
      play(added.id)
      showToast(`Added “${track.title}” to the vault`, "success")
      scrollToPlayer()
    } catch (err: unknown) {
      if (!alive.current) return
      const message =
        err instanceof DiscoverError
          ? err.message
          : "Could not find a video for that song."
      showToast(message, "error")
    } finally {
      if (alive.current) setAddingKey(null)
    }
  }

  const tracks = payload?.shelf === shelfId ? (payload.tracks ?? []) : []
  const source = payload?.shelf === shelfId ? payload.source : eraShelf(shelfId).source
  const sourceUrl = payload?.shelf === shelfId ? payload.sourceUrl : null
  const decades = ERA_SHELVES.filter((shelf) => shelf.group === "decade")
  const scenes = ERA_SHELVES.filter((shelf) => shelf.group === "scene")

  return (
    <section
      aria-label="Most popular"
      className="mb-3 overflow-hidden rounded-xl border border-vault-border bg-vault-surface"
    >
      <div className="flex items-start justify-between gap-3 px-3 py-2.5 sm:px-4">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-vault-muted">
            Most popular
          </h2>
          <p className="mt-0.5 text-[10px] leading-relaxed text-vault-muted/80">
            {source}{" "}
            {sourceUrl && (
              <a
                href={sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-vault-border underline-offset-2 hover:text-vault-amber"
              >
                Wikipedia
              </a>
            )}
          </p>
        </div>
        {status === "error" && (
          <button
            type="button"
            onClick={() => setReloadKey((n) => n + 1)}
            className="shrink-0 rounded-md border border-vault-border px-2 py-1 text-[11px] text-vault-muted hover:border-vault-amber/50 hover:text-vault-amber"
          >
            Retry
          </button>
        )}
      </div>

      <div className="space-y-1.5 px-3 pb-2 sm:px-4">
        <ShelfRow label="Decades" shelves={decades} selected={shelfId} onSelect={setShelfId} />
        <ShelfRow label="Scenes" shelves={scenes} selected={shelfId} onSelect={setShelfId} />
      </div>

      {status === "loading" && (
        <p className="px-3 pb-3 text-xs text-vault-muted sm:px-4">
          Loading the {eraShelf(shelfId).label} chart…
        </p>
      )}
      {status === "error" && (
        <p className="px-3 pb-3 text-xs text-vault-red sm:px-4">{error}</p>
      )}
      {status === "ready" && tracks.length === 0 && (
        <p className="px-3 pb-3 text-xs text-vault-muted sm:px-4">
          Nothing on this chart.
        </p>
      )}

      {tracks.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto px-3 pb-3 sm:px-4">
          {tracks.map((track, index) => {
            const adding = addingKey === track.key
            return (
              <li
                key={track.key}
                className="flex w-44 shrink-0 flex-col rounded-lg border border-vault-border bg-vault-elevated/60 p-2"
              >
                <div className="flex gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-vault-border/40 font-mono text-[11px] text-vault-amber">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-vault-text" title={track.title}>
                      {track.title}
                    </p>
                    <p className="truncate text-[11px] text-vault-muted" title={track.artist}>
                      {track.artist}
                    </p>
                  </div>
                </div>
                <p className="mt-2 truncate text-[10px] text-vault-muted/80" title={track.detail}>
                  <a
                    href={track.pageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-vault-amber"
                  >
                    {track.detail}
                  </a>
                </p>
                <button
                  type="button"
                  disabled={adding}
                  onClick={() => void playInVault(track)}
                  className="mt-2 min-h-8 rounded-md border border-vault-amber/40 bg-vault-amber/10 px-2 text-[11px] font-medium text-vault-amber hover:bg-vault-amber/20 disabled:opacity-50"
                >
                  {adding ? "Finding…" : "Play"}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function ShelfRow({
  label,
  shelves,
  selected,
  onSelect,
}: {
  label: string
  shelves: readonly { id: EraShelfId; label: string }[]
  selected: EraShelfId
  onSelect: (id: EraShelfId) => void
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="w-14 shrink-0 pt-1 text-[10px] uppercase tracking-wide text-vault-muted/70">
        {label}
      </span>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {shelves.map((shelf) => {
          const active = shelf.id === selected
          return (
            <button
              key={shelf.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(shelf.id)}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-xs transition ${
                active
                  ? "border-vault-amber bg-vault-amber/15 font-medium text-vault-amber"
                  : "border-vault-border bg-vault-elevated text-vault-muted hover:border-vault-amber/40 hover:text-vault-text"
              }`}
            >
              {shelf.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
