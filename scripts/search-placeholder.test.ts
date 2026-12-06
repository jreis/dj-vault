import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { vaultSearchPlaceholder } from "../src/lib/searchPlaceholder.ts"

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
