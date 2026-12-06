import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { Track } from "../types"
import { SEED_TRACKS } from "../data/seedTracks"
import {
  findPlayableTrack,
  seedsForPlaylist,
  tracksForPlaylistPublish,
} from "../lib/playlistPlayback"
import { clearShareHash } from "../lib/shareLink"
import { createShareLink } from "../lib/shareApi"
import { consumeCuratorUnlock, shouldShowSeedPublisher } from "../lib/curator"
import { fetchPublishedSeeds, publishSeeds } from "../lib/seedApi"
import { useVaultStore } from "../store/useVaultStore"
import { useToastStore } from "../store/useToastStore"

function resolveSetTracks(s: {
  tracks: Track[]
  heldTracks: Track[]
  seeds: Track[]
  guestTracks: Track[]
  nowPlayingId: string | null
  queue: string[]
}): Track[] {
  const resolve = (id: string) =>
    findPlayableTrack(id, {
      library: s.tracks,
      held: s.heldTracks,
      seeds: s.seeds,
      guestTracks: s.guestTracks,
    })
  const ids = [
    ...(s.nowPlayingId ? [s.nowPlayingId] : []),
    ...s.queue.filter((id) => id !== s.nowPlayingId),
  ]
  return ids
    .map((id) => resolve(id))
    .filter((t): t is Track => Boolean(t))
}

export function Toolbar({ compact = false }: { compact?: boolean }) {
  const tracks = useVaultStore((s) => s.tracks)
  const heldTracks = useVaultStore((s) => s.heldTracks)
  const publishedSeeds = useVaultStore((s) => s.publishedSeeds)
  const playlists = useVaultStore((s) => s.playlists)
  const guestTracks = useVaultStore((s) => s.guestTracks)
  const guestSetName = useVaultStore((s) => s.guestSetName)
  const queue = useVaultStore((s) => s.queue)
  const nowPlayingId = useVaultStore((s) => s.nowPlayingId)
  const resetToSeed = useVaultStore((s) => s.resetToSeed)
  const clearLibrary = useVaultStore((s) => s.clearLibrary)
  const importTracks = useVaultStore((s) => s.importTracks)
  const applyPublishedSeeds = useVaultStore((s) => s.applyPublishedSeeds)
  const setSeedPublishConfigured = useVaultStore(
    (s) => s.setSeedPublishConfigured,
  )
  const seedPublishConfigured = useVaultStore((s) => s.seedPublishConfigured)
  const showToast = useToastStore((s) => s.show)
  const fileRef = useRef<HTMLInputElement>(null)
  const [pendingImport, setPendingImport] = useState<Track[] | null>(null)
  const [seedDialogOpen, setSeedDialogOpen] = useState(false)
  const [seedPassword, setSeedPassword] = useState("")
  const [seedError, setSeedError] = useState<string | null>(null)
  const [seedBusy, setSeedBusy] = useState(false)
  const seedCount = (publishedSeeds ?? SEED_TRACKS).length
  const publishTracks = tracksForPlaylistPublish(tracks, heldTracks, playlists)
  const needsSeedPassword = !import.meta.env.DEV
  const [showSeedPublisher, setShowSeedPublisher] = useState(
    () => import.meta.env.DEV,
  )

  useEffect(() => {
    setShowSeedPublisher(
      shouldShowSeedPublisher({
        isDev: import.meta.env.DEV,
        href: window.location.href,
        sessionUnlocked: consumeCuratorUnlock(
          window.location,
          window.history,
          window.localStorage,
        ),
        publishConfigured: seedPublishConfigured,
      }),
    )
  }, [seedPublishConfigured])

  useEffect(() => {
    const dialogOpen = Boolean(pendingImport) || (showSeedPublisher && seedDialogOpen)
    if (!dialogOpen) return
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      event.stopPropagation()
      if (pendingImport) setPendingImport(null)
      else if (!seedBusy) setSeedDialogOpen(false)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [pendingImport, seedDialogOpen, showSeedPublisher, seedBusy])

  function exportJson(source: "library" | "queue" | "set") {
    let list = tracks
    let label = "library"
    if (source === "queue") {
      list = resolveSetTracks({
        tracks,
        heldTracks,
        seeds: seedsForPlaylist(publishedSeeds, SEED_TRACKS),
        guestTracks,
        nowPlayingId,
        queue,
      })
      label = "playlist"
    } else if (source === "set") {
      list = [...tracks].sort((a, b) => b.score - a.score)
      label = "set-by-score"
    }

    const payload = {
      exportedAt: new Date().toISOString(),
      app: "dj-vault",
      version: 1,
      tracks: list,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `dj-vault-${label}-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    showToast(`Exported ${list.length} track${list.length === 1 ? "" : "s"}`, "success")
  }

  async function copyShareLink(source: "library" | "queue") {
    let list = tracks
    let name: string | null = null
    if (source === "queue") {
      list = resolveSetTracks({
        tracks,
        heldTracks,
        seeds: seedsForPlaylist(publishedSeeds, SEED_TRACKS),
        guestTracks,
        nowPlayingId,
        queue,
      })
      name = guestSetName
      if (list.length === 0) {
        showToast("Queue is empty — add tracks first.", "error")
        return
      }
    }

    const result = await createShareLink(list, { name })
    if (!result.ok) {
      showToast(result.error, "error")
      return
    }

    try {
      await navigator.clipboard.writeText(result.url)
      showToast(
        result.short
          ? `Short link copied (${list.length} track${list.length === 1 ? "" : "s"})`
          : `Share link copied (${list.length} track${list.length === 1 ? "" : "s"})`,
        "success",
      )
    } catch {
      window.prompt("Copy this share link:", result.url)
      showToast("Share link ready — paste it anywhere.", "info")
    }
  }

  function onImportFile(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result)) as {
          tracks?: Track[]
        }
        const list = Array.isArray(data)
          ? (data as Track[])
          : Array.isArray(data.tracks)
            ? data.tracks
            : null
        if (!list || list.length === 0) {
          showToast("No tracks found in that file.", "error")
          return
        }
        setPendingImport(list)
      } catch {
        showToast("Could not parse JSON.", "error")
      }
    }
    reader.readAsText(file)
  }

  function confirmImport(mode: "merge" | "replace") {
    if (!pendingImport) return
    importTracks(pendingImport, mode)
    clearShareHash()
    showToast(
      mode === "merge"
        ? `Merged ${pendingImport.length} track(s)`
        : `Replaced library with ${pendingImport.length} track(s)`,
      "success",
    )
    setPendingImport(null)
  }

  function openSeedDialog() {
    if (publishTracks.length === 0) {
      showToast("Vault is empty — add a track first.", "error")
      return
    }
    setSeedError(null)
    setSeedDialogOpen(true)
  }

  async function confirmPublishSeed() {
    if (publishTracks.length === 0) return
    setSeedBusy(true)
    setSeedError(null)
    const result = await publishSeeds(publishTracks, playlists, seedPassword)
    if (!result.ok) {
      setSeedBusy(false)
      setSeedError(result.error)
      if (result.status === 401) setSeedPassword("")
      return
    }
    const snap = await fetchPublishedSeeds()
    setSeedPublishConfigured(snap.publishConfigured)
    applyPublishedSeeds(snap.catalog)
    setSeedBusy(false)
    setSeedDialogOpen(false)
    const playlistBit =
      result.playlistCount === 0
        ? " (no starter playlists)"
        : ` and ${result.playlistCount} playlist${result.playlistCount === 1 ? "" : "s"}`
    showToast(
      result.wroteFile
        ? `Saved ${result.count} track${result.count === 1 ? "" : "s"}${playlistBit} as seed (wrote seed files). Reset seed to use them in this browser.`
        : `Published ${result.count} track${result.count === 1 ? "" : "s"}${playlistBit} as the live seed catalog.`,
      "success",
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-vault-muted/80">Export</span>
          <button
            type="button"
            onClick={() => exportJson("library")}
            className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-amber hover:text-vault-amber"
            title="Download full library as JSON"
          >
            JSON
          </button>
          <button
            type="button"
            onClick={() => exportJson("queue")}
            className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-amber hover:text-vault-amber"
            title="Download now-playing + queue as JSON"
          >
            Playlist JSON
          </button>
          <button
            type="button"
            onClick={() => void copyShareLink("library")}
            className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-blue hover:text-vault-blue"
            title="Copy a URL that opens this library"
          >
            Share link
          </button>
          <button
            type="button"
            onClick={() => void copyShareLink("queue")}
            className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-blue hover:text-vault-blue"
            title="Copy a URL for the current playlist (plays on open)"
          >
            Share playlist
          </button>
        </div>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-blue hover:text-vault-blue"
        >
          Import JSON
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onImportFile(f)
            e.target.value = ""
          }}
        />
        {showSeedPublisher && (
          <button
            type="button"
            onClick={openSeedDialog}
            className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-amber hover:text-vault-amber"
            title="Publish the current vault as the starter library (password required on the live site)"
          >
            Save as seed
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            if (
              confirm(
                `Reset vault to the ${seedCount} seed tracks? Your votes, playlists, and custom tracks will be lost.`,
              )
            ) {
              resetToSeed()
              clearShareHash()
              showToast("Vault reset to seed library", "info")
            }
          }}
          className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-red hover:text-vault-red"
        >
          Reset seed
        </button>
        <button
          type="button"
          disabled={tracks.length === 0}
          onClick={() => {
            if (
              confirm(
                `Clear all ${tracks.length} track${tracks.length === 1 ? "" : "s"} from the vault? Playback will stop. Saved playlists keep their songs. Reset seed restores the starter library.`,
              )
            ) {
              clearLibrary()
              clearShareHash()
              showToast("Vault cleared", "info")
            }
          }}
          className="rounded-lg border border-vault-border px-2.5 py-1.5 text-vault-muted hover:border-vault-red hover:text-vault-red disabled:cursor-not-allowed disabled:opacity-40"
          title="Remove every track from the vault"
        >
          Clear tracks
        </button>

        {!compact && (
        <span className="ml-auto hidden text-vault-muted/70 lg:inline">
          <kbd className="rounded border border-vault-border px-1 font-mono">
            j
          </kbd>
          /
          <kbd className="rounded border border-vault-border px-1 font-mono">
            k
          </kbd>{" "}
          navigate ·{" "}
          <kbd className="rounded border border-vault-border px-1 font-mono">
            ↵
          </kbd>{" "}
          play ·{" "}
          <kbd className="rounded border border-vault-border px-1 font-mono">
            Space
          </kbd>{" "}
          play/pause ·{" "}
          <kbd className="rounded border border-vault-border px-1 font-mono">
            q
          </kbd>{" "}
          queue ·{" "}
          <kbd className="rounded border border-vault-border px-1 font-mono">
            f
          </kbd>{" "}
          set mode ·{" "}
          <kbd className="rounded border border-vault-border px-1 font-mono">
            ?
          </kbd>{" "}
          help
        </span>
        )}
      </div>

      {pendingImport &&
        createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-title"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            aria-label="Cancel import"
            onClick={() => setPendingImport(null)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-2xl border border-vault-border bg-vault-surface p-5 shadow-2xl">
            <h2
              id="import-title"
              className="text-sm font-semibold text-vault-text"
            >
              Import {pendingImport.length} track
              {pendingImport.length === 1 ? "" : "s"}?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-vault-muted">
              <strong className="text-vault-text">Merge</strong> keeps your
              library and adds new IDs.{" "}
              <strong className="text-vault-text">Replace</strong> wipes the
              current vault first.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => confirmImport("merge")}
                className="rounded-lg bg-vault-amber px-3 py-2 text-xs font-medium text-vault-ink hover:brightness-110"
              >
                Merge
              </button>
              <button
                type="button"
                onClick={() => confirmImport("replace")}
                className="rounded-lg border border-vault-border px-3 py-2 text-xs text-vault-text hover:border-vault-amber"
              >
                Replace library
              </button>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                className="rounded-lg border border-vault-border px-3 py-2 text-xs text-vault-muted hover:text-vault-red"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>,
          document.body,
        )}

      {showSeedPublisher &&
        seedDialogOpen &&
        createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-end justify-center p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seed-title"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            aria-label="Cancel publish"
            onClick={() => {
              if (!seedBusy) setSeedDialogOpen(false)
            }}
          />
          <form
            className="relative z-10 w-full max-w-sm rounded-2xl border border-vault-border bg-vault-surface p-5 shadow-2xl"
            onSubmit={(e) => {
              e.preventDefault()
              void confirmPublishSeed()
            }}
          >
            <h2
              id="seed-title"
              className="text-sm font-semibold text-vault-text"
            >
              Publish {publishTracks.length} track
              {publishTracks.length === 1 ? "" : "s"}
              {playlists.length === 0
                ? ""
                : ` and ${playlists.length} playlist${playlists.length === 1 ? "" : "s"}`}{" "}
              as seed?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-vault-muted">
              New visitors and Reset seed will use this library and these
              playlists. Enter the same value as SEED_ADMIN_SECRET in
              Cloudflare Pages. The secret is checked on the server, never
              baked into the page.
              {import.meta.env.DEV
                ? " Locally this also writes src/data/seedTracks.ts and src/data/seedPlaylists.ts; leave the password blank unless you set SEED_ADMIN_SECRET."
                : ""}
            </p>
            <label className="mt-3 block text-xs text-vault-muted">
              Curator password
              <input
                type="password"
                value={seedPassword}
                onChange={(e) => setSeedPassword(e.target.value)}
                autoComplete="current-password"
                placeholder={
                  import.meta.env.DEV ? "Optional in local dev" : undefined
                }
                className="mt-1 w-full rounded-lg border border-vault-border bg-vault-elevated px-3 py-2 text-sm text-vault-text focus:border-vault-amber focus:outline-none"
                autoFocus={needsSeedPassword}
              />
            </label>
            {seedError && (
              <p className="mt-2 text-xs text-vault-red" role="alert">
                {seedError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={seedBusy}
                className="rounded-lg bg-vault-amber px-3 py-2 text-xs font-medium text-vault-ink hover:brightness-110 disabled:opacity-50"
              >
                {seedBusy ? "Publishing…" : "Publish"}
              </button>
              <button
                type="button"
                disabled={seedBusy}
                onClick={() => setSeedDialogOpen(false)}
                className="rounded-lg border border-vault-border px-3 py-2 text-xs text-vault-muted hover:text-vault-red"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>,
          document.body,
        )}
    </div>
  )
}
