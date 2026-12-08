import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { reorderIds } from "../src/lib/trackOrder.ts"
import {
  dragOverIndex,
  dragTranslations,
  edgeScrollStep,
  scrolledBands,
  type DragBand,
} from "../src/lib/rowDrag.ts"

function bands(ids: string[], height = 40, top = 0): DragBand[] {
  return ids.map((id, index) => ({
    id,
    top: top + index * height,
    height,
  }))
}

describe("dragOverIndex", () => {
  const rows = bands(["a", "b", "c", "d"])

  it("stays put until the pointer crosses the next midpoint", () => {
    assert.equal(dragOverIndex(rows, 0, 20), 0)
    assert.equal(dragOverIndex(rows, 0, 60), 0)
    assert.equal(dragOverIndex(rows, 0, 61), 1)
    assert.equal(dragOverIndex(rows, 0, 141), 3)
  })

  it("walks upward the same way", () => {
    assert.equal(dragOverIndex(rows, 3, 50), 1)
    assert.equal(dragOverIndex(rows, 3, 19), 0)
    assert.equal(dragOverIndex(rows, 1, 100), 1)
    assert.equal(dragOverIndex(rows, 1, 101), 2)
  })

  it("uses the scrolled viewport position of each row", () => {
    const moved = scrolledBands(rows, 0, 80)
    assert.equal(moved[0]?.top, -80)
    assert.equal(scrolledBands(rows, 40, 40), rows)
    assert.equal(dragOverIndex(moved, 0, 21), 2)
  })
})

describe("edgeScrollStep", () => {
  it("caps the step when the pointer is outside the viewport", () => {
    assert.equal(edgeScrollStep(5000, 800), 14)
    assert.equal(edgeScrollStep(-200, 800), -14)
    assert.equal(edgeScrollStep(400, 800), 0)
  })
})

describe("dragTranslations", () => {
  const rows = bands(["a", "b", "c", "d"])

  it("opens a gap below by sliding the crossed rows up", () => {
    assert.deepEqual(
      dragTranslations(rows, 0, 2, 90).map((shift) => [shift.id, shift.y]),
      [
        ["a", 90],
        ["b", -40],
        ["c", -40],
        ["d", 0],
      ],
    )
  })

  it("opens a gap above by sliding the crossed rows down", () => {
    const shifts = dragTranslations(rows, 3, 1, -70)
    assert.deepEqual(
      shifts.map((shift) => shift.y),
      [0, 40, 40, -70],
    )
    assert.equal(shifts[3]?.dragging, true)
    assert.equal(shifts[1]?.dragging, false)
  })

  it("lands on the row whose slot the pointer took", () => {
    const ids = rows.map((row) => row.id)
    const over = dragOverIndex(rows, 0, 101)
    assert.deepEqual(reorderIds(ids, "a", ids[over]!), ["b", "c", "a", "d"])
  })
})
