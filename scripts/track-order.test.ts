import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { filterAndSortTracks } from "../src/lib/filterTracks.ts"
import {
  firstTrackId,
  legacyVoteOrder,
  moveIdByOne,
  reorderIds,
} from "../src/lib/trackOrder.ts"
import type { Filters, Track } from "../src/types.ts"

const libraryOrder: Filters = {
  query: "",
  genre: "All",
  era: "All",
  sortKey: "order",
  sortDir: "asc",
}

function track(over: Partial<Track> & Pick<Track, "id" | "title">): Track {
  return {
    artist: "Test",
    youtubeId: "xxxxxxxxxxx",
    genre: "Metal",
    era: "90s",
    year: 1991,
    score: 0,
    notes: "",
    addedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  }
}

describe("library order", () => {
  it("keeps the vault sequence when scores disagree", () => {
    const tracks = [
      track({ id: "low", title: "Aaa", score: 1 }),
      track({ id: "top", title: "Zzz", score: 4 }),
      track({ id: "mid", title: "Mmm", score: 2 }),
    ]
    assert.deepEqual(
      filterAndSortTracks(tracks, libraryOrder).map((row) => row.id),
      ["low", "top", "mid"],
    )
    assert.equal(firstTrackId(tracks), "low")
    assert.equal(firstTrackId([]), null)
  })
})

describe("legacyVoteOrder", () => {
  it("puts the highest score first", () => {
    const tracks = [
      track({ id: "low", title: "Aaa", score: 1 }),
      track({ id: "top", title: "Zzz", score: 4 }),
      track({ id: "mid", title: "Mmm", score: 2 }),
    ]
    assert.equal(legacyVoteOrder(tracks)[0]?.id, "top")
  })

  it("breaks a score tie by reverse title, matching the old list", () => {
    const apple = track({ id: "apple", title: "Apple", score: 9 })
    const zebra = track({ id: "zebra", title: "Zebra", score: 9 })
    const lower = track({ id: "lower", title: "Lower", score: 1 })
    assert.deepEqual(
      legacyVoteOrder([apple, lower, zebra]).map((row) => row.id),
      ["zebra", "apple", "lower"],
    )
  })

  it("keeps the earlier row when the tied titles match", () => {
    const first = track({ id: "first", title: "Same", score: 3 })
    const second = track({ id: "second", title: "Same", score: 3 })
    assert.equal(legacyVoteOrder([first, second])[0]?.id, "first")
  })
})

describe("reorderIds", () => {
  const ids = ["a", "hidden", "b", "c"]

  it("moves a row onto another row's slot", () => {
    assert.deepEqual(reorderIds(ids, "a", "c"), ["hidden", "b", "c", "a"])
    assert.deepEqual(reorderIds(ids, "c", "a"), ["c", "a", "hidden", "b"])
  })

  it("returns the same array when the move is a no-op", () => {
    assert.equal(reorderIds(ids, "b", "b"), ids)
    assert.equal(reorderIds(ids, "missing", "a"), ids)
  })

  it("steps among visible rows and leaves hidden rows in place", () => {
    const visible = ["a", "b", "c"]
    assert.deepEqual(moveIdByOne(ids, "b", -1, visible), [
      "b",
      "a",
      "hidden",
      "c",
    ])
    assert.deepEqual(moveIdByOne(ids, "b", 1, visible), [
      "a",
      "hidden",
      "c",
      "b",
    ])
    assert.equal(moveIdByOne(ids, "a", -1, visible), ids)
    assert.equal(moveIdByOne(ids, "c", 1, visible), ids)
  })
})
