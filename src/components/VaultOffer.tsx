import { useEffect, useMemo, useState } from "react"
import { guessTrackMeta } from "../lib/guessTrackMeta"
import { becauseLine, offerFromVault } from "../lib/vaultOffer"
import { youtubeThumbUrl } from "../lib/youtube"
import {
  isSameSong,
  searchYouTubeVideos,
  type DiscoverVideo,
} from "../lib/youtubeDiscover"
import { useToastStore } from "../store/useToastStore"
import { useVaultStore } from "../store/useVaultStore"

type LoadStatus = "loading" | "ready" | "error"

/**
 * On arrival, one artist the vault points to who is not already in it,
 * plus a few of their songs when YouTube search is available.
 */
export function VaultOffer() {
  const tracks = useVaultStore((s) => s.tracks)
  const playPreview = useVaultStore((s) => s.playPreview)
  const addTrack = useVaultStore((s) => s.addTrack)
  const requestYoutubeSearch = useVaultStore((s) => s.requestYoutubeSearch)
  const showToast = useToastStore((s) => s.show)
  const offer = useMemo(() => offerFromVault(tracks), [tracks])

  const [status, setStatus] = useState<LoadStatus>("loading")
  const [videos, setVideos] = useState<DiscoverVideo[]>([])
  const [addingId, setAddingId] = useState<string | null>(null)

  const artist = offer?.artist ?? ""

  useEffect(() => {
    if (!artist) return
    const ac = new AbortController()
    setStatus("loading")
    setVideos([])
    const exclude = new Set(
      useVaultStore.getState().tracks.map((track) => track.youtubeId),
    )
    searchYouTubeVideos(artist, exclude, ac.signal)
      .then((res) => {
        if (ac.signal.aborted) return
        setVideos(res.items)
        setStatus("ready")
      })
      .catch(() => {
        if (ac.signal.aborted) return
        setVideos([])
        setStatus("error")
      })
    return () => ac.abort()
  }, [artist])

  const songs = useMemo(() => {
    if (!offer) return []
    const library = tracks
    return videos
      .filter((video) => {
        if (library.some((track) => track.youtubeId === video.youtubeId)) {
          return false
        }
        const meta = guessTrackMeta({
          query: offer.artist,
          videoTitle: video.title,
          channelTitle: video.channelTitle,
        })
        return !library.some((track) => isSameSong(track, meta))
      })
      .slice(0, 4)
  }, [offer, tracks, videos])

  if (!offer) return null
  const suggested = offer

  function scrollToPlayer() {
    queueMicrotask(() => {
      document
        .querySelector('[aria-label="Player and queue"]')
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
    })
  }

  function playVideo(video: DiscoverVideo) {
    const meta = guessTrackMeta({
      query: suggested.artist,
      videoTitle: video.title,
      channelTitle: video.channelTitle,
    })
    playPreview({
      ...meta,
      artist: meta.artist || suggested.artist,
      youtubeId: video.youtubeId,
      notes: `Offered because you have ${suggested.because[0] ?? "your vault"}`,
    })
    showToast(`Playing “${meta.title}” — not in the vault yet`, "info")
    scrollToPlayer()
  }

  function addVideo(video: DiscoverVideo) {
    const meta = guessTrackMeta({
      query: suggested.artist,
      videoTitle: video.title,
      channelTitle: video.channelTitle,
    })
    setAddingId(video.youtubeId)
    addTrack({
      ...meta,
      artist: meta.artist || suggested.artist,
      youtubeId: video.youtubeId,
      notes: `Offered because you have ${suggested.because[0] ?? "your vault"}`,
    })
    setAddingId(null)
    showToast(`Added “${meta.title}” to the vault`, "success")
  }

  const line = becauseLine(suggested.because)

  return (
    <section
      aria-label="You might not know"
      className="mb-4 overflow-hidden rounded-xl border border-vault-border bg-vault-surface"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-2.5 sm:px-4">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-vault-muted">
            You might not know
          </h2>
          <p className="mt-0.5 truncate text-sm font-medium text-vault-text">
            {suggested.artist}
          </p>
          {line && (
            <p className="mt-0.5 text-[11px] text-vault-muted/80">{line}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => requestYoutubeSearch(suggested.artist)}
          className="shrink-0 rounded-lg border border-vault-border px-2.5 py-1.5 text-xs text-vault-muted hover:border-vault-amber hover:text-vault-amber"
        >
          Hear songs
        </button>
      </div>

      {status === "loading" && (
        <p className="px-3 pb-3 text-xs text-vault-muted sm:px-4">
          Looking up {suggested.artist}…
        </p>
      )}

      {status !== "loading" && songs.length === 0 && (
        <p className="px-3 pb-3 text-xs text-vault-muted sm:px-4">
          Hear a few {suggested.artist} songs, then add any you want to keep.
        </p>
      )}

      {songs.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto px-3 pb-3 sm:px-4">
          {songs.map((video) => {
            const meta = guessTrackMeta({
              query: suggested.artist,
              videoTitle: video.title,
              channelTitle: video.channelTitle,
            })
            const adding = addingId === video.youtubeId
            return (
              <li
                key={video.youtubeId}
                className="flex w-44 shrink-0 flex-col rounded-lg border border-vault-border bg-vault-elevated/60 p-2"
              >
                <div className="flex gap-2">
                  <img
                    src={video.thumbnailUrl || youtubeThumbUrl(video.youtubeId)}
                    alt=""
                    width={40}
                    height={40}
                    className="h-10 w-10 shrink-0 rounded-md object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-vault-text" title={meta.title}>
                      {meta.title}
                    </p>
                    <p className="truncate text-[11px] text-vault-muted" title={meta.artist}>
                      {meta.artist || suggested.artist}
                    </p>
                  </div>
                </div>
                <div className="mt-2 flex gap-1">
                  <button
                    type="button"
                    onClick={() => playVideo(video)}
                    className="min-h-8 flex-1 rounded-md border border-vault-border px-2 text-[11px] text-vault-text hover:border-vault-amber/50"
                  >
                    Play
                  </button>
                  <button
                    type="button"
                    disabled={adding}
                    onClick={() => addVideo(video)}
                    className="min-h-8 flex-1 rounded-md border border-vault-amber/40 bg-vault-amber/10 px-2 text-[11px] font-medium text-vault-amber hover:bg-vault-amber/20 disabled:opacity-50"
                  >
                    {adding ? "Adding…" : "Add"}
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
