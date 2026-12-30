import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { EraChartTrack } from "../src/lib/eraCharts.ts"
import {
  playlistGapShelf,
  songsMissingFromVault,
} from "../src/lib/playlistGaps.ts"

function row(title: string, artist: string): EraChartTrack {
  return {
    key: `${artist}|${title}`,
    title,
    artist,
    detail: "4 weeks at #1",
    year: 1992,
    pageUrl: "https://en.wikipedia.org/wiki/Example",
  }
}

describe("playlistGapShelf", () => {
  it("maps the genre crates that have a radio chart", () => {
    assert.equal(playlistGapShelf("jason-grunge"), "grunge")
    assert.equal(playlistGapShelf("jason-punk-energy"), "punk")
  })

  it("leaves crates without a chart alone", () => {
    assert.equal(playlistGapShelf("jason-metal-classics"), null)
    assert.equal(playlistGapShelf("jason-nu-metal"), null)
    assert.equal(playlistGapShelf("jason-rage"), null)
    assert.equal(playlistGapShelf("jason-heavy-hitters"), null)
    assert.equal(playlistGapShelf("user-set"), null)
  })
})

describe("songsMissingFromVault", () => {
  const chart = [
    row("Smells Like Teen Spirit", "Nirvana"),
    row("Even Flow", "Pearl Jam"),
    row("Black Hole Sun", "Soundgarden"),
  ]

  it("drops songs the vault already has and keeps chart order", () => {
    const missing = songsMissingFromVault(chart, [
      { title: "Smells Like Teen Spirit", artist: "Nirvana" },
      { title: "black hole sun", artist: "The Soundgarden" },
    ])
    assert.deepEqual(
      missing.map((song) => song.title),
      ["Even Flow"],
    )
  })

  it("keeps a different song by an artist they already have", () => {
    const missing = songsMissingFromVault(chart, [
      { title: "Come as You Are", artist: "Nirvana" },
    ])
    assert.deepEqual(
      missing.map((song) => song.title),
      ["Smells Like Teen Spirit", "Even Flow", "Black Hole Sun"],
    )
  })
})
