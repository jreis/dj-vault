import { useEffect, useRef, useState } from "react"
import { fetchCharts } from "../lib/chartsApi"
import {
  chartKey,
  genreHintForSources,
  type ChartsPayload,
  type RankedChartTrack,
} from "../lib/chartRank"
import { guessTrackMeta } from "../lib/guessTrackMeta"
import { pauseActiveYtPlayer } from "../lib/youtubeApi"
import {
  DiscoverError,
  searchYouTubeVideos,
} from "../lib/youtubeDiscover"
import { useToastStore } from "../store/useToastStore"
import { useVaultStore } from "../store/useVaultStore"
import type { Genre } from "../types"

type LoadStatus = "loading" | "ready" | "error"

function sourceLine(track: RankedChartTrack): string {
  const first = track.sources[0]?.label ?? "Chart"
  if (track.sources.length <= 1) return first
  return `${first} +${track.sources.length - 1}`
}

export function ChartsPanel() {
  const addTrack = useVaultStore((s) => s.addTrack)
  const play = useVaultStore((s) => s.play)
  const showToast = useToastStore((s) => s.show)

  const [status, setStatus] = useState<LoadStatus>("loading")
  const [payload, setPayload] = useState<ChartsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [previewKey, setPreviewKey] = useState<string | null>(null)
  const [addingKey, setAddingKey] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      audioRef.current?.pause()
    }
  }, [])

  useEffect(() => {
    const ac = new AbortController()
    setStatus("loading")
    setError(null)
    fetchCharts(ac.signal)
      .then((next) => {
        if (ac.signal.aborted) return
        setPayload(next)
        setStatus("ready")
      })
      .catch((err: unknown) => {
        if (ac.signal.aborted) return
        setError(err instanceof Error ? err.message : "Charts are unavailable right now.")
        setStatus("error")
      })
    return () => ac.abort()
  }, [reloadKey])

  function stopPreview() {
    audioRef.current?.pause()
    setPreviewKey(null)
  }

  function togglePreview(track: RankedChartTrack) {
    if (!track.previewUrl) return
    if (previewKey === track.key) {
      stopPreview()
      return
    }
    const audio = audioRef.current ?? new Audio()
    audioRef.current = audio
    audio.src = track.previewUrl
    pauseActiveYtPlayer()
    void audio.play().then(
      () => {
        if (alive.current) setPreviewKey(track.key)
      },
      () => {
        if (!alive.current) return
        setPreviewKey(null)
        showToast("Preview could not start. Try Play.", "error")
      },
    )
    audio.onended = () => {
      if (alive.current) setPreviewKey((current) => (current === track.key ? null : current))
    }
  }

  function scrollToPlayer() {
    queueMicrotask(() => {
      document
        .querySelector('[aria-label="Player and queue"]')
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    })
  }

  async function playInVault(track: RankedChartTrack) {
    stopPreview()
    const library = useVaultStore.getState().tracks
    const existing = library
      .filter(
        (row) =>
          (track.youtubeId !== null && row.youtubeId === track.youtubeId) ||
          chartKey(row.artist, row.title) === track.key,
      )
      .sort((a, b) => b.score - a.score)[0]
    if (existing) {
      play(existing.id)
      showToast(`Playing “${existing.title}” from your vault`, "info")
      scrollToPlayer()
      return
    }

    setAddingKey(track.key)
    try {
      let youtubeId = track.youtubeId
      let videoTitle = `${track.artist} - ${track.title}`
      let channelTitle = track.artist
      if (!youtubeId) {
        const found = await searchYouTubeVideos(
          `${track.artist} ${track.title}`,
          new Set(library.map((row) => row.youtubeId)),
        )
        const video = found.items[0]
        if (!video) {
          showToast(`No playable video for “${track.title}”.`, "error")
          return
        }
        youtubeId = video.youtubeId
        videoTitle = video.title
        channelTitle = video.channelTitle
      }
      if (!alive.current) return

      const meta = guessTrackMeta({
        query: `${track.artist} ${track.title} ${track.sources.map((source) => source.label).join(" ")}`,
        videoTitle,
        channelTitle,
      })
      const genre: Genre =
        meta.genre === "Other"
          ? genreHintForSources(track.sources.map((source) => source.id))
          : meta.genre
      const added = addTrack({
        ...meta,
        title: track.title,
        artist: track.artist,
        genre,
        youtubeId,
        notes: `Best right now · ${sourceLine(track)}`,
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

  const tracks = payload?.tracks ?? []

  return (
    <section
      aria-label="Best right now"
      className="mb-3 overflow-hidden rounded-xl border border-vault-border bg-vault-surface"
    >
      <div className="flex items-start justify-between gap-3 px-3 py-2.5 sm:px-4">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-vault-muted">
            Best right now
          </h2>
          <p className="mt-0.5 text-[10px] text-vault-muted/80">
            Apple Music and Deezer charts
            {payload?.xEnabled ? ", plus songs people posted on X" : ""}.
            Preview is 30 seconds. Play adds the full song to your vault.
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

      {status === "loading" && (
        <p className="px-3 pb-3 text-xs text-vault-muted sm:px-4">Loading charts…</p>
      )}
      {status === "error" && (
        <p className="px-3 pb-3 text-xs text-vault-red sm:px-4">{error}</p>
      )}
      {status === "ready" && tracks.length === 0 && (
        <p className="px-3 pb-3 text-xs text-vault-muted sm:px-4">
          Nothing on the charts right now.
        </p>
      )}

      {tracks.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto px-3 pb-3 sm:px-4">
          {tracks.map((track) => {
            const page = track.sources.find((source) => source.pageUrl)?.pageUrl
            const playingPreview = previewKey === track.key
            const adding = addingKey === track.key
            return (
              <li
                key={track.key}
                className="flex w-44 shrink-0 flex-col rounded-lg border border-vault-border bg-vault-elevated/60 p-2"
              >
                <div className="flex gap-2">
                  {track.artworkUrl ? (
                    <img
                      src={track.artworkUrl}
                      alt=""
                      width={48}
                      height={48}
                      className="h-12 w-12 shrink-0 rounded-md object-cover"
                    />
                  ) : (
                    <div
                      aria-hidden
                      className="h-12 w-12 shrink-0 rounded-md bg-vault-border/40"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-vault-text" title={track.title}>
                      {track.title}
                    </p>
                    <p className="truncate text-[11px] text-vault-muted" title={track.artist}>
                      {track.artist}
                    </p>
                  </div>
                </div>
                <p className="mt-2 truncate text-[10px] text-vault-muted/80" title={sourceLine(track)}>
                  {page ? (
                    <a
                      href={page}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-vault-amber"
                    >
                      {sourceLine(track)}
                    </a>
                  ) : (
                    sourceLine(track)
                  )}
                </p>
                <div className="mt-2 flex gap-1">
                  {track.previewUrl && (
                    <button
                      type="button"
                      aria-pressed={playingPreview}
                      onClick={() => togglePreview(track)}
                      className="min-h-8 flex-1 rounded-md border border-vault-border px-2 text-[11px] text-vault-text hover:border-vault-amber/50"
                    >
                      {playingPreview ? "Stop" : "Preview"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={adding}
                    onClick={() => void playInVault(track)}
                    className="min-h-8 flex-1 rounded-md border border-vault-amber/40 bg-vault-amber/10 px-2 text-[11px] font-medium text-vault-amber hover:bg-vault-amber/20 disabled:opacity-50"
                  >
                    {adding ? "Finding…" : "Play"}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
