export interface DragBand {
  id: string
  top: number
  height: number
}

export interface DragShift {
  id: string
  y: number
  dragging: boolean
}

/** How far to scroll this frame while the pointer sits in the edge band. */
export function edgeScrollStep(
  clientY: number,
  viewHeight: number,
  edge = 64,
): number {
  const y = Math.min(Math.max(clientY, 0), viewHeight)
  if (y < edge) return -Math.ceil(((edge - y) / edge) * 14)
  if (y > viewHeight - edge) return Math.ceil(((y - (viewHeight - edge)) / edge) * 14)
  return 0
}

/** Viewport tops captured at drag start, shifted after the page scrolls. */
export function scrolledBands(
  bands: readonly DragBand[],
  capturedScroll: number,
  scrollNow: number,
): DragBand[] {
  const delta = scrollNow - capturedScroll
  if (delta === 0) return bands as DragBand[]
  return bands.map((band) => ({ ...band, top: band.top - delta }))
}

/**
 * Slot the pointer is hovering.
 * Crossing a row's vertical midpoint takes that row's place.
 */
export function dragOverIndex(
  bands: readonly { top: number; height: number }[],
  fromIndex: number,
  pointerY: number,
): number {
  const from = bands[fromIndex]
  if (!from) return fromIndex
  let over = fromIndex
  if (pointerY > from.top + from.height / 2) {
    for (let i = fromIndex + 1; i < bands.length; i++) {
      const band = bands[i]!
      if (pointerY > band.top + band.height / 2) over = i
      else break
    }
  } else {
    for (let i = fromIndex - 1; i >= 0; i--) {
      const band = bands[i]!
      if (pointerY < band.top + band.height / 2) over = i
      else break
    }
  }
  return over
}

/** Pixel offsets while a row is held. Neighbors slide by the held row's height. */
export function dragTranslations(
  bands: readonly { id: string; height: number }[],
  fromIndex: number,
  overIndex: number,
  draggedY: number,
): DragShift[] {
  const height = bands[fromIndex]?.height ?? 0
  return bands.map((band, index) => {
    if (index === fromIndex) return { id: band.id, y: draggedY, dragging: true }
    if (overIndex > fromIndex && index > fromIndex && index <= overIndex) {
      return { id: band.id, y: -height, dragging: false }
    }
    if (overIndex < fromIndex && index >= overIndex && index < fromIndex) {
      return { id: band.id, y: height, dragging: false }
    }
    return { id: band.id, y: 0, dragging: false }
  })
}
