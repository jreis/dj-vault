import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { filtersFromStorage } from "../src/lib/filterTracks.ts"
import { vaultSearchPlaceholder } from "../src/lib/searchPlaceholder.ts"
import type { Filters } from "../src/types.ts"

const fallback: Filters = {
  query: "",
  genre: "All",
  era: "All",
  sortKey: "order",
  sortDir: "asc",
}

describe("filtersFromStorage", () => {
  it("opens the full library instead of the last search", () => {
    const filters = filtersFromStorage(
      { query: "Motorhead", genre: "Metal", era: "90s", sortKey: "artist", sortDir: "desc" },
      fallback,
    )
    assert.equal(filters.query, "")
    assert.equal(filters.genre, "Metal")
    assert.equal(filters.era, "90s")
    assert.equal(filters.sortKey, "artist")
    assert.equal(filters.sortDir, "desc")
  })

  it("still rewrites a saved score sort", () => {
    const filters = filtersFromStorage(
      { query: "Nirvana", sortKey: "score" as Filters["sortKey"], sortDir: "desc" },
      fallback,
    )
    assert.equal(filters.query, "")
    assert.equal(filters.sortKey, "order")
    assert.equal(filters.sortDir, "asc")
  })
})

describe("vaultSearchPlaceholder", () => {
  it("names artists who are actually in the vault, busiest first", () => {
    assert.equal(
      vaultSearchPlaceholder([
        { artist: "Nirvana" },
        { artist: "Metallica" },
        { artist: "Metallica" },
        { artist: "Rage Against the Machine" },
        { artist: "Green Day" },
        { artist: "Rage Against the Machine" },
      ]),
      "Metallica, Rage Against the Machine, Nirvana…",
    )
  })

  it("keeps the first spelling when the same artist is capitalized differently", () => {
    assert.equal(
      vaultSearchPlaceholder([
        { artist: "AC/DC" },
        { artist: "ac/dc" },
        { artist: "Ghost" },
      ]),
      "AC/DC, Ghost…",
    )
  })

  it("asks for a search when the vault has no artists", () => {
    assert.equal(vaultSearchPlaceholder([]), "Search the vault")
    assert.equal(
      vaultSearchPlaceholder([{ artist: "  " }, { artist: "" }]),
      "Search the vault",
    )
  })
})
