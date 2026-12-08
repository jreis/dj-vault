import { useRef, useState, type DragEvent, type MouseEvent } from "react"

export interface ListGripProps {
  draggable: boolean
  onDragStart: (event: DragEvent) => void
  onDragEnd: () => void
  onClick: (event: MouseEvent) => void
}

export interface ListRowProps {
  onDragOver: (event: DragEvent) => void
  onDrop: (event: DragEvent) => void
}

/** Drag a row by its grip and drop it on another row. */
export function useListDrag(onPlace: (fromId: string, toId: string) => void) {
  const dragIdRef = useRef<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)

  function end() {
    dragIdRef.current = null
    setOverId(null)
  }

  function gripProps(id: string, enabled: boolean): ListGripProps {
    return {
      draggable: enabled,
      onDragStart: (event) => {
        if (!enabled) {
          event.preventDefault()
          return
        }
        event.stopPropagation()
        event.dataTransfer.effectAllowed = "move"
        event.dataTransfer.setData("text/plain", id)
        dragIdRef.current = id
        const row = event.currentTarget.closest("[data-track-id]")
        if (row instanceof HTMLElement) {
          event.dataTransfer.setDragImage(row, 24, 16)
        }
      },
      onDragEnd: () => end(),
      onClick: (event) => event.stopPropagation(),
    }
  }

  function rowProps(id: string, enabled: boolean): ListRowProps {
    return {
      onDragOver: (event) => {
        if (!enabled) return
        const from = dragIdRef.current
        if (!from || from === id) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
        setOverId((current) => (current === id ? current : id))
      },
      onDrop: (event) => {
        if (!enabled) return
        event.preventDefault()
        event.stopPropagation()
        const from =
          event.dataTransfer.getData("text/plain") || dragIdRef.current
        if (from && from !== id) onPlace(from, id)
        end()
      },
    }
  }

  return { overId, gripProps, rowProps }
}
