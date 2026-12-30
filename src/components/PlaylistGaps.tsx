import { useEffect, useMemo, useState } from "react"
import {
  eraShelf,
  type EraChartTrack,
  type EraChartsPayload,
  type EraShelfId,
} from "../lib/eraCharts"
import { fetchEraCharts } from "../lib/eraChartsApi"
import { eraFromYear, guessTrackMeta } from "../lib/guessTrackMeta"
import { songsMissingFromVault } from "../lib/playlistGaps"
import { DiscoverError, searchYouTubeVideos } from "../lib/youtubeDiscover"
import { useToastStore } from "../store/useToastStore"
import {
  useVaultStore,
  type DiscoveredTrackInput,
} from "../store/useVaultStore"

type LoadStatus = "loading" | "ready" | "error"

/**
 * Well-known songs on this set's chart that are not already in the vault.
 * Play previews. Add keeps the song.
 */
export function PlaylistGaps({ shelfId }: { shelfId: EraShelfId }) {
  const tracks = useVaultStore((s) => s.tracks)
  const playPreview = useVaultStore((s) => s.playPreview)
  const addTrack = useVaultStore((s) => s.addTrack)
  const showToast = useToastStore((s) => s.show)
  const shelf = eraShelf(shelfId)

  const [status, setStatus] = useState<LoadStatus>("loading")
  const [payload, setPayload] = useState<EraChartsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  useEffect(() => {
    const ac = new AbortController()
    setStatus("loading")
    setPayload(null)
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
          err instanceof Error
            ? err.message
            : "That chart is unavailable right now.",
        )
        setStatus("error")
      })
    return () => ac.abort()
  }, [shelfId, reloadKey])

  const chart = payload?.shelf === shelfId ? payload.tracks : []
  const missing = useMemo(() => {
    const rows = payload?.shelf === shelfId ? payload.tracks : []
    return songsMissingFromVault(rows, tracks)
  }, [payload, shelfId, tracks])

  function scrollToPlayer() {
    queueMicrotask(() => {
      document
        .querySelector('[aria-label="Player and queue"]')
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    })
  }

  async function findVideo(song: EraChartTrack) {
    const library = useVaultStore.getState().tracks
    const found = await searchYouTubeVideos(
      `${song.artist} ${song.title}`,
      new Set(library.map((row) => row.youtubeId)),
    )
    const video = found.items[0]
    if (!video) {
      showToast(`No playable video for “${song.title}”.`, "error")
      return null
    }
    const guessed = guessTrackMeta({
      query: `${song.artist} ${song.title} ${shelf.label}`,
      videoTitle: video.title,
      channelTitle: video.channelTitle,
    })
    const year = song.year ?? shelf.fallbackYear
    const input: DiscoveredTrackInput = {
      title: song.title,
      artist: song.artist,
      genre: shelf.genre ?? guessed.genre,
      era: eraFromYear(year),
      year,
      youtubeId: video.youtubeId,
      notes: `Well known · ${shelf.label} · ${song.detail}`,
    }
    return input
  }

  async function playSong(song: EraChartTrack) {
    setBusyKey(song.key)
    try {
      const input = await findVideo(song)
      if (!input) return
      playPreview(input)
      showToast(`Playing “${song.title}” — not in the vault yet`, "info")
      scrollToPlayer()
    } catch (err: unknown) {
      const message =
        err instanceof DiscoverError
          ? err.message
          : "Could not find a video for that song."
      showToast(message, "error")
    } finally {
      setBusyKey(null)
    }
  }

  async function addSong(song: EraChartTrack) {
    setBusyKey(song.key)
    try {
      const input = await findVideo(song)
      if (!input) return
      addTrack(input)
      showToast(`Added “${song.title}” to the vault`, "success")
    } catch (err: unknown) {
      const message =
        err instanceof DiscoverError
          ? err.message
          : "Could not find a video for that song."
      showToast(message, "error")
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div role="tabpanel" aria-label="You might not have">
      <p className="mb-3 text-[11px] leading-relaxed text-vault-muted/80">
        {shelf.source} Songs already in the vault are left off.
      </p>
      {status === "loading" && (
        <p className="py-8 text-sm text-vault-muted">
          Loading well-known {shelf.label.toLowerCase()}…
        </p>
      )}
      {status === "error" && (
        <div className="flex items-center gap-3 py-8">
          <p className="text-sm text-vault-red">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((n) => n + 1)}
            className="rounded-md border border-vault-border px-2 py-1 text-xs text-vault-muted hover:border-vault-amber hover:text-vault-amber"
          >
            Retry
          </button>
        </div>
      )}
      {status === "ready" && chart.length === 0 && (
        <p className="py-8 text-sm text-vault-muted">Nothing on this chart.</p>
      )}
      {status === "ready" && chart.length > 0 && missing.length === 0 && (
        <p className="py-8 text-sm text-vault-muted">
          You already have the well-known {shelf.label.toLowerCase()} songs.
        </p>
      )}
      {missing.length > 0 && (
        <ol>
          {missing.map((song, index) => {
            const busy = busyKey === song.key
            return (
              <li
                key={song.key}
                className="flex items-center gap-3 border-t border-vault-border py-2.5"
              >
                <span className="w-6 text-right font-mono text-xs text-vault-muted">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{song.title}</p>
                  <p className="truncate text-xs text-vault-muted">
                    {song.artist}
                    {" · "}
                    {song.detail}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void playSong(song)}
                  className="w-14 text-xs text-vault-muted hover:text-vault-text disabled:opacity-40"
                >
                  Play
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void addSong(song)}
                  className="text-xs text-vault-amber hover:brightness-110 disabled:opacity-40"
                >
                  {busy ? "…" : "Add"}
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
