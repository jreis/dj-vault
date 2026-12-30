import { resolveArtistExperience } from "../lib/artistExperience"
import { hasActiveFilters } from "../lib/filterTracks"
import { useCssHeight } from "../hooks/useCssHeight"
import { useVaultStore } from "../store/useVaultStore"
import { VaultMenu } from "./VaultMenu"

interface HeaderProps {
  trackCount: number
  visibleCount: number
  onOpenShortcuts: () => void
}

export function Header({
  trackCount,
  visibleCount,
  onOpenShortcuts,
}: HeaderProps) {
  const darkMode = useVaultStore((s) => s.darkMode)
  const toggleDarkMode = useVaultStore((s) => s.toggleDarkMode)
  const setShowAddForm = useVaultStore((s) => s.setShowAddForm)
  const showAddForm = useVaultStore((s) => s.showAddForm)
  const setMode = useVaultStore((s) => s.setMode)
  const discoverOpen = useVaultStore((s) => s.discoverOpen)
  const setDiscoverOpen = useVaultStore((s) => s.setDiscoverOpen)
  const goHome = useVaultStore((s) => s.goHome)
  const readingPlaylistId = useVaultStore((s) => s.readingPlaylistId)
  const similarToId = useVaultStore((s) => s.similarToId)
  const filters = useVaultStore((s) => s.filters)
  const toggleSetMode = useVaultStore((s) => s.toggleSetMode)
  const nowPlayingId = useVaultStore((s) => s.nowPlayingId)
  const queue = useVaultStore((s) => s.queue)
  const searchQuery = useVaultStore((s) => s.filters.query)
  const experience = resolveArtistExperience(searchQuery)
  const headerRef = useCssHeight("--vault-header-height")

  const canOpenSet =
    Boolean(nowPlayingId) || queue.length > 0
  const away =
    discoverOpen ||
    readingPlaylistId !== null ||
    showAddForm ||
    similarToId !== null ||
    setMode ||
    hasActiveFilters(filters)

  function home() {
    goHome()
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 border-b border-vault-border bg-vault-surface/90 pt-[env(safe-area-inset-top)] backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
        <button
          type="button"
          onClick={home}
          aria-label={away ? "Back to your vault" : "DJ Vault"}
          className="flex min-w-0 items-center gap-2.5 rounded-lg text-left sm:gap-3"
        >
          <div
            className="vault-logo-glow flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-vault-amber/40 bg-vault-elevated text-vault-amber sm:h-10 sm:w-10"
            aria-hidden
          >
            <svg width="22" height="22" viewBox="0 0 32 32" fill="none">
              <circle
                cx="16"
                cy="16"
                r="11"
                stroke="currentColor"
                strokeWidth="2"
              />
              <circle cx="16" cy="16" r="3" fill="currentColor" />
              <circle
                cx="16"
                cy="16"
                r="7"
                stroke="currentColor"
                strokeWidth="1"
                opacity="0.4"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="song-title truncate text-lg text-vault-text sm:text-[1.65rem]">
              {experience ? (
                <span className="text-vault-amber">{experience.name}</span>
              ) : (
                <>
                  DJ <span className="text-vault-amber">Vault</span>
                </>
              )}
            </h1>
            <p className="truncate text-[11px] text-vault-muted sm:text-xs">
              {away ? (
                <>
                  <span className="font-medium text-vault-amber">Home</span>
                  <span className="mx-1.5 text-vault-border">·</span>
                </>
              ) : experience ? (
                <>
                  {experience.tagline}
                  <span className="mx-1.5 text-vault-border">·</span>
                </>
              ) : (
                <span className="hidden sm:inline">
                  Curate sets like shipping systems
                  <span className="mx-1.5 text-vault-border">·</span>
                </span>
              )}
              {visibleCount === trackCount
                ? `${trackCount} tracks`
                : `${visibleCount} of ${trackCount}`}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => (discoverOpen ? home() : setDiscoverOpen(true))}
            aria-pressed={discoverOpen}
            className={`min-h-9 rounded-lg border px-2.5 py-1.5 text-sm transition ${
              discoverOpen
                ? "border-vault-amber bg-vault-amber/15 text-vault-amber"
                : "border-vault-border bg-vault-elevated text-vault-muted hover:border-vault-amber/50 hover:text-vault-text"
            }`}
          >
            {discoverOpen ? "Library" : "Discover"}
          </button>
          <VaultMenu />
          <button
            type="button"
            onClick={toggleSetMode}
            disabled={!canOpenSet && !setMode}
            className={`hidden min-h-9 items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-medium transition sm:inline-flex ${
              setMode
                ? "border-vault-amber bg-vault-amber/15 text-vault-amber"
                : "border-vault-border bg-vault-elevated text-vault-muted hover:border-vault-amber/50 hover:text-vault-amber disabled:cursor-not-allowed disabled:opacity-40"
            }`}
            aria-label={setMode ? "Exit set mode" : "Open set mode"}
            title="Set mode (f)"
          >
            Set mode
            <kbd className="ml-1.5 hidden rounded border border-current/20 px-1 font-mono text-[10px] opacity-70 lg:inline">
              f
            </kbd>
          </button>
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="hidden min-h-9 min-w-9 items-center justify-center rounded-lg border border-vault-border bg-vault-elevated text-sm text-vault-muted transition hover:border-vault-amber/50 hover:text-vault-text sm:inline-flex"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
          >
            ?
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm(!showAddForm)}
            className="min-h-9 rounded-lg bg-vault-amber px-2.5 py-1.5 text-sm font-medium text-vault-ink transition hover:brightness-110 focus-visible:outline-none sm:px-3"
          >
            {showAddForm ? "Cancel" : "+ Add"}
            <span className="hidden sm:inline"> track</span>
          </button>
          <button
            type="button"
            onClick={toggleDarkMode}
            className="min-h-9 min-w-9 rounded-lg border border-vault-border bg-vault-elevated px-2.5 py-1.5 text-sm text-vault-muted transition hover:border-vault-amber/50 hover:text-vault-text"
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            title={darkMode ? "Light mode" : "Dark mode"}
          >
            {darkMode ? "☀" : "☾"}
          </button>
        </div>
      </div>
    </header>
  )
}
