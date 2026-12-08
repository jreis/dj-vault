import type { ListGripProps } from "../hooks/useListDrag"

export function TrackOrderControls({
  label,
  index,
  count,
  enabled,
  roomy = false,
  onMove,
  grip,
}: {
  label: string
  index: number
  count: number
  enabled: boolean
  /** Larger tap targets for the phone card list. */
  roomy?: boolean
  onMove: (direction: -1 | 1) => void
  grip: ListGripProps
}) {
  const locked = "Sort by Order to rearrange"
  const buttonClass = roomy
    ? "min-h-8 min-w-8 rounded text-vault-muted hover:bg-vault-elevated hover:text-vault-text disabled:opacity-25"
    : "rounded px-1 py-0.5 text-vault-muted hover:bg-vault-elevated hover:text-vault-text disabled:opacity-25"

  return (
    <div className="flex flex-col items-center">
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
      <div
        {...grip}
        aria-hidden
        title={enabled ? "Drag to move" : locked}
        className={`select-none px-1 text-[10px] leading-none text-vault-muted ${
          enabled ? "cursor-grab active:cursor-grabbing" : "opacity-25"
        }`}
      >
        ⠿
      </div>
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
