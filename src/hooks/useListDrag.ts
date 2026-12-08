import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import {
  dragOverIndex,
  dragTranslations,
  edgeScrollStep,
  scrolledBands,
  type DragBand,
} from "../lib/rowDrag"

const MOUSE_SLOP_PX = 6
const TOUCH_SLOP_PX = 12
const TOUCH_HOLD_MS = 180
const SCROLL_EDGE_PX = 64

export interface ListRowProps {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  onClickCapture: (event: MouseEvent<HTMLElement>) => void
  onContextMenu: (event: MouseEvent<HTMLElement>) => void
  onDragStart: (event: DragEvent<HTMLElement>) => void
}

export interface RowMotion {
  dragging: boolean
  className: string
  style?: CSSProperties
}

interface Shift {
  y: number
  dragging: boolean
}

interface Session {
  id: string
  pointerId: number
  pointerType: string
  startY: number
  lastY: number
  originX: number
  originY: number
  active: boolean
  row: HTMLElement
  bands: DragBand[]
  fromIndex: number
  scrollY: number
  holdTimer: number
  raf: number
  stop: () => void
}

const INTERACTIVE =
  "button, a, input, textarea, select, label, [role='button'], [role='menuitem']"

function isInteractive(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(INTERACTIVE))
}

function measure(row: HTMLElement): { bands: DragBand[]; fromIndex: number } | null {
  const parent = row.parentElement
  if (!parent) return null
  const bands: DragBand[] = []
  for (const child of parent.children) {
    if (!(child instanceof HTMLElement)) continue
    const id = child.dataset.trackId
    if (!id) continue
    const rect = child.getBoundingClientRect()
    if (rect.height === 0) continue
    bands.push({ id, top: rect.top, height: rect.height })
  }
  const fromIndex = bands.findIndex((band) => band.id === row.dataset.trackId)
  if (fromIndex < 0) return null
  return { bands, fromIndex }
}

function edgeScroll(clientY: number): number {
  return edgeScrollStep(clientY, window.innerHeight, SCROLL_EDGE_PX)
}

/**
 * Drag a row up or down by grabbing the row itself.
 * A few pixels starts it with a mouse. A touch has to hold still first,
 * so a flick can still scroll the page. Buttons in the row stay clicks.
 */
export function useListDrag(onPlace: (fromId: string, toId: string) => void) {
  const onPlaceRef = useRef(onPlace)
  onPlaceRef.current = onPlace
  const sessionRef = useRef<Session | null>(null)
  const suppressClickRef = useRef(false)
  const [shifts, setShifts] = useState<Record<string, Shift>>({})

  function clearCursor() {
    document.documentElement.style.cursor = ""
  }

  function publish(session: Session) {
    const scrollNow = window.scrollY
    const bands = scrolledBands(session.bands, session.scrollY, scrollNow)
    const over = dragOverIndex(bands, session.fromIndex, session.lastY)
    const draggedY = session.lastY - session.startY + (scrollNow - session.scrollY)
    const next: Record<string, Shift> = {}
    for (const item of dragTranslations(
      session.bands,
      session.fromIndex,
      over,
      draggedY,
    )) {
      next[item.id] = { y: item.y, dragging: item.dragging }
    }
    setShifts(next)
  }

  function tick() {
    const session = sessionRef.current
    if (!session?.active) return
    const step = edgeScroll(session.lastY)
    if (step !== 0) {
      window.scrollBy(0, step)
      publish(session)
    }
    session.raf = requestAnimationFrame(tick)
  }

  function activate(session: Session) {
    if (session.active) return
    const measured = measure(session.row)
    if (!measured) {
      finish(false)
      return
    }
    session.active = true
    session.bands = measured.bands
    session.fromIndex = measured.fromIndex
    session.scrollY = window.scrollY
    window.clearTimeout(session.holdTimer)
    try {
      session.row.setPointerCapture(session.pointerId)
    } catch {
      // A synthetic pointer, or one the browser already released.
    }
    document.documentElement.style.cursor = "grabbing"
    suppressClickRef.current = true
    publish(session)
    session.raf = requestAnimationFrame(tick)
  }

  function finish(commit: boolean) {
    const session = sessionRef.current
    if (!session) return
    session.stop()
    sessionRef.current = null
    clearCursor()
    if (!session.active) suppressClickRef.current = false
    if (commit && session.active) {
      const bands = scrolledBands(session.bands, session.scrollY, window.scrollY)
      const over = dragOverIndex(bands, session.fromIndex, session.lastY)
      const toId = bands[over]?.id
      if (toId && toId !== session.id) onPlaceRef.current(session.id, toId)
    }
    setShifts({})
  }

  function onMove(event: PointerEvent) {
    const session = sessionRef.current
    if (!session || event.pointerId !== session.pointerId) return
    session.lastY = event.clientY
    if (!session.active) {
      const distance = Math.hypot(
        event.clientX - session.originX,
        event.clientY - session.originY,
      )
      if (session.pointerType === "touch") {
        if (distance > TOUCH_SLOP_PX) finish(false)
        return
      }
      if (distance < MOUSE_SLOP_PX) return
      activate(session)
    }
    if (!sessionRef.current?.active) return
    event.preventDefault()
    publish(session)
  }

  function onUp(event: PointerEvent) {
    const session = sessionRef.current
    if (!session || event.pointerId !== session.pointerId) return
    session.lastY = event.clientY
    finish(event.type !== "pointercancel")
  }

  function onKey(event: KeyboardEvent) {
    if (event.key === "Escape") finish(false)
  }

  useEffect(() => {
    return () => {
      const session = sessionRef.current
      if (!session) return
      session.stop()
      sessionRef.current = null
      clearCursor()
    }
  }, [])

  function rowProps(id: string, enabled: boolean): ListRowProps {
    return {
      onPointerDown: (event) => {
        // A drag eats the click the browser fires on release. A later press
        // is a new gesture, so it must not stay swallowed.
        suppressClickRef.current = false
        if (!enabled || event.button !== 0 || isInteractive(event.target)) return
        const row = event.currentTarget
        if (!(row instanceof HTMLElement)) return
        if (sessionRef.current) finish(false)
        const session: Session = {
          id,
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          startY: event.clientY,
          lastY: event.clientY,
          originX: event.clientX,
          originY: event.clientY,
          active: false,
          row,
          bands: [],
          fromIndex: -1,
          scrollY: window.scrollY,
          holdTimer: 0,
          raf: 0,
          stop: () => {},
        }
        const move = (pointer: PointerEvent) => onMove(pointer)
        const up = (pointer: PointerEvent) => onUp(pointer)
        const key = (keyEvent: KeyboardEvent) => onKey(keyEvent)
        session.stop = () => {
          window.clearTimeout(session.holdTimer)
          if (session.raf) cancelAnimationFrame(session.raf)
          session.raf = 0
          window.removeEventListener("pointermove", move)
          window.removeEventListener("pointerup", up)
          window.removeEventListener("pointercancel", up)
          window.removeEventListener("keydown", key)
        }
        sessionRef.current = session
        window.addEventListener("pointermove", move, { passive: false })
        window.addEventListener("pointerup", up)
        window.addEventListener("pointercancel", up)
        window.addEventListener("keydown", key)
        if (event.pointerType === "touch") {
          session.holdTimer = window.setTimeout(() => activate(session), TOUCH_HOLD_MS)
        }
      },
      onClickCapture: (event) => {
        if (!suppressClickRef.current) return
        suppressClickRef.current = false
        event.preventDefault()
        event.stopPropagation()
      },
      onContextMenu: (event) => {
        if (sessionRef.current) event.preventDefault()
      },
      onDragStart: (event) => {
        if (enabled) event.preventDefault()
      },
    }
  }

  function rowMotion(id: string): RowMotion {
    const shift = shifts[id]
    if (!shift) return { dragging: false, className: "" }
    return {
      dragging: shift.dragging,
      className: shift.dragging
        ? "bg-vault-surface shadow-xl ring-1 ring-vault-amber/50"
        : "",
      style: {
        position: "relative",
        zIndex: shift.dragging ? 30 : 1,
        transform: `translateY(${shift.y}px)`,
        transition: shift.dragging ? "none" : "transform 150ms ease-out",
        cursor: "grabbing",
      },
    }
  }

  return { rowProps, rowMotion }
}
