export function TrackOrderControls({
  label,
  index,
  count,
  enabled,
  roomy = false,
  onMove,
}: {
  label: string
  index: number
  count: number
  enabled: boolean
  /** Larger tap targets for the phone card list. */
  roomy?: boolean
  onMove: (direction: -1 | 1) => void
}) {
  const locked = "Sort by Order to rearrange"
  const buttonClass = roomy
    ? "min-h-8 min-w-8 cursor-pointer rounded text-vault-muted hover:bg-vault-elevated hover:text-vault-text disabled:cursor-default disabled:opacity-25"
    : "cursor-pointer rounded px-1 py-0.5 text-vault-muted hover:bg-vault-elevated hover:text-vault-text disabled:cursor-default disabled:opacity-25"

  return (
    <div className="flex flex-col items-center gap-0.5">
      <button
        type="button"
        disabled={!enabled || index === 0}
        title={!enabled ? locked : index === 0 ? "Already first" : "Move up"}
        aria-label={`Move ${label} up`}
        onClick={(event) => {
          event.stopPropagation()
          onMove(-1)
        }}
        className={buttonClass}
      >
        ▲
      </button>
      <button
        type="button"
        disabled={!enabled || index === count - 1}
        title={
          !enabled ? locked : index === count - 1 ? "Already last" : "Move down"
        }
        aria-label={`Move ${label} down`}
        onClick={(event) => {
          event.stopPropagation()
          onMove(1)
        }}
        className={buttonClass}
      >
        ▼
      </button>
    </div>
  )
}
