import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import { formatClock } from "../lib/clock"
import { SEED_TRACKS } from "../data/seedTracks"
import { findPlayableTrack, seedsForPlaylist } from "../lib/playlistPlayback"
import { useVaultStore } from "../store/useVaultStore"
import { rankTracksByScore } from "../lib/filterTracks"
import {
  formatStartTime,
  youtubeThumbUrl,
  youtubeWatchUrl,
} from "../lib/youtube"
import {
  createYouTubePlayer,
  pauseActiveYtPlayer,
  resumeActiveYtPlayer,
  setActiveYtPlayer,
  youtubeErrorMessage,
  type YtPlayer,
} from "../lib/youtubeApi"
import {
  fetchEmbedAlternate,
  isMisassignedRickroll,
} from "../lib/youtubeDiscover"
import {
  bindMediaSession,
  syncScreenWakeLock,
  type MediaSessionLike,
  type WakeLockLike,
  type WakeLockSentinelLike,
} from "../lib/playbackSession"
import { shouldAwardListenVote } from "../lib/listenVote"
import {
  embedDrift,
  observedEmbedVideoId,
  type EmbedDrift,
} from "../lib/playbackOrder"
import type { Track } from "../types"
import { AudioVisualizer } from "./AudioVisualizer"
import { AddToPlaylistMenu } from "./AddToPlaylistMenu"
import { ShareTrackButton } from "./ShareTrackButton"
import { useToastStore } from "../store/useToastStore"

/** Auto-skip delay after an unavailable embed so the user can read the message. */
const UNAVAILABLE_SKIP_MS = 2500
/** Give up after the original plus this many replacement uploads fail. */
const MAX_EMBED_TRIES = 3
/** Ignore playhead samples briefly after a seek so the thumb does not snap back. */
const SCRUB_LOCK_MS = 700

export function Player() {
  const tracks = useVaultStore((s) => s.tracks)
  const heldTracks = useVaultStore((s) => s.heldTracks)
  const publishedSeeds = useVaultStore((s) => s.publishedSeeds)
  const guestTracks = useVaultStore((s) => s.guestTracks)
  const previewTrack = useVaultStore((s) => s.previewTrack)
  const addPreviewToVault = useVaultStore((s) => s.addPreviewToVault)
  const nowPlayingId = useVaultStore((s) => s.nowPlayingId)
  const isPlaying = useVaultStore((s) => s.isPlaying)
  const queue = useVaultStore((s) => s.queue)
  const playNext = useVaultStore((s) => s.playNext)
  const playPrev = useVaultStore((s) => s.playPrev)
  const togglePlayback = useVaultStore((s) => s.togglePlayback)
  const stop = useVaultStore((s) => s.stop)
  const dequeue = useVaultStore((s) => s.dequeue)
  const clearQueue = useVaultStore((s) => s.clearQueue)
  const play = useVaultStore((s) => s.play)
  const moveQueue = useVaultStore((s) => s.moveQueue)
  const playSet = useVaultStore((s) => s.playSet)
  const setSimilarTo = useVaultStore((s) => s.setSimilarTo)
  const similarToId = useVaultStore((s) => s.similarToId)
  const setMode = useVaultStore((s) => s.setMode)
  const setSetMode = useVaultStore((s) => s.setSetMode)
  const replaceYoutubeId = useVaultStore((s) => s.replaceYoutubeId)
  const showToast = useToastStore((s) => s.show)

  const resolve = (id: string) =>
    findPlayableTrack(id, {
      library: tracks,
      held: heldTracks,
      seeds: seedsForPlaylist(publishedSeeds, SEED_TRACKS),
      guestTracks,
      previewTrack,
    })

  const current = nowPlayingId ? resolve(nowPlayingId) : undefined
  const isPreview = Boolean(
    previewTrack && current && previewTrack.id === current.id,
  )
  const queueTracks = queue
    .map((id) => resolve(id))
    .filter((t): t is Track => Boolean(t))

  const setSize = (current ? 1 : 0) + queueTracks.length

  const hostRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YtPlayer | null>(null)
  /** Track id the player was last wired for — guards stale async callbacks. */
  const wiredTrackIdRef = useRef<string | null>(null)
  const playNextRef = useRef(playNext)
  playNextRef.current = playNext
  const maxHeardRef = useRef(0)
  const endedFromErrorRef = useRef(false)
  /** Playhead sample from the previous tick, for detecting a restart. */
  const lastTimeRef = useRef(0)
  /** True once this mount has actually played the vault video. */
  const sawExpectedRef = useRef(false)
  /** Length of the vault upload, sampled before a suggestion replaces it. */
  const vaultDurationRef = useRef(0)
  /** ENDED and a YouTube suggestion can both ask to advance. Do it once. */
  const advancedRef = useRef(false)
  const followRef = useRef<(player: YtPlayer, forced?: EmbedDrift) => void>(
    () => {},
  )
  const embedTriesRef = useRef<{ trackId: string; ids: Set<string> }>({
    trackId: "",
    ids: new Set(),
  })

  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [findingAlternate, setFindingAlternate] = useState(false)
  const [playerReady, setPlayerReady] = useState(false)
  const [apiError, setApiError] = useState<string | null>(null)
  const [playhead, setPlayhead] = useState({ time: 0, duration: 0 })
  const scrubbingRef = useRef(false)
  const scrubLockUntilRef = useRef(0)

  const trackId = current?.id ?? null
  const videoId = current?.youtubeId ?? null
  const startSeconds = current?.startSeconds && current.startSeconds > 0
    ? Math.floor(current.startSeconds)
    : 0
  const trackTitle = current?.title ?? ""
  const trackArtist = current?.artist ?? ""

  // Keep the latest clip guard for the player effect and the 1s tick.
  useEffect(() => {
    followRef.current = (player, forced) => {
      if (!trackId || !videoId) return
      if (wiredTrackIdRef.current !== trackId) return
      let currentTime = lastTimeRef.current
      let duration = 0
      let dataId: string | undefined
      let videoUrl: string | undefined
      try {
        const t = player.getCurrentTime()
        if (Number.isFinite(t)) currentTime = t
        const d = player.getDuration()
        if (Number.isFinite(d)) duration = d
        try {
          dataId = player.getVideoData?.()?.video_id
        } catch {
          dataId = undefined
        }
        try {
          videoUrl = player.getVideoUrl?.()
        } catch {
          videoUrl = undefined
        }
      } catch {
        if (!forced) return
      }
      const actual = observedEmbedVideoId({
        expectedVideoId: videoId,
        dataId,
        videoUrl,
      })
      if (actual === videoId) {
        sawExpectedRef.current = true
        if (duration > 0) vaultDurationRef.current = duration
      }
      const drift =
        forced ??
        embedDrift({
          expectedVideoId: videoId,
          actualVideoId: actual,
          startSeconds,
          previousTime: lastTimeRef.current,
          currentTime,
          duration,
          vaultDuration: vaultDurationRef.current,
          sawExpected: sawExpectedRef.current,
        })
      if (drift === "stay") {
        if (currentTime > maxHeardRef.current) maxHeardRef.current = currentTime
        lastTimeRef.current = currentTime
        return
      }
      const cue = startSeconds > 0 ? startSeconds : 0
      if (drift === "recue" || drift === "restore") {
        try {
          // stopVideo drops a same-channel suggestion that already started.
          player.stopVideo()
          if (drift === "restore") player.loadVideoById(videoId, cue)
          else player.seekTo(cue, true)
          player.playVideo()
        } catch {
          // iframe may be tearing down
        }
        lastTimeRef.current = cue
        return
      }
      if (advancedRef.current) return
      advancedRef.current = true
      try {
        player.stopVideo()
      } catch {
        // already gone
      }
      playNextRef.current()
      // Same vault song again: replay the cue. A new id remounts the player.
      if (useVaultStore.getState().nowPlayingId === trackId) {
        try {
          player.seekTo(cue, true)
          player.playVideo()
        } catch {
          // iframe may be tearing down
        }
        advancedRef.current = false
        lastTimeRef.current = cue
      }
    }
  }, [trackId, videoId, startSeconds])

  // Lock page scroll while Set Mode is open.
  useEffect(() => {
    if (!setMode) return
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [setMode])

  // Mount / remount YouTube player when the vault track changes.
  useEffect(() => {
    if (!trackId || !videoId) {
      setActiveYtPlayer(null)
      playerRef.current?.destroy()
      playerRef.current = null
      wiredTrackIdRef.current = null
      setUnavailable(null)
      setFindingAlternate(false)
      setPlayerReady(false)
      setApiError(null)
      return
    }

    if (embedTriesRef.current.trackId !== trackId) {
      embedTriesRef.current = { trackId, ids: new Set() }
    }

    wiredTrackIdRef.current = trackId
    maxHeardRef.current = startSeconds
    lastTimeRef.current = startSeconds
    sawExpectedRef.current = false
    vaultDurationRef.current = 0
    advancedRef.current = false
    endedFromErrorRef.current = false
    setUnavailable(null)
    setFindingAlternate(false)
    setPlayerReady(false)
    setApiError(null)

    let cancelled = false
    let skipTimer: ReturnType<typeof setTimeout> | null = null
    const ac = new AbortController()
    const host = hostRef.current
    if (!host) return

    // YT.Player replaces the host node; keep a stable mount point via a child.
    host.replaceChildren()
    const mount = document.createElement("div")
    mount.className = "h-full w-full"
    host.appendChild(mount)

    playerRef.current?.destroy()
    playerRef.current = null

    const scheduleSkip = () => {
      if (skipTimer) clearTimeout(skipTimer)
      skipTimer = setTimeout(() => {
        if (cancelled || wiredTrackIdRef.current !== trackId) return
        playNextRef.current()
      }, UNAVAILABLE_SKIP_MS)
    }

    const giveUp = (message: string) => {
      if (cancelled || wiredTrackIdRef.current !== trackId) return
      endedFromErrorRef.current = true
      setFindingAlternate(false)
      setUnavailable(message)
      scheduleSkip()
    }

    const lookForAlternate = (reason: string) => {
      embedTriesRef.current.ids.add(videoId)
      if (embedTriesRef.current.ids.size >= MAX_EMBED_TRIES) {
        giveUp(reason)
        return
      }
      setUnavailable(reason)
      setFindingAlternate(true)
      void fetchEmbedAlternate(
        { title: trackTitle, artist: trackArtist, youtubeId: videoId },
        embedTriesRef.current.ids,
        ac.signal,
      )
        .then((alt) => {
          if (cancelled || wiredTrackIdRef.current !== trackId) return
          if (alt) {
            embedTriesRef.current.ids.add(alt.youtubeId)
            replaceYoutubeId(trackId, alt.youtubeId)
            showToast(
              `Playing another version of “${trackTitle}”`,
              "info",
            )
            return
          }
          giveUp(reason)
        })
        .catch(() => {
          if (cancelled || ac.signal.aborted) return
          giveUp(reason)
        })
    }

    // Never start the rickroll upload for a different song.
    if (
      isMisassignedRickroll({
        title: trackTitle,
        artist: trackArtist,
        youtubeId: videoId,
      })
    ) {
      lookForAlternate("Couldn't find the right video for this song.")
      return () => {
        cancelled = true
        ac.abort()
        if (skipTimer) clearTimeout(skipTimer)
        setActiveYtPlayer(null)
        playerRef.current?.destroy()
        playerRef.current = null
      }
    }

    createYouTubePlayer({
      element: mount,
      videoId,
      startSeconds: startSeconds > 0 ? startSeconds : undefined,
      autoplay: isPlaying,
      onReady: () => {
        if (cancelled || wiredTrackIdRef.current !== trackId) return
        setPlayerReady(true)
      },
      onEnded: () => {
        if (cancelled || wiredTrackIdRef.current !== trackId) return
        // Stop before anything else so YouTube cannot roll a same-channel
        // suggestion while we award the listen and advance.
        try {
          playerRef.current?.stopVideo()
        } catch {
          // already gone
        }
        let duration = 0
        try {
          duration = playerRef.current?.getDuration() ?? 0
        } catch {
          duration = 0
        }
        if (
          shouldAwardListenVote({
            durationSec: duration,
            maxHeardSec: maxHeardRef.current,
            alreadyAwarded: useVaultStore
              .getState()
              .listenAwardedIds.includes(trackId),
            downvotedThisSession: useVaultStore
              .getState()
              .sessionDownvotes.includes(trackId),
            endedFromError: endedFromErrorRef.current,
            startSeconds,
          })
        ) {
          useVaultStore.getState().awardCompletedListen(trackId)
        }
        const player = playerRef.current
        if (player) followRef.current(player, "advance")
        else if (!advancedRef.current) {
          advancedRef.current = true
          playNextRef.current()
        }
      },
      onPlaying: (player) => {
        if (cancelled || wiredTrackIdRef.current !== trackId) return
        followRef.current(player)
      },
      onError: (code) => {
        if (cancelled || wiredTrackIdRef.current !== trackId) return
        lookForAlternate(youtubeErrorMessage(code))
      },
    })
      .then((player) => {
        if (cancelled || wiredTrackIdRef.current !== trackId) {
          player.destroy()
          return
        }
        playerRef.current = player
        setActiveYtPlayer(player)
      })
      .catch((err: unknown) => {
        if (cancelled || wiredTrackIdRef.current !== trackId) return
        const msg =
          err instanceof Error ? err.message : "Could not load YouTube player"
        setApiError(msg)
        giveUp("Player failed to load")
      })

    return () => {
      cancelled = true
      ac.abort()
      if (skipTimer) clearTimeout(skipTimer)
      setActiveYtPlayer(null)
      playerRef.current?.destroy()
      playerRef.current = null
    }
  }, [trackId, videoId, startSeconds, trackTitle, trackArtist, replaceYoutubeId, showToast])

  useEffect(() => {
    if (!playerReady || !isPlaying) return
    const tick = () => {
      const player = playerRef.current
      if (!player) return
      followRef.current(player)
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [playerReady, isPlaying, trackId])

  useEffect(() => {
    setPlayhead({ time: startSeconds, duration: 0 })
    scrubbingRef.current = false
  }, [trackId, startSeconds])

  useEffect(() => {
    if (!playerReady || !trackId) return
    const sample = () => {
      if (scrubbingRef.current || Date.now() < scrubLockUntilRef.current) return
      const player = playerRef.current
      if (!player) return
      let time = 0
      let duration = 0
      try {
        const t = player.getCurrentTime()
        const d = player.getDuration()
        if (Number.isFinite(t)) time = t
        if (Number.isFinite(d) && d > 0) duration = d
      } catch {
        return
      }
      setPlayhead((prev) => {
        if (
          Math.abs(prev.time - time) < 0.2 &&
          Math.abs(prev.duration - duration) < 0.2
        ) {
          return prev
        }
        return { time, duration }
      })
    }
    sample()
    const timer = window.setInterval(sample, 500)
    return () => window.clearInterval(timer)
  }, [playerReady, trackId])

  useEffect(() => {
    if (!playerReady) return
    if (isPlaying) resumeActiveYtPlayer()
    else pauseActiveYtPlayer()
  }, [isPlaying, playerReady])

  useEffect(() => {
    const session = navigator.mediaSession as MediaSessionLike | undefined
    bindMediaSession(
      session ?? null,
      current
        ? {
            title: current.title,
            artist: current.artist,
            artworkUrl: youtubeThumbUrl(current.youtubeId),
          }
        : null,
      {
        onPlay: () => {
          if (!useVaultStore.getState().isPlaying) {
            useVaultStore.getState().togglePlayback()
          } else {
            resumeActiveYtPlayer()
          }
        },
        onPause: () => {
          if (useVaultStore.getState().isPlaying) {
            useVaultStore.getState().togglePlayback()
          }
        },
        onNext: () => playNext(),
        onPrev: () => playPrev(),
      },
    )
    return () => bindMediaSession(session ?? null, null, {})
  }, [current, playNext, playPrev])

  useEffect(() => {
    const api = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock
    let sentinel: WakeLockSentinelLike | null = null
    let cancelled = false

    const sync = async () => {
      const hold =
        Boolean(trackId) &&
        useVaultStore.getState().isPlaying &&
        document.visibilityState === "visible"
      const next = await syncScreenWakeLock(api, hold, sentinel)
      if (cancelled) {
        void next?.release()
        return
      }
      sentinel = next
    }

    const onVis = () => {
      void sync()
      if (
        document.visibilityState === "visible" &&
        trackId &&
        useVaultStore.getState().isPlaying
      ) {
        resumeActiveYtPlayer()
      }
    }

    void sync()
    document.addEventListener("visibilitychange", onVis)
    return () => {
      cancelled = true
      document.removeEventListener("visibilitychange", onVis)
      void sentinel?.release()
    }
  }, [trackId, isPlaying])

  const skipLabel = useMemo(() => {
    if (!unavailable) return null
    if (findingAlternate) {
      return trackTitle
        ? `Looking for another version of “${trackTitle}”…`
        : "Looking for another version…"
    }
    const hasQueue = queue.length > 0
    return hasQueue ? "Skipping to next in queue…" : "Skipping to next track…"
  }, [unavailable, queue.length, findingAlternate, trackTitle])

  function startTopSet() {
    const top = rankTracksByScore(tracks)
      .slice(0, 5)
      .map((t) => t.id)
    if (top.length) playSet(top)
  }

  const canSeek =
    playerReady && !unavailable && playhead.duration > startSeconds + 0.25
  const rangeMax = canSeek ? playhead.duration : startSeconds + 1
  const shownTime = canSeek
    ? Math.min(Math.max(playhead.time, startSeconds), playhead.duration)
    : startSeconds
  const span = canSeek ? playhead.duration - startSeconds : 0
  const playheadPct =
    span > 0
      ? Math.min(100, Math.max(0, ((shownTime - startSeconds) / span) * 100))
      : 0
  const playheadStyle = { "--playhead": `${playheadPct}%` } as CSSProperties

  function commitPlayhead(raw: number) {
    scrubbingRef.current = false
    const max = canSeek ? playhead.duration : raw
    const next = Math.min(Math.max(raw, startSeconds), max)
    scrubLockUntilRef.current = Date.now() + SCRUB_LOCK_MS
    lastTimeRef.current = next
    setPlayhead((prev) => ({ ...prev, time: next }))
    const player = playerRef.current
    if (!player || !canSeek) return
    try {
      player.seekTo(next, true)
    } catch {
      /* player torn down between pointerdown and pointerup */
    }
  }

  // Single tree: set mode is CSS/layout only so the YT host never unmounts mid-track.
  return (
    <div
      className={
        setMode
          ? "set-mode-shell fixed inset-0 z-[100] flex flex-col overflow-hidden bg-stone-950 text-stone-50"
          : "flex flex-col gap-4"
      }
      role={setMode ? "dialog" : undefined}
      aria-modal={setMode ? true : undefined}
      aria-label={setMode ? "Set mode" : undefined}
    >
      {setMode && current && (
        <div
          className="pointer-events-none absolute inset-0 opacity-30"
          aria-hidden
        >
          <img
            src={youtubeThumbUrl(current.youtubeId)}
            alt=""
            className="h-full w-full scale-110 object-cover blur-3xl"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-stone-950/40 via-stone-950/85 to-stone-950" />
        </div>
      )}

      {setMode && (
        <header className="relative z-10 flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="set-mode-live inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-amber-400">
              <span className="set-mode-live-dot h-1.5 w-1.5 rounded-full bg-amber-400" />
              Live set
            </span>
            <p className="truncate text-xs text-stone-400 sm:text-sm">
              {setSize > 0 ? (
                <>
                  <span className="font-mono text-amber-400">{setSize}</span> in
                  set
                  {queueTracks.length > 0 && (
                    <span className="text-stone-500">
                      {" "}
                      · {queueTracks.length} up next
                    </span>
                  )}
                </>
              ) : (
                "Nothing in the set yet"
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden text-[11px] text-stone-500 sm:inline">
              <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-stone-300">
                f
              </kbd>{" "}
              or{" "}
              <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-stone-300">
                Esc
              </kbd>{" "}
              exit
            </span>
            <button
              type="button"
              onClick={() => setSetMode(false)}
              className="min-h-9 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-stone-200 hover:border-amber-500/50 hover:text-amber-400"
            >
              Exit
            </button>
          </div>
        </header>
      )}

      <div
        className={
          setMode
            ? "relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 overflow-y-auto px-4 py-5 sm:px-6 lg:flex-row lg:items-start lg:overflow-hidden"
            : "contents"
        }
      >
        {/* Main player column */}
        <div
          className={
            setMode
              ? "flex min-w-0 flex-1 flex-col gap-4"
              : "deck-card min-w-0 overflow-hidden rounded-xl border border-vault-border bg-vault-surface shadow-lg"
          }
        >
          {!setMode && (
            <div className="flex min-w-0 items-center justify-between gap-2 border-b border-vault-border px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-vault-muted">
                  Now playing
                </h2>
                {isPreview && (
                  <span className="rounded-full border border-vault-amber/40 bg-vault-amber/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-vault-amber">
                    Preview
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {setSize > 1 && (
                  <span className="text-[10px] font-medium uppercase tracking-wide text-vault-amber">
                    Multi-track · {setSize}
                  </span>
                )}
                {current && (
                  <button
                    type="button"
                    onClick={() => setSetMode(true)}
                    className="rounded-md border border-vault-border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-vault-muted transition hover:border-vault-amber hover:text-vault-amber"
                    title="Open set mode (f)"
                  >
                    Set mode
                  </button>
                )}
              </div>
            </div>
          )}

          {current ? (
            <>
              {/* Stable video host — never conditionally unmounted */}
              <div
                className={
                  setMode
                    ? "relative aspect-video w-full max-h-[min(56vh,720px)] overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/10"
                    : "relative aspect-video w-full bg-black"
                }
              >
                <div ref={hostRef} className="h-full w-full" />
                {/* Audio visualizer overlay - only in set mode */}
                {setMode && playerReady && !unavailable && (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-end justify-center p-4">
                    <div className="h-32 w-full max-w-2xl rounded-lg bg-gradient-to-t from-black/60 to-transparent p-4">
                      <AudioVisualizer
                        active={playerReady && !unavailable}
                        variant="bars"
                        theme="amber"
                      />
                    </div>
                  </div>
                )}
                {unavailable && (
                  <div
                    className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-stone-950/92 p-6 text-center backdrop-blur-sm"
                    role="alert"
                  >
                    <p className="text-sm font-semibold text-vault-red">
                      Video unavailable
                    </p>
                    <p className="max-w-xs text-xs text-vault-muted">
                      {findingAlternate
                        ? "This upload can't play here. Keeping the song and searching for another copy."
                        : unavailable}
                      {apiError ? ` · ${apiError}` : ""}
                    </p>
                    {skipLabel && (
                      <p className="text-[11px] text-vault-amber/90">
                        {skipLabel}
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => playNext()}
                        className="min-h-9 rounded-lg border border-vault-amber bg-vault-amber/15 px-3 py-1.5 text-xs font-medium text-vault-amber hover:bg-vault-amber/25"
                      >
                        Skip now
                      </button>
                      <a
                        href={youtubeWatchUrl(current.youtubeId, current.startSeconds)}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-9 rounded-lg border border-vault-border px-3 py-1.5 text-xs text-vault-muted hover:text-vault-blue"
                      >
                        Open on YouTube ↗
                      </a>
                      <button
                        type="button"
                        onClick={() => stop()}
                        className="min-h-9 rounded-lg border border-vault-border px-3 py-1.5 text-xs text-vault-muted hover:text-vault-red"
                      >
                        Stop
                      </button>
                    </div>
                  </div>
                )}
                {!playerReady && !unavailable && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
                    <span className="text-xs text-vault-muted">Loading…</span>
                  </div>
                )}
              </div>

              <div className={setMode ? "space-y-3" : "space-y-3 p-4"}>
                <div>
                  <p
                    className={
                      setMode
                        ? "song-title text-3xl wrap-anywhere text-white sm:text-5xl"
                        : "song-title text-xl wrap-anywhere text-vault-text"
                    }
                  >
                    {current.title}
                    {isPreview && setMode && (
                      <span className="ml-2 align-middle text-xs font-semibold uppercase tracking-wide text-amber-400">
                        Preview
                      </span>
                    )}
                  </p>
                  <p
                    className={
                      setMode
                        ? "mt-1 text-base wrap-anywhere text-stone-400 sm:text-lg"
                        : "text-sm wrap-anywhere text-vault-muted"
                    }
                  >
                    {current.artist}
                    {startSeconds > 0 && (
                      <span className={setMode ? "text-stone-500" : ""}>
                        {" "}
                        · from {formatStartTime(startSeconds)}
                      </span>
                    )}
                    {setMode ? (
                      <>
                        <span className="text-stone-600"> · </span>
                        {current.year}
                        <span className="text-stone-600"> · </span>
                        <span className="text-amber-400/90">{current.genre}</span>
                        <span className="text-stone-600"> · </span>
                        {current.era}
                        {current.bpm && (
                          <>
                            <span className="text-stone-600"> · </span>
                            <span className="font-mono text-sky-400">{current.bpm} BPM</span>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {" "}
                        · {current.year} · {current.genre}
                        {current.bpm && (
                          <>
                            {" "}
                            · <span className="font-mono text-vault-blue">{current.bpm} BPM</span>
                          </>
                        )}
                      </>
                    )}
                  </p>
                  {current.notes && (
                    <p
                      className={
                        setMode
                          ? "song-title mt-2 max-w-2xl text-base italic text-stone-400"
                          : "song-title mt-1 text-sm italic text-vault-muted/80"
                      }
                    >
                      {current.notes}
                    </p>
                  )}
                  {setMode && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-xs ${
                          current.score > 0
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                            : current.score < 0
                              ? "border-red-500/30 bg-red-500/10 text-red-400"
                              : "border-white/10 bg-white/5 text-stone-400"
                        }`}
                        title="Vote score"
                      >
                        {current.score > 0 ? `+${current.score}` : current.score}{" "}
                        score
                      </span>
                      <div className="now-playing-eq" aria-hidden>
                        <i />
                        <i />
                        <i />
                      </div>
                    </div>
                  )}
                </div>

                {!unavailable && (
                  <div className="playhead-row">
                    <span className="playhead-time">{formatClock(shownTime)}</span>
                    <input
                      type="range"
                      className="playhead"
                      min={startSeconds}
                      max={rangeMax}
                      step="0.25"
                      value={shownTime}
                      disabled={!canSeek}
                      aria-label="Playhead"
                      aria-valuemin={startSeconds}
                      aria-valuemax={Math.floor(rangeMax)}
                      aria-valuenow={Math.floor(shownTime)}
                      aria-valuetext={
                        canSeek
                          ? `${formatClock(shownTime)} of ${formatClock(playhead.duration)}`
                          : "Playhead not ready"
                      }
                      style={playheadStyle}
                      onPointerDown={() => {
                        scrubbingRef.current = true
                      }}
                      onChange={(event) => {
                        scrubbingRef.current = true
                        const next = Number(event.currentTarget.value)
                        setPlayhead((prev) => ({ ...prev, time: next }))
                      }}
                      onPointerUp={(event) => {
                        commitPlayhead(Number(event.currentTarget.value))
                      }}
                      onKeyUp={(event) => {
                        if (
                          event.key === "ArrowLeft" ||
                          event.key === "ArrowRight" ||
                          event.key === "Home" ||
                          event.key === "End"
                        ) {
                          commitPlayhead(Number(event.currentTarget.value))
                        }
                      }}
                      onBlur={(event) => {
                        if (!scrubbingRef.current) return
                        commitPlayhead(Number(event.currentTarget.value))
                      }}
                    />
                    <span className="playhead-time">
                      {canSeek ? formatClock(playhead.duration) : "–:––"}
                    </span>
                  </div>
                )}

                <div className="flex flex-col gap-3">
                <div
                  className="deck-transport"
                  role="group"
                  aria-label="Playback"
                >
                  <button type="button" onClick={playPrev}>
                    ‹ Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => togglePlayback()}
                    aria-keyshortcuts="Space"
                    aria-label={isPlaying ? "Pause" : "Play"}
                    title={isPlaying ? "Pause (Space)" : "Play (Space)"}
                    className="deck-play"
                    data-playing={isPlaying ? "true" : undefined}
                  >
                    {isPlaying ? "Pause" : "Play"}
                    <kbd className="deck-kbd">Space</kbd>
                  </button>
                  <button type="button" onClick={playNext}>
                    Next ›
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={stop}
                    className={
                      setMode
                        ? "min-h-9 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-stone-400 hover:text-red-400"
                        : "min-h-9 rounded-lg border border-vault-border px-3 py-1.5 text-xs text-vault-muted hover:text-vault-red"
                    }
                  >
                    Stop
                  </button>
                  <a
                    href={youtubeWatchUrl(current.youtubeId, current.startSeconds)}
                    target="_blank"
                    rel="noreferrer"
                    className={
                      setMode
                        ? "min-h-9 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-stone-400 hover:text-sky-400"
                        : "min-h-9 rounded-lg border border-vault-border px-3 py-1.5 text-xs text-vault-muted hover:text-vault-blue"
                    }
                  >
                    YouTube ↗
                  </a>
                  <ShareTrackButton
                    track={current}
                    className={
                      setMode
                        ? "min-h-9 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-stone-300 hover:text-amber-400 disabled:opacity-40"
                        : "min-h-9 rounded-lg border border-vault-border px-3 py-1.5 text-xs text-vault-muted hover:border-vault-amber hover:text-vault-amber disabled:opacity-40"
                    }
                  />
                  {isPreview ? (
                    <button
                      type="button"
                      onClick={() => {
                        const added = addPreviewToVault()
                        if (added) {
                          showToast(
                            `Added “${added.title}” to the vault`,
                            "success",
                          )
                        }
                      }}
                      className={
                        setMode
                          ? "min-h-9 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-400 hover:bg-amber-500/25"
                          : "min-h-9 rounded-lg bg-vault-amber px-3 py-1.5 text-xs font-medium text-stone-950 hover:bg-amber-400"
                      }
                    >
                      Add to vault
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setSimilarTo(
                            similarToId === current.id ? null : current.id,
                          )
                        }
                        className={
                          similarToId === current.id
                            ? setMode
                              ? "min-h-9 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs text-sky-400"
                              : "min-h-9 rounded-lg border border-vault-blue bg-vault-blue/15 px-3 py-1.5 text-xs text-vault-blue"
                            : setMode
                              ? "min-h-9 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-stone-400 hover:border-sky-500/40 hover:text-sky-400"
                              : "min-h-9 rounded-lg border border-vault-border px-3 py-1.5 text-xs text-vault-muted hover:border-vault-blue hover:text-vault-blue"
                        }
                        title="Find similar tracks in vault (s)"
                      >
                        Similar
                      </button>
                      <AddToPlaylistMenu
                        trackId={current.id}
                        trackTitle={current.title}
                      />
                    </>
                  )}
                </div>
                </div>

                {!unavailable && (
                  <p
                    className={
                      setMode
                        ? "text-[11px] text-stone-500"
                        : "text-[11px] text-vault-muted/80"
                    }
                  >
                    <kbd
                      className={
                        setMode
                          ? "rounded border border-white/10 px-1 font-mono text-stone-400"
                          : "rounded border border-vault-border px-1 font-mono"
                      }
                    >
                      Space
                    </kbd>{" "}
                    play / pause
                    {queueTracks.length > 0 &&
                      (setMode ? (
                        <>
                          {" "}
                          · auto-advances ·{" "}
                          <kbd className="rounded border border-white/10 px-1 font-mono text-stone-400">
                            n
                          </kbd>
                          /
                          <kbd className="rounded border border-white/10 px-1 font-mono text-stone-400">
                            p
                          </kbd>{" "}
                          next/prev
                        </>
                      ) : (
                        " · auto-advances when a track ends (or is unavailable)."
                      ))}
                  </p>
                )}
                {!unavailable && (
                  <p
                    className={
                      setMode
                        ? "text-[11px] text-stone-500 sm:hidden"
                        : "text-[11px] text-vault-muted/80 sm:hidden"
                    }
                  >
                    Leave the screen on to keep the set going. Locking the phone
                    usually pauses YouTube.
                  </p>
                )}
              </div>
            </>
          ) : (
            <div
              className={
                setMode
                  ? "flex flex-1 flex-col items-center justify-center gap-4 rounded-xl border border-white/10 bg-white/5 p-10 text-center"
                  : "flex aspect-video flex-col items-center justify-center gap-2 bg-vault-elevated/50 p-6 text-center"
              }
            >
              {/* Keep host mounted even when idle so set-mode toggles never drop the ref */}
              <div ref={hostRef} className="hidden" aria-hidden />
              <div
                className={
                  setMode
                    ? "flex h-16 w-16 items-center justify-center rounded-full border border-amber-500/30 text-3xl text-amber-500/50"
                    : "flex h-12 w-12 items-center justify-center rounded-full border border-vault-amber/30 text-2xl text-vault-amber/50"
                }
                aria-hidden
              >
                ◎
              </div>
              <div>
                <p
                  className={
                    setMode
                      ? "song-title text-3xl text-white"
                      : "song-title text-2xl text-vault-text"
                  }
                >
                  Nothing playing
                </p>
                <p
                  className={
                    setMode
                      ? "mt-1 max-w-sm text-sm text-stone-400"
                      : "max-w-[16rem] text-xs leading-relaxed text-vault-muted/80"
                  }
                >
                  {setMode ? (
                    <>
                      Start a multi-track set from the vault, or press{" "}
                      <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-stone-300">
                        Space
                      </kbd>{" "}
                      to play and pause.
                    </>
                  ) : (
                    <>
                      Select a track and press{" "}
                      <kbd className="rounded border border-vault-border px-1 font-mono">
                        Enter
                      </kbd>{" "}
                      to play it.{" "}
                      <kbd className="rounded border border-vault-border px-1 font-mono">
                        Space
                      </kbd>{" "}
                      plays and pauses. Double-click a row, or start a set
                      below.
                    </>
                  )}
                </p>
              </div>
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                {queueTracks.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => playSet(queueTracks.map((t) => t.id))}
                    className={
                      setMode
                        ? "rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-stone-950 hover:bg-amber-400"
                        : "rounded-lg bg-vault-amber px-3 py-1.5 text-xs font-medium text-stone-950 hover:bg-amber-400"
                    }
                  >
                    Play queue ({queueTracks.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startTopSet}
                    className={
                      setMode
                        ? "rounded-lg bg-amber-500 px-4 py-2 text-sm font-medium text-stone-950 hover:bg-amber-400"
                        : "rounded-lg bg-vault-amber px-3 py-1.5 text-xs font-medium text-stone-950 hover:bg-amber-400"
                    }
                  >
                    Play top 5 by score
                  </button>
                )}
                {setMode ? (
                  <button
                    type="button"
                    onClick={() => setSetMode(false)}
                    className="rounded-lg border border-white/15 px-4 py-2 text-sm text-stone-300 hover:border-amber-500/50 hover:text-amber-400"
                  >
                    Back to vault
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSetMode(true)}
                    className="rounded-lg border border-vault-border px-3 py-1.5 text-xs text-vault-muted hover:border-vault-amber hover:text-vault-amber"
                  >
                    Set mode
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Queue / Up next — always in tree; hostRef is only in the player column */}
        <div
          className={
            setMode
              ? "w-full shrink-0 lg:w-80 xl:w-96"
              : "overflow-hidden rounded-xl border border-vault-border bg-vault-surface shadow-lg"
          }
        >
          <div
            className={
              setMode
                ? "overflow-hidden rounded-xl border border-white/10 bg-stone-900/80 shadow-xl backdrop-blur-md"
                : "contents"
            }
          >
            <div
              className={
                setMode
                  ? "flex items-center justify-between border-b border-white/10 px-4 py-2.5"
                  : "flex items-center justify-between border-b border-vault-border px-4 py-2.5"
              }
            >
              <h2
                className={
                  setMode
                    ? "text-xs font-semibold uppercase tracking-wide text-stone-400"
                    : "text-xs font-semibold uppercase tracking-wide text-vault-muted"
                }
              >
                {setMode ? "Up next" : "Queue"}{" "}
                <span
                  className={
                    setMode
                      ? "font-mono text-amber-400"
                      : "font-mono text-vault-amber"
                  }
                >
                  {queueTracks.length}
                </span>
              </h2>
              <div className="flex items-center gap-2">
                {!setMode && queueTracks.length > 0 && !current && (
                  <button
                    type="button"
                    onClick={() => playSet(queueTracks.map((t) => t.id))}
                    className="text-xs text-vault-amber hover:underline"
                  >
                    Play all
                  </button>
                )}
                {queueTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={clearQueue}
                    className={
                      setMode
                        ? "text-xs text-stone-500 hover:text-red-400"
                        : "text-xs text-vault-muted hover:text-vault-red"
                    }
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {queueTracks.length === 0 ? (
              <p
                className={
                  setMode
                    ? "px-4 py-8 text-center text-xs leading-relaxed text-stone-500"
                    : "px-4 py-6 text-center text-xs text-vault-muted"
                }
              >
                {setMode ? (
                  <>
                    Queue is empty. Exit set mode and hit{" "}
                    <kbd className="rounded border border-white/10 px-1 font-mono text-stone-400">
                      q
                    </kbd>{" "}
                    on tracks to build the set.
                  </>
                ) : (
                  <>
                    Queue is empty. Hit{" "}
                    <kbd className="rounded border border-vault-border px-1 font-mono">
                      q
                    </kbd>{" "}
                    on a selected track, or use{" "}
                    <span className="text-vault-text">Queue all matching</span>.
                  </>
                )}
              </p>
            ) : setMode ? (
              <ol className="max-h-[min(50vh,28rem)] divide-y divide-white/5 overflow-y-auto lg:max-h-[calc(100vh-8rem)]">
                {queueTracks.map((t, i) => (
                  <li
                    key={t.id}
                    className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-white/5"
                  >
                    <span className="w-5 shrink-0 font-mono text-xs text-stone-600">
                      {i + 1}
                    </span>
                    <img
                      src={youtubeThumbUrl(t.youtubeId)}
                      alt=""
                      className="h-10 w-16 shrink-0 rounded object-cover"
                      loading="lazy"
                    />
                    <button
                      type="button"
                      onClick={() => play(t.id)}
                      className="min-w-0 flex-1 text-left"
                      title={`${t.title} — ${t.artist}`}
                    >
                      <span className="block truncate text-sm font-medium text-stone-100">
                        {t.title}
                      </span>
                      <span className="block truncate text-xs text-stone-500">
                        {t.artist}
                        <span className="text-stone-700"> · </span>
                        {t.genre}
                      </span>
                    </button>
                    <span
                      className={`shrink-0 font-mono text-[11px] ${
                        t.score > 0
                          ? "text-emerald-400"
                          : t.score < 0
                            ? "text-red-400"
                            : "text-stone-600"
                      }`}
                    >
                      {t.score > 0 ? `+${t.score}` : t.score}
                    </span>
                    <button
                      type="button"
                      onClick={() => dequeue(t.id)}
                      className="min-h-8 min-w-8 shrink-0 text-stone-600 hover:text-red-400"
                      aria-label={`Remove ${t.title} from queue`}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <ol className="max-h-[min(55vh,22rem)] supports-[height:100dvh]:max-h-[min(55dvh,22rem)] divide-y divide-vault-border/60 overflow-y-auto overscroll-contain sm:max-h-72">
                {queueTracks.map((t, i) => (
                  <li
                    key={t.id}
                    className="flex items-center gap-1.5 px-2 py-2 text-sm sm:gap-2 sm:px-3"
                  >
                    <span className="w-5 shrink-0 font-mono text-xs text-vault-muted">
                      {i + 1}
                    </span>
                    <div className="flex shrink-0 flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={() => moveQueue(t.id, -1)}
                        disabled={i === 0}
                        className="rounded px-1 text-[10px] text-vault-muted hover:text-vault-text disabled:opacity-25"
                        aria-label="Move up in queue"
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQueue(t.id, 1)}
                        disabled={i === queueTracks.length - 1}
                        className="rounded px-1 text-[10px] text-vault-muted hover:text-vault-text disabled:opacity-25"
                        aria-label="Move down in queue"
                      >
                        ▼
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => play(t.id)}
                      className="min-w-0 flex-1 text-left hover:text-vault-amber sm:truncate"
                      title={`${t.title} — ${t.artist}`}
                    >
                      {/* Phones: title clamps to two lines, artist truncates to one */}
                      <span className="line-clamp-2 wrap-anywhere text-vault-text sm:inline sm:line-clamp-none sm:wrap-normal">
                        {t.title}
                      </span>
                      <span className="block truncate text-xs text-vault-muted sm:inline sm:text-sm">
                        <span className="hidden sm:inline"> — </span>
                        {t.artist}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => dequeue(t.id)}
                      className="min-h-8 min-w-8 shrink-0 text-vault-muted hover:text-vault-red"
                      aria-label={`Remove ${t.title} from queue`}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
